// Makes the Anchor CX "Health score trust" launch show the closed loop: customers raised the problem before launch, and since the go they have raised it far less.
//
//   npx tsx scripts/demo-closed-loop.ts            dry run: does the work in a transaction, says what it would do and what the verdict would be, rolls back
//   npx tsx scripts/demo-closed-loop.ts --yes      does it
//   npx tsx scripts/demo-closed-loop.ts --project "Name" --topic "words in the topic title" --yes
//
// What it does: needs the project's launch to have its final go (it does not give one); moves the go back to 45 days ago if it is more recent; adds invented signals about the topic
// (a fuller history of complaints in the 60 days before the go from six Anchor CX accounts, two since); links the project to the topic if it is not; then starts the watch and reads it. Safe to run again: a signal
// already added (by its id) is left alone, and an existing watch is kept. Nothing is deleted. The accounts and quotes are invented (Anchor CX is a fictional company).
// @ts-expect-error the migration helpers are plain .mjs with no types
import { loadEnvFile } from '../db/migrate.mjs'
import { findConnectionString, lazyPgDb, type Db } from '../server/db.js'
import { addDays, getWatch, startWatch } from '../server/closed-loop.js'
import { checkWatches, getChecks } from '../server/closed-loop-verdict.js'

class DryRun extends Error {}

const ACCOUNTS = ['Northwind Logistics', 'Contoso Health', 'Fabrikam Retail', 'Tailspin Travel', 'Adventure Works', 'Wide World Importers']
const BEFORE = [
  'The health score dropped overnight and nobody could tell me why.',
  'I do not trust the score anymore. It said green on an account that churned.',
  'Customers ask why their health went amber and I have no answer.',
  'Our execs stopped looking at the score in the weekly review.',
  'The score and the renewal forecast disagree and I cannot explain it.',
  'I explain the score from memory because the product does not say why.',
  'Another account went red with no reason shown.',
  'The score moved twelve points on a Friday and nobody told us.',
  'We ignore the score for strategic accounts now.',
  'I need to know which factors moved the score. Right now it is a number with no story.',
  'The score was green but the customer was evaluating other vendors.',
  'Score changes are impossible to defend on a customer call.',
  'A customer asked what the score is made of and I had nothing to show them.',
  'The score fell again this week and the account owner learned about it from the customer.',
  'I stopped quoting the health score in renewal reviews. Nobody believes it.',
  'Why did Contoso go from green to red in a day? The product gives no hint.',
  'Support sees a healthy account while the score says at risk. Which one is right?',
  'We built our own spreadsheet because we cannot trust the score.',
  'The score gives no reason, so my director asks me to justify it every Monday.',
  'Another executive asked me to explain the score and I could not.',
  'I need the score to show its factors. Without that I cannot use it on a call.',
  'The score contradicted what the customer told us in the QBR. No explanation.',
  'Nobody can say what moves the health score. It feels random.',
  'We lost half an hour in the review arguing about why an account turned red.',
  'The score alone is not enough. Tell me what changed and why.',
  'My team treats the score as noise now. That is a problem for a core product.',
]
const SINCE = ['The factor list helps, but one account still went amber without a clear reason.', 'The score is better explained now, though the history view is slow to load.']

export async function fillDemoLoop(db: Db, slug: string, projectName: string, topicWords: string, apply: boolean): Promise<string[]> {
  const lines: string[] = []
  const say = (s: string) => lines.push(s)
  const ws = (await db.query('select id from core.workspaces where slug = $1', [slug])).rows[0]
  if (!ws) throw new Error(`No workspace "${slug}".`)
  const wdb = db.inWorkspace(ws.id)
  try {
    await wdb.transaction(async (tx) => {
      const project = (await tx.query('select id from core.projects where name = $1 and workspace_id = $2', [projectName, ws.id])).rows[0]
      if (!project) throw new Error(`No project named "${projectName}".`)
      const launch = (await tx.query('select id, name from delivery.launches where project_id = $1', [project.id])).rows[0]
      if (!launch) throw new Error(`"${projectName}" has no launch yet.`)
      const go = (await tx.query(`select id, answer, answered_at from delivery.launch_answers where launch_id = $1 and step = 'final_decision' order by answered_at desc limit 1`, [launch.id])).rows[0]
      if (!go || !['go', 'go_with_conditions'].includes(go.answer)) throw new Error(`The launch "${launch.name}" has no final go yet. Give it one in the app, then run this again.`)
      const goDay = new Date(go.answered_at).toISOString().slice(0, 10)
      const target = addDays(new Date().toISOString().slice(0, 10), -45)
      const started = goDay > target ? target : goDay
      if (started !== goDay) {
        say(`moving the final go from ${goDay} to ${started} (45 days ago), so there is something to read`)
        await tx.query(`update delivery.launch_answers set answered_at = $2::date + time '12:00' where id = $1`, [go.id, started])
        await tx.query('select delivery.mirror_launch_approvals($1)', [ws.id]) // the shared approvals copy follows
      } else say(`the final go is on ${goDay}`)

      const topic = (await tx.query(`select id, title from core.pulse_topics where workspace_id = $1 and status = 'active' and title ilike $2 order by created_at limit 1`, [ws.id, `%${topicWords}%`])).rows[0]
      if (!topic) throw new Error(`No active topic with "${topicWords}" in its title.`)
      say(`topic: ${topic.title}`)
      if (!(await tx.query('select 1 from core.pulse_project_links where project_id = $1 and topic_id = $2', [project.id, topic.id])).rows.length) {
        say('linking the project to the topic')
        await tx.query(`insert into core.pulse_project_links (workspace_id, project_id, topic_id, topic_title, signal_count) values ($1, $2, $3, $4, 26)`, [ws.id, project.id, topic.id, topic.title])
      }
      let added = 0
      const put = async (id: string, body: string, account: string, on: string, kind: string) => {
        const made = await tx.query(
          `insert into core.pulse_signals (workspace_id, body, kind, channel, source, source_label, account, occurred_on, status, kept_at, external_id)
           values ($1, $2, $3, 'call_notes', 'notes', 'Customer call', $4, $5::date, 'kept', now(), $6) on conflict (workspace_id, source, external_id) where external_id is not null do nothing returning id`,
          [ws.id, body, kind, account, on, id],
        )
        if (made.rows[0]) {
          added++
          await tx.query(`insert into core.pulse_topic_signals (signal_id, topic_id, workspace_id) values ($1, $2, $3)`, [made.rows[0].id, topic.id, ws.id])
        }
      }
      for (const [i, body] of BEFORE.entries()) await put(`demo-closed-loop-before-${i}`, body, ACCOUNTS[i % 6], addDays(started, -(2 + Math.floor(i * 2.2))), i % 3 === 0 ? 'request' : 'complaint')
      for (const [i, body] of SINCE.entries()) await put(`demo-closed-loop-since-${i}`, body, ACCOUNTS[i % 6], addDays(started, 12 + i * 15), 'complaint')
      say(`${added} invented signals added (${BEFORE.length + SINCE.length - added} were there already)`)

      say(`watch: ${await startWatch(tx, ws.id, launch.id)}`)
      const watch = await getWatch(tx, ws.id, launch.id)
      if (watch) {
        await checkWatches(tx, ws.id, new Date())
        const checks = await getChecks(tx, ws.id, watch.id)
        const last = checks[checks.length - 1]
        say(last ? `verdict: ${last.verdict} (${last.confidence} confidence). ${last.reason}` : 'no reading yet')
      }
      if (!apply) throw new DryRun()
    })
  } catch (err) {
    if (!(err instanceof DryRun)) throw err
  }
  return lines
}

if (process.argv[1] && process.argv[1].endsWith('demo-closed-loop.ts')) {
  const args = process.argv.slice(2)
  const apply = args.includes('--yes')
  const arg = (name: string, d: string) => (args.indexOf(name) >= 0 ? args[args.indexOf(name) + 1] : d)
  loadEnvFile()
  const env = process.env as Record<string, string | undefined>
  const url = findConnectionString(env)
  if (!url) {
    console.error('No connection string found. Put it in db/.env.local (see db/README.md).')
    process.exit(1)
  }
  const slug = env.WORKSPACE_SLUG || env.DEMO_WORKSPACE_SLUG || 'higherwave-demo'
  const project = arg('--project', 'Health score trust')
  console.log(`Target: ${new URL(url).host}, workspace "${slug}", project "${project}"${apply ? '' : '  (dry run: nothing is written)'}`)
  fillDemoLoop(lazyPgDb(env)(), slug, project, arg('--topic', 'score'), apply)
    .then((lines) => {
      lines.forEach((l) => console.log('  ' + l))
      console.log(apply ? 'Done.' : 'Dry run only. Run again with --yes to apply.')
      process.exit(0)
    })
    .catch((err) => {
      console.error(err instanceof Error ? err.message : err)
      process.exit(1)
    })
}
