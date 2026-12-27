// A stand-in for Snowflake's SQL API, for the local demo (CONNECT_DEMO=true) and the tests. It answers the three statements server/snowflake.ts sends and nothing else.
// Any well-formed RSA key signs in to the one demo account and user; a test passes the public key so the signature is really checked. Nothing here is used in production.
import { createVerify, type KeyObject } from 'node:crypto'

export const DEMO_SNOWFLAKE = { account: 'anchorcx-demo', user: 'SIGNAL_READER', role: 'SIGNAL_READ_ONLY', warehouse: 'REPORTING_XS', view: 'ANALYTICS.SHARED.MEASURE_VALUES' }

type Row = { name: string; date: string; value: string }
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
const day = (ago: number) => new Date(Date.now() - ago * 86_400_000).toISOString().slice(0, 10)

/** The demo view: every code except each third one (so a name can be seen to be missing), and one name of the data team's own. */
export function demoRows(names: string[]): Row[] {
  const asked = names.length ? names : ['M-1001', 'M-1002', 'HEALTH_SCORE_TICKETS']
  return asked.flatMap((name) => {
    const n = Number(/^M-(\d+)$/.exec(name)?.[1] ?? NaN)
    if (name === 'HEALTH_SCORE_TICKETS') return [{ name, date: day(8), value: '11' }, { name, date: day(1), value: '9' }]
    return Number.isNaN(n) || n % 3 === 0 ? [] : [{ name, date: day(8), value: '58' }, { name, date: day(1), value: '65' }]
  })
}

export function makeDemoSnowflakeFetch(options: { rows?: (names: string[]) => Row[]; publicKey?: KeyObject; columns?: string[] } = {}) {
  return async (url: string, init?: RequestInit): Promise<Response> => {
    const token = (init?.headers as Record<string, string> | undefined)?.authorization?.replace(/^Bearer /, '') ?? ''
    const [head, claims, signature] = token.split('.')
    const who = claims ? (JSON.parse(Buffer.from(claims, 'base64url').toString()) as { sub?: string }).sub : null
    const signed = !options.publicKey || createVerify('RSA-SHA256').update(`${head}.${claims}`).verify(options.publicKey, signature ?? '', 'base64url')
    if (new URL(url).host !== `${DEMO_SNOWFLAKE.account}.snowflakecomputing.com` || who !== `${DEMO_SNOWFLAKE.account}.${DEMO_SNOWFLAKE.user}`.toUpperCase() || !signed) return json({ message: 'JWT token is invalid.' }, 401)
    const body = JSON.parse(String(init?.body ?? '{}')) as { statement: string; bindings?: Record<string, { value: string }> }
    const bound = Object.values(body.bindings ?? {}).map((b) => b.value)
    const missing = ['MEASURE', 'DATE', 'VALUE'].find((c) => !(options.columns ?? ['MEASURE', 'DATE', 'VALUE']).includes(c))
    if (missing) return json({ message: `SQL compilation error: invalid identifier '"${missing}"'` }, 422)
    const all = options.rows ?? demoRows
    const ok = (data: string[][]) => json({ statementHandle: 'demo', resultSetMetaData: { partitionInfo: [{ rowCount: data.length }] }, data })
    const latestOf = (rows: Row[]) => rows.map((r) => r.date).sort().at(-1) ?? null
    if (body.statement.endsWith('limit 0')) return ok([])
    if (body.statement.startsWith('select count(distinct')) {
      const rows = all([])
      return ok([[String(new Set(rows.map((r) => r.name)).size), latestOf(rows)!]])
    }
    if (body.statement.startsWith('select upper("MEASURE"), ')) return ok([...new Set(all(bound).map((r) => r.name))].filter((n) => bound.includes(n)).map((n) => [n, latestOf(all(bound).filter((r) => r.name === n))!]))
    const since = bound.at(-1)!
    const names = bound.slice(0, -1)
    return ok(all(names).filter((r) => names.includes(r.name) && r.date >= since).sort((a, b) => a.date.localeCompare(b.date)).map((r) => [r.name, r.date, r.value]))
  }
}
