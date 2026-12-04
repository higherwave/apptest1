// The customer and prospect accounts the workspace already knows by name, for suggesting one when a participant is entered. Names only (an account name is not personal data and is visible to
// everyone who can open the app); never ARR. Sources, best spelling first: the copy from Salesforce, accounts already on participants, and accounts named on Conversational Intelligence signals.
// Matching between them is by the normalised name (server/pulse-accounts.ts), so "Contoso Health, Inc." and "contoso health" are one account.
import type { Queryable } from './db.js'
import { normalizeAccount } from './pulse-accounts.js'

const MAX = 500

export async function knownAccounts(db: Queryable, workspaceId: string): Promise<string[]> {
  const best = new Map<string, string>()
  const add = (raw: unknown) => {
    const name = typeof raw === 'string' ? raw.trim() : ''
    if (!name || /^unknown$/i.test(name)) return
    const key = normalizeAccount(name)
    if (key && !best.has(key)) best.set(key, name)
  }
  for (const r of (await db.query(`select name from core.pulse_accounts where workspace_id = $1 order by name`, [workspaceId])).rows) add(r.name)
  for (const r of (await db.query(`select account from research.participants where workspace_id = $1 and account is not null group by account order by count(*) desc, account`, [workspaceId])).rows) add(r.account)
  for (const r of (await db.query(`select account from core.pulse_signals where workspace_id = $1 and account is not null group by account order by count(*) desc, account limit 1000`, [workspaceId])).rows) add(r.account)
  return [...best.values()].sort((a, b) => a.localeCompare(b)).slice(0, MAX)
}
