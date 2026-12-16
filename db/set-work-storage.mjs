// Sets a workspace's design storage allowance for Harmonic Current work (megabytes), or returns it to the deployment's default. Audited.
//
//   node db/set-work-storage.mjs --workspace acme --mb 2048          dry run
//   node db/set-work-storage.mjs --workspace acme --mb 2048 --yes    does it
//   node db/set-work-storage.mjs --workspace acme --mb default --yes returns it to the deployment's default (CURRENT_WORK_STORAGE_MB, else 1024)
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { findConnectionString, loadEnvFile } from './migrate.mjs';

/** `db` is anything with query(sql, params), so tests can run it on an in-memory database. */
export async function setWorkStorage(db, { slug, mb }) {
  const ws = (await db.query('select id, work_storage_mb from core.workspaces where slug = $1', [slug])).rows[0];
  if (!ws) throw new Error(`No workspace with the slug "${slug}".`);
  let value = null;
  if (mb !== 'default') {
    value = Number(mb);
    if (!Number.isInteger(value) || value < 0) throw new Error('--mb must be a whole number of megabytes (zero or more), or "default".');
  }
  await db.query('update core.workspaces set work_storage_mb = $2 where id = $1', [ws.id, value]);
  await db.query(
    `insert into core.audit_log (workspace_id, entity, verb, before, after) values ($1, 'core.work_designs', 'quota_changed', $2::jsonb, $3::jsonb)`,
    [ws.id, JSON.stringify({ mb: ws.work_storage_mb ?? null }), JSON.stringify({ mb: value })],
  );
  return { workspaceId: ws.id, mb: value };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const flag = (n) => (args.includes(n) ? args[args.indexOf(n) + 1] : undefined);
  loadEnvFile();
  const input = { slug: flag('--workspace'), mb: flag('--mb') };
  const url = findConnectionString(process.env);
  if (!url) {
    console.error('No connection string found. Put it in db/.env.local (see db/README.md).');
    process.exit(1);
  }
  console.log(`Target: ${new URL(url).host}`);
  console.log(`Workspace "${input.slug}" -> design storage ${input.mb ?? '(missing)'}${input.mb && input.mb !== 'default' ? ' MB' : ''}`);
  if (!args.includes('--yes')) {
    console.log('Dry run. Add --yes to do it.');
    process.exit(0);
  }
  const client = new pg.Client({ connectionString: url.replace('sslmode=require', 'sslmode=verify-full') });
  await client.connect();
  try {
    const r = await setWorkStorage(client, input);
    console.log(`Done: ${r.mb === null ? 'the deployment default applies' : `${r.mb} MB`}.`);
  } finally {
    await client.end();
  }
}
