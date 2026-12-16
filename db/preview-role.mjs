// Gives the preview host's database role (sf_preview, migration 0111) a login, and prints the address its Vercel project connects with.
// Run by a person, in their own terminal: the password is made here, set on the role, and shown once to paste into the preview host's
// project setting PREVIEW_DATABASE_URL. It is never written to a file, the repo or a log. Running it again makes a new password (the old one
// stops working at once), which is how the login is rotated.
//
//   node db/preview-role.mjs          dry run: checks the role exists and says what it would do
//   node db/preview-role.mjs --yes    sets a new password and prints the connection address
//
// The role can read only the link columns of core.work_links (see the migration). Queries it runs stop after 5 seconds.
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { findConnectionString, loadEnvFile } from './migrate.mjs';

/** The pooled address for another role on the same database: Neon's pooler is the endpoint's host with -pooler after its first part. */
export function previewAddress(ownerUrl, password) {
  const u = new URL(ownerUrl);
  const [first, ...rest] = u.hostname.split('.');
  if (u.hostname.includes('.neon.tech') && !first.endsWith('-pooler')) u.hostname = [`${first}-pooler`, ...rest].join('.');
  u.username = 'sf_preview';
  u.password = password;
  if (!u.searchParams.get('sslmode')) u.searchParams.set('sslmode', 'require');
  return u.toString();
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  loadEnvFile();
  const url = findConnectionString(process.env);
  if (!url) {
    console.error('No connection string found. Put it in db/.env.local (see db/README.md).');
    process.exit(1);
  }
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    const role = (await client.query(`select rolcanlogin from pg_roles where rolname = 'sf_preview'`)).rows[0];
    if (!role) {
      console.error('The role sf_preview does not exist yet. It is made by migration 0111, which the next production build applies.');
      process.exit(1);
    }
    if (!process.argv.includes('--yes')) {
      console.log(`Dry run. sf_preview exists and ${role.rolcanlogin ? 'already has a login (a new password would replace it)' : 'has no login yet'}.`);
      console.log('Run again with --yes to set a new password and print the address for the preview host project.');
      process.exit(0);
    }
    const password = randomBytes(32).toString('base64url');
    // A password is a literal in ALTER ROLE (no parameters there); base64url has no quote to escape.
    await client.query(`alter role sf_preview with login connection limit 20 password '${password}'`);
    await client.query(`alter role sf_preview set statement_timeout = '5s'`);
    console.log('\nsf_preview can sign in now. Paste this into the preview host project as PREVIEW_DATABASE_URL (Production), then clear your terminal:\n');
    console.log(previewAddress(url, password));
    console.log('\nIt is not saved anywhere else. Run this again to replace it.');
  } finally {
    await client.end();
  }
}
