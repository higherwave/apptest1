// Connecting a workspace's own Slack, Jira and Salesforce from inside the app (HubSpot has its own file, hubspot-connect.ts, which this follows). An owner pastes the secret into a form; it is TRIED against the
// service first (a wrong token or a missing permission is refused with plain words and nothing is stored), then encrypted with the deployment's own SETTINGS_ENCRYPTION_KEY and kept in
// core.workspace_integrations, exactly as the command-line tool stores it. The secret is never returned, never logged and never shown again; replacing or disconnecting is the only way to change it. Every
// change is audited without the secret. A workspace's own connection wins over the deployment's own settings (which belong to the home workspace); removing it falls back to them.
import type { RequestContext } from './context.js'
import type { Db, Queryable } from './db.js'
import { ApiError } from './errors.js'
import { insertMany } from './sql.js'
import { makeJira, type JiraConfig } from './jira.js'
import { confluenceConfig, makeConfluence } from './confluence.js'
import { cleanInstanceUrl, isFieldName, makeSalesforce, SalesforceError, type SalesforceFetch } from './salesforce.js'
import { makeSlack, SlackError, slackProblem, type SlackFetch } from './slack.js'
import { BadHubspotKey, NoEncryptionKey } from './hubspot-connect.js'
import type { JiraFetch } from './jira.js'
import { cleanAccount, isAccount, isName, isViewName, makeSnowflake, pemOf, readPrivateKey, SnowflakeError, type SnowflakeFetch } from './snowflake.js'
import { sealSecret } from '../shared/secret-box.mjs'

/** A malformed field, or a service that refused what was pasted. The message is shown to the owner as it is. */
export class BadConnection extends BadHubspotKey {}
export type ConnectionKind = 'slack' | 'jira' | 'salesforce' | 'confluence' | 'snowflake'
const LABEL: Record<ConnectionKind, string> = { slack: 'Slack', jira: 'Jira', salesforce: 'Salesforce', confluence: 'Confluence', snowflake: 'Snowflake' }
type Env = Record<string, string | undefined>

async function save(db: Db, env: Env, ctx: RequestContext, kind: ConnectionKind, config: Record<string, unknown>, secret: string): Promise<void> {
  let sealed: string
  try {
    sealed = sealSecret(env, secret)
  } catch {
    throw new NoEncryptionKey('This app has no encryption key set, so it cannot store a secret safely. Ask whoever runs Signal Flow to set SETTINGS_ENCRYPTION_KEY.')
  }
  await db.transaction(async (tx) => {
    const had = (await tx.query(`select 1 from core.workspace_integrations where workspace_id = $1 and kind = $2`, [ctx.workspaceId, kind])).rows.length > 0
    await tx.query(
      `insert into core.workspace_integrations (workspace_id, kind, config, secret_enc) values ($1, $2, $3::jsonb, $4)
       on conflict (workspace_id, kind) do update set config = excluded.config, secret_enc = excluded.secret_enc, updated_at = now()`,
      [ctx.workspaceId, kind, JSON.stringify(config), sealed],
    )
    await insertMany(tx, 'core.audit_log', [{ workspace_id: ctx.workspaceId, actor_id: ctx.userId, entity: 'core.workspace_integrations', entity_id: null, verb: had ? 'replaced key' : 'connected', after: { integration: LABEL[kind] } }])
  })
}

export async function connectSlack(db: Db, env: Env, ctx: RequestContext, input: { token: string }, slackFetch?: SlackFetch): Promise<{ team: string | null }> {
  const token = input.token.trim()
  if (!/^xoxb-[A-Za-z0-9-]{10,200}$/.test(token)) throw new BadConnection('A Slack bot token starts with xoxb-. Copy the Bot User OAuth Token from your Slack app, under OAuth & Permissions.')
  let team: string | null
  try {
    const slack = makeSlack({ SLACK_BOT_TOKEN: token }, slackFetch)
    team = (await slack.check!()).team
  } catch (err) {
    throw new BadConnection(err instanceof SlackError ? slackProblem(err.code) : 'Slack could not be reached. Try again in a moment.')
  }
  await save(db, env, ctx, 'slack', {}, token)
  return { team }
}

/** An address as people type it: with or without https://, with or without a path or a closing slash. The scheme is added when it is missing (only https is ever used). */
const withHttps = (input: string): string => {
  const t = input.trim()
  return /^[a-z][a-z0-9+.-]*:\/\//i.test(t) ? t : `https://${t}`
}

const JIRA_KEY = /^[A-Z][A-Z0-9_]{1,9}$/
export async function connectJira(db: Db, env: Env, ctx: RequestContext, input: { baseUrl: string; email: string; token: string; projectKey: string }, jiraFetch?: JiraFetch): Promise<void> {
  // Only the host matters: a page copied from the browser (https://acme.atlassian.net/jira/software/...) is cut back to the address.
  const baseUrl = (() => {
    try {
      const u = new URL(withHttps(input.baseUrl))
      return u.protocol === 'https:' && !u.username && !u.password ? `https://${u.host}` : input.baseUrl.trim()
    } catch {
      return input.baseUrl.trim()
    }
  })()
  const email = input.email.trim()
  const projectKey = input.projectKey.trim().toUpperCase()
  const token = input.token.trim()
  if (!/^https:\/\/[A-Za-z0-9.-]+(:\d+)?$/.test(baseUrl)) throw new BadConnection('That does not look like a Jira address. It is the web address of your Jira, for example yourcompany.atlassian.net.')
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new BadConnection('Enter the email address of the Jira account the API token belongs to.')
  if (!JIRA_KEY.test(projectKey)) throw new BadConnection('A Jira project key is capital letters, like ACME.')
  if (token.length < 10 || token.length > 400 || /\s/.test(token)) throw new BadConnection('Paste the Jira API token whole, with nothing before or after it.')
  try {
    await makeJira({ baseUrl, email, token, projectKey }, jiraFetch).check()
  } catch (err) {
    if (err instanceof ApiError && err.code === 'jira_refused') throw new BadConnection('Jira refused the sign-in. Check the email and the API token.')
    if (err instanceof ApiError && err.code === 'jira_unreachable') throw new BadConnection('Jira could not be reached. Check the address and try again.')
    if (err instanceof ApiError && err.code === 'jira_rejected') throw new BadConnection('Jira signed in but could not find that project. Check the project key, and that the account can see the project.')
    throw new BadConnection('Jira could not be checked. Try again in a moment.')
  }
  await save(db, env, ctx, 'jira', { baseUrl, email, projectKey }, token)
}

/**
 * Where requirements are sent in Confluence: a space key and, if wanted, a parent page. There is no secret of its own: it uses the workspace's Jira sign-in (same Atlassian site, email and
 * token), so Jira must be connected first. The space is tried before anything is stored.
 */
export async function connectConfluence(db: Db, ctx: RequestContext, jira: JiraConfig | null, input: { spaceKey: string; parentPageId?: string | null }, jiraFetch?: JiraFetch): Promise<void> {
  if (!jira) throw new BadConnection('Connect Jira first: Confluence uses the same Atlassian site and API token.')
  const spaceKey = input.spaceKey.trim()
  const parentPageId = (input.parentPageId ?? '').trim()
  if (!/^[~A-Za-z0-9][A-Za-z0-9_-]{0,254}$/.test(spaceKey)) throw new BadConnection('A Confluence space key is letters and numbers, like PRODUCT. It is in the space address, after /spaces/.')
  if (parentPageId && !/^\d{1,19}$/.test(parentPageId)) throw new BadConnection('The parent page ID is the number in the page address, after /pages/. Leave it empty to put the page at the top of the space.')
  const config = confluenceConfig(jira, { spaceKey, parentPageId })
  if (!config) throw new BadConnection('That destination could not be used.')
  try {
    await makeConfluence(config, jiraFetch).check()
  } catch (err) {
    if (err instanceof ApiError && err.code === 'confluence_unreachable') throw new BadConnection('Confluence could not be reached. Try again in a moment.')
    if (err instanceof ApiError && err.code === 'confluence_refused') throw new BadConnection('Confluence refused the sign-in. The Jira email and API token must belong to an account that can use Confluence.')
    if (err instanceof ApiError && (err.code === 'confluence_no_space' || err.code === 'confluence_no_parent' || err.code === 'confluence_forbidden')) throw new BadConnection(err.message)
    throw new BadConnection('Confluence could not be checked. Try again in a moment.')
  }
  await db.transaction(async (tx) => {
    const had = (await tx.query(`select 1 from core.workspace_integrations where workspace_id = $1 and kind = 'confluence'`, [ctx.workspaceId])).rows.length > 0
    await tx.query(
      `insert into core.workspace_integrations (workspace_id, kind, config, secret_enc) values ($1, 'confluence', $2::jsonb, null)
       on conflict (workspace_id, kind) do update set config = excluded.config, updated_at = now()`,
      [ctx.workspaceId, JSON.stringify({ spaceKey, parentPageId: parentPageId || null })],
    )
    await insertMany(tx, 'core.audit_log', [{ workspace_id: ctx.workspaceId, actor_id: ctx.userId, entity: 'core.workspace_integrations', entity_id: null, verb: had ? 'replaced key' : 'connected', after: { integration: 'Confluence', space: spaceKey } }])
  })
}

export async function connectSalesforce(db: Db, env: Env, ctx: RequestContext, input: { instanceUrl: string; clientId: string; clientSecret: string; arrField: string }, salesforceFetch?: SalesforceFetch): Promise<void> {
  const instanceUrl = cleanInstanceUrl(withHttps(input.instanceUrl))
  const clientId = input.clientId.trim()
  const clientSecret = input.clientSecret.trim()
  const arrField = input.arrField.trim()
  if (!instanceUrl) throw new BadConnection('That is not a Salesforce address. It ends in .salesforce.com or .force.com, for example yourcompany.my.salesforce.com.')
  if (!/^[A-Za-z0-9._-]{10,200}$/.test(clientId)) throw new BadConnection('The consumer key is the long code from your External Client App (it often starts with 3MVG).')
  if (clientSecret.length < 10 || clientSecret.length > 400 || /\s/.test(clientSecret)) throw new BadConnection('Paste the consumer secret whole, with nothing before or after it.')
  if (!isFieldName(arrField)) throw new BadConnection('The ARR field is the API name of the field on Account, such as ARR__c (a custom field ends in __c).')
  try {
    await makeSalesforce({ instanceUrl, clientId, clientSecret, arrField }, salesforceFetch).check()
  } catch (err) {
    throw new BadConnection(err instanceof SalesforceError ? err.message : 'Salesforce could not be reached. Check the address and try again.')
  }
  await save(db, env, ctx, 'salesforce', { instanceUrl, clientId, arrField }, clientSecret)
}

export async function connectSnowflake(db: Db, env: Env, ctx: RequestContext, input: { account: string; user: string; privateKey: string; role: string; warehouse: string; view: string }, snowflakeFetch?: SnowflakeFetch): Promise<void> {
  const account = cleanAccount(input.account)
  const user = input.user.trim()
  const role = input.role.trim()
  const warehouse = input.warehouse.trim()
  const view = input.view.trim()
  if (!isAccount(account)) throw new BadConnection('The account identifier looks like myorg-myaccount. It is in the address you use for Snowflake, before .snowflakecomputing.com.')
  if (!isName(user)) throw new BadConnection('A Snowflake user name is letters, numbers and underscores. Use a service user made for this.')
  if (!isName(role) || !isName(warehouse)) throw new BadConnection('A role and a warehouse name are letters, numbers and underscores.')
  if (!isViewName(view)) throw new BadConnection('Give the view in full: database.schema.view.')
  const key = readPrivateKey(input.privateKey)
  if (!key) throw new BadConnection('Paste the private key file (.p8) whole. It begins with BEGIN PRIVATE KEY and must be an RSA key without a passphrase.')
  // Snowflake keeps unquoted names in capitals, and the role and warehouse are matched exactly.
  const config = { account, user: user.toUpperCase(), role: role.toUpperCase(), warehouse: warehouse.toUpperCase(), view: view.toUpperCase() }
  try {
    await makeSnowflake({ ...config, privateKey: pemOf(key) }, snowflakeFetch).check()
  } catch (err) {
    throw new BadConnection(err instanceof SnowflakeError ? err.message : 'Snowflake could not be checked. Try again in a moment.')
  }
  await save(db, env, ctx, 'snowflake', config, pemOf(key))
}

/** Removes the stored secret. What was already read stays. For Slack and Jira the deployment's own settings (the home workspace's) apply again, if there are any. */
export async function disconnect(db: Db, ctx: RequestContext, kind: ConnectionKind): Promise<void> {
  await db.transaction(async (tx) => {
    const gone = (await tx.query(`delete from core.workspace_integrations where workspace_id = $1 and kind = $2 returning kind`, [ctx.workspaceId, kind])).rows.length > 0
    if (gone) await insertMany(tx, 'core.audit_log', [{ workspace_id: ctx.workspaceId, actor_id: ctx.userId, entity: 'core.workspace_integrations', entity_id: null, verb: 'disconnected', after: { integration: LABEL[kind] } }])
  })
}

export type ConnectionStatus = {
  slack: { connected: boolean; source: 'own' | 'deployment' | 'none' }
  jira: { connected: boolean; source: 'own' | 'deployment' | 'none'; siteUrl: string | null; projectKey: string | null; email: string | null }
  confluence: { connected: boolean; source: 'own' | 'deployment' | 'none'; spaceKey: string | null; parentPageId: string | null }
  salesforce: { connected: boolean; instanceUrl: string | null; arrField: string | null }
  hubspot: { connected: boolean; portalId: string | null }
  snowflake: { connected: boolean; account: string | null; user: string | null; view: string | null; autoLaunches: number; lastScheduled: { on: string; failed: boolean } | null }
}

/** What is connected, with the details that are not secret (the address, the project, the field), never a token or a key. */
export async function connectionStatus(
  db: Queryable,
  workspaceId: string,
  integ: { slack: { live: boolean }; jira: unknown | null; confluence: { config: { spaceKey: string; parentPageId: string | null } } | null; salesforce: unknown | null; hubspot: unknown | null; snowflake: unknown | null; source: { slack: 'own' | 'deployment' | 'none'; jira: 'own' | 'deployment' | 'none' } },
): Promise<ConnectionStatus> {
  const rows = (await db.query(`select kind, config from core.workspace_integrations where workspace_id = $1`, [workspaceId])).rows as { kind: string; config: Record<string, any> | null }[]
  const cfg = (k: string) => rows.find((r) => r.kind === k)?.config ?? null
  const str = (v: unknown) => (typeof v === 'string' && v ? v : null)
  const jira = cfg('jira')
  const cf = cfg('confluence')
  const sf = cfg('salesforce')
  const hs = cfg('hubspot')
  const snow = cfg('snowflake')
  const auto = (
    await db.query(
      `select count(*) filter (where enabled)::int as launches, to_char(max(last_read_on), 'YYYY-MM-DD') as read, to_char(max(last_failed_on) filter (where enabled), 'YYYY-MM-DD') as failed
         from delivery.launch_auto_reads where workspace_id = $1`,
      [workspaceId],
    )
  ).rows[0] as { launches: number; read: string | null; failed: string | null }
  const failedLast = !!auto.failed && (!auto.read || auto.failed >= auto.read)
  const last = failedLast ? auto.failed : auto.read
  return {
    slack: { connected: integ.slack.live, source: integ.source.slack },
    jira: { connected: !!integ.jira, source: integ.source.jira, siteUrl: str(jira?.baseUrl), projectKey: str(jira?.projectKey), email: str(jira?.email) },
    confluence: { connected: !!integ.confluence, source: !integ.confluence ? 'none' : cf ? 'own' : 'deployment', spaceKey: integ.confluence?.config.spaceKey ?? null, parentPageId: integ.confluence?.config.parentPageId ?? null },
    salesforce: { connected: !!integ.salesforce, instanceUrl: str(sf?.instanceUrl), arrField: str(sf?.arrField) },
    hubspot: { connected: !!integ.hubspot, portalId: str(hs?.portalId) },
    snowflake: { connected: !!integ.snowflake, account: str(snow?.account), user: str(snow?.user), view: str(snow?.view), autoLaunches: auto.launches, lastScheduled: last ? { on: last, failed: failedLast } : null },
  }
}
