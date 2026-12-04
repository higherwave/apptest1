// The revenue behind a launch's watch: of the accounts that raised the problem before launch, which have gone quiet, which still raise it, and how much ARR (copied from Salesforce,
// read only) sits behind each group. It never changes a verdict; it says what the verdict is worth. Shown only to people who may see Conversational Intelligence's ARR.
//
// Each counted account (the ones that have the release) is sorted by what it said:
//   still raising   it has said at least one problem about the watched topics since the go
//   quiet           it said nothing since the go, and at its own earlier pace it would have by now (about one or more signals expected): silence that means something
//   unclear         it said nothing, but too little was expected from it (or the launch is too young) for the quiet to mean anything. Silence is not success.
// Accounts the release has not reached are listed apart, so their ARR is never counted as won.
import type { Queryable } from './db.js'
import { accountCountsBetween, addDays, BASELINE_DAYS, reachedAccounts, type Watch } from './closed-loop.js'
import { arrByName } from './pulse-accounts.js'
import { rulesFor } from './watch-rules.js'

export type ArrState = 'quiet' | 'still' | 'unclear' | 'not_reached'
export type ArrAccount = { id: string; state: ArrState; arr: number | null; before: number; since: number }
export type ArrGroup = { accounts: number; arr: number }
export type WatchArr = {
  quiet: ArrGroup
  still: ArrGroup
  unclear: ArrGroup
  notReached: ArrGroup
  /** Accounts with no ARR in the copy from Salesforce (not found, or no account name match): counted in the groups above but not in their ARR. */
  withoutArr: number
  accounts: ArrAccount[]
}

/** At its own earlier pace an account must have been expected to raise the problem at least this many times by now for its silence to count as quiet. */
export const MIN_EXPECTED_FOR_QUIET = 1

/** Pure: the state of one reached account from what it said before and since. */
export function stateOf(before: number, since: number, days: number, minDays: number): Exclude<ArrState, 'not_reached'> {
  if (since > 0) return 'still'
  const expected = (before * days) / BASELINE_DAYS
  return days >= minDays && expected >= MIN_EXPECTED_FOR_QUIET ? 'quiet' : 'unclear'
}

/** The ARR picture of a watch as of `today`, or null when no ARR has been copied from Salesforce (then there is nothing honest to say about money). */
export async function watchArr(db: Queryable, workspaceId: string, watch: Watch, today: string): Promise<WatchArr | null> {
  const known = await arrByName(db, workspaceId)
  if (!known.size) return null
  const rules = await rulesFor(db, workspaceId)
  const topicIds = watch.topics.map((t) => t.id)
  const words = watch.scope === 'words' ? watch.words : null
  const days = Math.max(0, Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${watch.startedOn}T00:00:00Z`)) / 86_400_000))
  const before = await accountCountsBetween(db, workspaceId, topicIds, addDays(watch.startedOn, -BASELINE_DAYS), watch.startedOn, words)
  const since = await accountCountsBetween(db, workspaceId, topicIds, watch.startedOn, addDays(today, 1), words)
  const reached = new Set(reachedAccounts(watch))
  const accounts: ArrAccount[] = watch.cohort.map((id) => {
    const b = before.get(id) ?? 0
    const s = since.get(id) ?? 0
    const state: ArrState = reached.has(id) ? stateOf(b, s, days, rules.MIN_DAYS) : 'not_reached'
    return { id, state, arr: known.get(id)?.arr ?? null, before: b, since: s }
  })
  const group = (state: ArrState): ArrGroup => {
    const list = accounts.filter((a) => a.state === state)
    return { accounts: list.length, arr: Math.round(list.reduce((n, a) => n + (a.arr ?? 0), 0) * 100) / 100 }
  }
  return { quiet: group('quiet'), still: group('still'), unclear: group('unclear'), notReached: group('not_reached'), withoutArr: accounts.filter((a) => a.arr === null).length, accounts }
}
