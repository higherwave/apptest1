// Snowflake, read only, for measure readings: one view with the columns MEASURE, DATE and VALUE, asked over the SQL API with key-pair sign-in. There is no free SQL: the
// only statements are the three below, the view name is checked before it is put in one, and measure names and dates are bound values. The private key is never logged
// or returned. https://docs.snowflake.com/en/developer-guide/sql-api
import { createHash, createPrivateKey, createPublicKey, createSign, type KeyObject } from 'node:crypto'

export type SnowflakeConfig = { account: string; user: string; role: string; warehouse: string; view: string; privateKey: string }
export type SnowflakeFetch = (url: string, init?: RequestInit) => Promise<Response>
export type ViewRow = { name: string; date: string; value: string }
export class SnowflakeError extends Error {}

/** The newest days of each name that are read; a measure keeps no more readings than this. */
export const PER_NAME = 60

const ACCOUNT = /^[A-Za-z0-9][A-Za-z0-9_-]{0,100}(\.[A-Za-z0-9-]{1,40}){0,3}$/
const IDENT = '[A-Za-z_][A-Za-z0-9_$]{0,254}'
export const isAccount = (v: string) => ACCOUNT.test(v)
export const isName = (v: string) => new RegExp(`^${IDENT}$`).test(v)
export const isViewName = (v: string) => new RegExp(`^${IDENT}\\.${IDENT}\\.${IDENT}$`).test(v)

/** The account as pasted: the address it may come in is taken off. */
export const cleanAccount = (v: string) => v.trim().replace(/^https:\/\//i, '').replace(/\.snowflakecomputing\.com.*$/i, '')

/** The key from whatever was pasted (a password box drops the line breaks of a .p8 file), or null when it is not an unencrypted PKCS#8 RSA key. */
export function readPrivateKey(pasted: string): KeyObject | null {
  const body = pasted.replace(/-----(BEGIN|END) PRIVATE KEY-----/g, '').replace(/\\n/g, '').replace(/\s+/g, '')
  if (!/^[A-Za-z0-9+/]+=*$/.test(body)) return null
  try {
    const key = createPrivateKey({ key: Buffer.from(body, 'base64'), format: 'der', type: 'pkcs8' })
    return key.asymmetricKeyType === 'rsa' ? key : null
  } catch {
    return null
  }
}
export const pemOf = (key: KeyObject) => key.export({ format: 'pem', type: 'pkcs8' }).toString()

const b64 = (v: unknown) => Buffer.from(JSON.stringify(v)).toString('base64url')

/** The signed token Snowflake takes in place of a password. */
export function signInToken(config: Pick<SnowflakeConfig, 'account' | 'user' | 'privateKey'>, now = Math.floor(Date.now() / 1000)): string {
  const key = readPrivateKey(config.privateKey)
  if (!key) throw new SnowflakeError('The stored Snowflake key could not be read. Replace the key.')
  // An account locator's region is not part of the name in the token.
  const who = `${config.account.split('.')[0]}.${config.user}`.toUpperCase()
  const print = createHash('sha256').update(createPublicKey(key).export({ format: 'der', type: 'spki' })).digest('base64')
  const head = b64({ alg: 'RS256', typ: 'JWT' })
  const claims = b64({ iss: `${who}.SHA256:${print}`, sub: who, iat: now, exp: now + 55 * 60 })
  return `${head}.${claims}.${createSign('RSA-SHA256').update(`${head}.${claims}`).sign(key).toString('base64url')}`
}

const NO_ANSWER = 'Snowflake did not answer. Check the account identifier; its network policy may also need to allow this app.'
const REFUSED = 'Snowflake refused the sign-in. Check the account, the user and the role, and that this key’s public half is set on the user. A network policy that does not allow this app also shows up this way.'

export function makeSnowflake(config: SnowflakeConfig, fetcher: SnowflakeFetch = fetch) {
  if (!isAccount(config.account) || !isViewName(config.view)) throw new SnowflakeError('The Snowflake connection is not usable. Connect it again.')
  const host = `https://${config.account.toLowerCase().replaceAll('_', '-')}.snowflakecomputing.com`
  const headers = () => ({ authorization: `Bearer ${signInToken(config)}`, 'x-snowflake-authorization-token-type': 'KEYPAIR_JWT', 'content-type': 'application/json', accept: 'application/json', 'user-agent': 'signal-flow' })

  async function call(path: string, init: RequestInit): Promise<{ status: number; body: any }> {
    let res: Response
    try {
      res = await fetcher(`${host}${path}`, { ...init, headers: headers(), signal: AbortSignal.timeout(25_000), redirect: 'error' })
    } catch (err) {
      if (err instanceof SnowflakeError) throw err
      throw new SnowflakeError(NO_ANSWER)
    }
    if (res.status === 401 || res.status === 403) throw new SnowflakeError(REFUSED)
    return { status: res.status, body: await res.json().catch(() => null) }
  }

  async function query(statement: string, bind: string[] = []): Promise<(string | null)[][]> {
    let r = await call('/api/v2/statements', {
      method: 'POST',
      body: JSON.stringify({ statement, timeout: 20, warehouse: config.warehouse, role: config.role, ...(bind.length ? { bindings: Object.fromEntries(bind.map((value, i) => [String(i + 1), { type: 'TEXT', value }])) } : {}) }),
    })
    for (let i = 0; r.status === 202 && r.body?.statementHandle && i < 20; i++) {
      await new Promise((done) => setTimeout(done, 1000))
      r = await call(`/api/v2/statements/${encodeURIComponent(r.body.statementHandle)}`, { method: 'GET' })
    }
    if (r.status === 202 || r.status === 408) throw new SnowflakeError('Snowflake took too long to answer. Try again in a moment.')
    // Snowflake's own words name what is wrong (a missing column, a view the role cannot see), and hold no secret.
    if (r.status !== 200 || !Array.isArray(r.body?.data)) throw new SnowflakeError(r.status === 422 && r.body?.message ? `Snowflake could not read the view: ${String(r.body.message).replace(/\s+/g, ' ').slice(0, 300)}` : NO_ANSWER)
    const rows: (string | null)[][] = [...r.body.data]
    const parts = r.body.resultSetMetaData?.partitionInfo?.length ?? 1
    for (let p = 1; p < parts && p < 10; p++) {
      const more = await call(`/api/v2/statements/${encodeURIComponent(r.body.statementHandle)}?partition=${p}`, { method: 'GET' })
      if (more.status !== 200 || !Array.isArray(more.body?.data)) throw new SnowflakeError(NO_ANSWER)
      rows.push(...more.body.data)
    }
    return rows
  }

  const marks = (n: number) => Array.from({ length: n }, () => '?').join(', ')

  return {
    view: config.view,
    /** Whether the view can be read and has the three columns, how many names it holds and its latest date. */
    async check(): Promise<{ names: number; latest: string | null }> {
      await query(`select "MEASURE", "DATE", "VALUE" from ${config.view} limit 0`)
      const [row] = await query(`select count(distinct upper("MEASURE")), to_varchar(to_date(max("DATE")), 'YYYY-MM-DD') from ${config.view}`)
      return { names: Number(row?.[0] ?? 0), latest: row?.[1] ?? null }
    },
    /** The latest date the view holds for each of these names, keyed by the name in capitals. A name it does not have has no entry. */
    async latest(names: string[]): Promise<Map<string, string>> {
      if (!names.length) return new Map()
      const rows = await query(`select upper("MEASURE"), to_varchar(to_date(max("DATE")), 'YYYY-MM-DD') from ${config.view} where upper("MEASURE") in (${marks(names.length)}) group by 1`, names.map((n) => n.toUpperCase()))
      return new Map(rows.map((r) => [String(r[0]), String(r[1] ?? '')]))
    },
    /** The rows for these names from a day on: the newest days of each, oldest first. */
    async rows(names: string[], since: string): Promise<ViewRow[]> {
      if (!names.length) return []
      const rows = await query(
        `select upper("MEASURE") as n, to_varchar(to_date("DATE"), 'YYYY-MM-DD') as d, to_varchar("VALUE") as v from ${config.view} where upper("MEASURE") in (${marks(names.length)}) and to_date("DATE") >= to_date(?) qualify row_number() over (partition by n order by d desc) <= ${PER_NAME} order by d, n`,
        [...names.map((n) => n.toUpperCase()), since],
      )
      return rows.map((r) => ({ name: String(r[0]), date: r[1] ?? '', value: plain(r[2] ?? '') }))
    },
  }
}
export type SnowflakeClient = ReturnType<typeof makeSnowflake>

/** A decimal column comes back as "65.000000": the trailing zeros are not part of the reading. */
const plain = (v: string) => (/^-?\d+\.\d+$/.test(v) ? v.replace(/\.?0+$/, '') : v)
