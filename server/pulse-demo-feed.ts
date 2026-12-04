// The demo's daily feed: a read-only demo has no Slack, Salesforce or HubSpot behind it, so without this its Conversational Intelligence page would stand still and
// its signals would age (a signal counts in full for 30 days, then fades) until every topic read "fading". With PULSE_DEMO_FEED=true, each day the workspaces that
// show Conversational Intelligence in the read-only demo get one new Anchor CX sample signal, dated that day, taken in turn from the pool below. New signals are sorted by the
// built-in simulation only: no model is ever called, so a feed costs nothing. Real workspaces (those without the demo switch on) are never touched. Signals are
// fictional (Anchor CX is a made-up company, so are its people and accounts).
import type { Db } from './db.js'
import { updateTopics } from './pulse.js'

type FeedItem = { body: string; kind: 'complaint' | 'request' | 'praise' | 'question'; source: 'slack' | 'notes'; label: string; by: string; account: string }

// About a month of days before one repeats, mixing the four stories the demo tells (trust in the health score, handoffs, reporting, renewal prep), in Slack and call notes.
// The health score story is the one that has LAUNCHED (the factor list shipped): its feed items are mostly praise and a few complaints that remain, so the closed loop
// (server/closed-loop.ts) shows a launch that is working. Praise is not a problem signal, so it does not count against the launch.
export const FEED_POOL: FeedItem[] = [
  { body: 'Another account went red this morning and the health score gave no reason. I had to guess on the call with the customer.', kind: 'complaint', source: 'slack', label: '#cs-feedback', by: 'Marcus Bell', account: 'Northwind Logistics' },
  { body: 'The health score now lists the three factors that moved it most. That is all I needed to explain it on the call.', kind: 'praise', source: 'notes', label: 'Customer call, Contoso', by: 'Priya Raman', account: 'Contoso Health' },
  { body: 'My director asked why the score and the renewal forecast differ. Is there a way to see the factors for both side by side?', kind: 'question', source: 'notes', label: 'Renewal call with Fabrikam', by: 'Jordan Alvarez', account: 'Fabrikam Retail' },
  { body: 'We started using the health score again for strategic accounts now that it shows its reasons.', kind: 'praise', source: 'slack', label: '#cs-feedback', by: 'Lucia Ferreira', account: 'Tailspin Travel' },
  { body: 'The score is green but the customer told us on the call they are evaluating other vendors. Something is missing from the score.', kind: 'complaint', source: 'notes', label: 'QBR notes, Adventure Works', by: 'Tom Okafor', account: 'Adventure Works' },
  { body: 'The history of why the health score changed is what I asked for. It is a number with a story now.', kind: 'praise', source: 'slack', label: '#cs-feedback', by: 'Samir Qureshi', account: 'Wide World Importers' },
  { body: 'When support hands a case to success I get a ticket link and no history. I start the investigation again from scratch.', kind: 'complaint', source: 'slack', label: '#cs-feedback', by: 'Ben Nakamura', account: 'Contoso Health' },
  { body: 'Can a handoff carry the account history with it? A Slack message that says please take this one is not enough.', kind: 'request', source: 'notes', label: 'Support and success sync', by: 'Marcus Bell', account: 'Northwind Logistics' },
  { body: 'The customer heard from support and success in the same week and neither team knew about the other call.', kind: 'complaint', source: 'notes', label: 'Customer meeting follow-up', by: 'Lucia Ferreira', account: 'Tailspin Travel' },
  { body: 'We lost a day on a hard case because the handoff note had no context. A shared view of the account would fix that.', kind: 'complaint', source: 'slack', label: '#cs-feedback', by: 'Jordan Alvarez', account: 'Fabrikam Retail' },
  { body: 'I rebuilt the monthly portfolio report by hand again. Three exports and four hours I would rather spend with customers.', kind: 'complaint', source: 'notes', label: 'Discovery call, Fabrikam', by: 'Derek Hollis', account: 'Fabrikam Retail' },
  { body: 'A weekly digest of accounts that changed would save my Monday. I would read it every single week.', kind: 'request', source: 'slack', label: '#cs-feedback', by: 'Ben Nakamura', account: 'Contoso Health' },
  { body: 'Our board wants one page of renewals at risk. Today I rebuild that slide by hand before every quarterly review.', kind: 'request', source: 'notes', label: 'Executive briefing call', by: 'Tom Okafor', account: 'Adventure Works' },
  { body: 'The report I send leadership is out of date by the time it lands. I need it to update itself.', kind: 'complaint', source: 'slack', label: '#cs-feedback', by: 'Samir Qureshi', account: 'Wide World Importers' },
  { body: 'Can I schedule the portfolio report to arrive in my inbox on Monday morning instead of building it each time?', kind: 'request', source: 'notes', label: 'Customer call, Northwind', by: 'Marcus Bell', account: 'Northwind Logistics' },
  { body: 'Preparing a renewal still means five tabs. The context is all there, just never on one page.', kind: 'complaint', source: 'notes', label: 'Renewal prep shadowing', by: 'Jordan Alvarez', account: 'Fabrikam Retail' },
  { body: 'The renewal playbook is built for mid-market. My enterprise accounts need different steps and I cannot edit it.', kind: 'request', source: 'slack', label: '#cs-feedback', by: 'Priya Raman', account: 'Contoso Health' },
  { body: 'Before a renewal call I want the open opportunity, the health trend and the last three conversations in one place.', kind: 'request', source: 'notes', label: 'Renewal call with Tailspin', by: 'Lucia Ferreira', account: 'Tailspin Travel' },
  { body: 'Which of my accounts have an open renewal and a falling health score at the same time? I cannot see that today.', kind: 'question', source: 'notes', label: 'Renewal call with Contoso', by: 'Priya Raman', account: 'Contoso Health' },
  { body: 'The Customer 360 timeline is the first thing I open every morning. It really saves me time.', kind: 'praise', source: 'slack', label: '#cs-feedback', by: 'Lucia Ferreira', account: 'Tailspin Travel' },
  { body: 'Renewal prep took me an hour per account last quarter. A single renewal page would cut that to ten minutes.', kind: 'complaint', source: 'notes', label: 'Renewal prep shadowing', by: 'Tom Okafor', account: 'Adventure Works' },
  { body: 'The health score dropped twelve points on a Friday and the account owner only found out on Monday. Nobody told us.', kind: 'complaint', source: 'slack', label: '#cs-feedback', by: 'Derek Hollis', account: 'Wide World Importers' },
  { body: 'I can finally explain to a customer why their account turned amber, because the product says so.', kind: 'praise', source: 'notes', label: 'Customer call, Fabrikam', by: 'Jordan Alvarez', account: 'Fabrikam Retail' },
  { body: 'Would a handoff checklist help? Support passes the case, success confirms what they received, and nothing gets lost.', kind: 'question', source: 'slack', label: '#cs-feedback', by: 'Ben Nakamura', account: 'Contoso Health' },
  { body: 'The monthly report takes me half a day. If the digest sent itself I could spend that on at-risk accounts.', kind: 'complaint', source: 'notes', label: 'Discovery call, Northwind', by: 'Marcus Bell', account: 'Northwind Logistics' },
  { body: 'My enterprise renewals need their own playbook steps. Right now I keep a private checklist in a doc.', kind: 'request', source: 'notes', label: 'QBR notes, Contoso', by: 'Priya Raman', account: 'Contoso Health' },
  { body: 'One line per factor is exactly what makes the score something I can defend. Thank you for adding it.', kind: 'praise', source: 'slack', label: '#cs-feedback', by: 'Tom Okafor', account: 'Adventure Works' },
  { body: 'Another team opened a ticket for the same customer this week. A shared account view would have told them it was handled.', kind: 'complaint', source: 'slack', label: '#cs-feedback', by: 'Samir Qureshi', account: 'Wide World Importers' },
  { body: 'Our executives want renewals at risk on one screen they can open themselves, not a slide I send on Fridays.', kind: 'request', source: 'notes', label: 'Executive briefing call', by: 'Lucia Ferreira', account: 'Tailspin Travel' },
  { body: 'I love the new timeline filters. Finding the last call with an account takes seconds now.', kind: 'praise', source: 'notes', label: 'Customer call, Tailspin', by: 'Lucia Ferreira', account: 'Tailspin Travel' },
]

/** The whole days since 1970 (UTC): the same all day, so the hourly job can run many times and add the day's signal once. */
export const dayNumber = (now: Date) => Math.floor(now.getTime() / 86_400_000)
const isoDate = (now: Date) => now.toISOString().slice(0, 10)

/**
 * Adds today's demo signal to each workspace that shows Conversational Intelligence in the read-only demo (and has it on), then sorts it into the topics with the simulation.
 * Safe to call every hour: the signal for a day is keyed on that day, so a second call adds nothing and sorts nothing.
 */
export async function runDemoFeed(platformDb: Db, now: Date = new Date()): Promise<{ workspaces: number; added: number }> {
  const on = (
    await platformDb.query(
      `select d.workspace_id from core.workspace_features d join core.workspace_features p on p.workspace_id = d.workspace_id and p.feature = 'pulse' and p.enabled
        where d.feature = 'pulse_demo' and d.enabled`,
    )
  ).rows as { workspace_id: string }[]
  const day = dayNumber(now)
  const item = FEED_POOL[day % FEED_POOL.length]
  let added = 0
  for (const { workspace_id } of on) {
    try {
      const db = platformDb.inWorkspace(workspace_id)
      const inserted = await db.query(
        `insert into core.pulse_signals (workspace_id, body, kind, channel, source, source_label, said_by, account, occurred_on, status, external_id)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9::date, 'kept', $10)
         on conflict (workspace_id, source, external_id) where external_id is not null do nothing returning id`,
        [workspace_id, item.body, item.kind, item.source === 'slack' ? 'slack' : 'call_notes', item.source, item.label, item.by, item.account, isoDate(now), `demo-feed-${day}`],
      )
      if (inserted.rows.length) {
        added++
        await updateTopics(db, { workspaceId: workspace_id, userId: null }, 'attach') // the simulation: no model call
      }
    } catch (err) {
      console.error('demo feed failed', err instanceof Error ? err.message : err)
    }
  }
  return { workspaces: on.length, added }
}
