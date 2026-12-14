// The older finished demo project: it must meet the case study rule by itself (confirmed at 180 days), be safe to run twice, and leave the rest alone.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { listCaseBriefs } from './case-briefs.js'
import { getMeasureResults } from './measure-results.js'
// @ts-expect-error plain ESM seed
import { uid } from '../db/seed/seed.mjs'
import { createDemoDatabase } from './test-utils.js'
import { addFinishedProject, FINISHED_PROJECT_ID, FINISHED_PROJECT_NAME } from '../scripts/demo-finished-project.js'

test('the finished project is a case study by the normal rules, with its customers’ topic better and confirmed', async () => {
  const { db } = await createDemoDatabase({ anchor: true })
  const ws = uid('workspace')
  const wdb = db.inWorkspace(ws)
  const today = new Date().toISOString().slice(0, 10)
  const projects = async () => Number((await wdb.query('select count(*)::int as n from core.projects')).rows[0].n)
  const before = await projects()

  let lines: string[] = []
  await wdb.transaction(async (tx) => { lines = await addFinishedProject(tx, ws, uid('user:david'), today) })
  assert.match(lines[1], /at 180 days: worked: .* better \(confirmed/)

  const brief = (await listCaseBriefs(wdb, ws)).find((b) => b.projectId === FINISHED_PROJECT_ID)
  assert.equal(brief?.projectName, FINISHED_PROJECT_NAME)
  assert.ok(brief!.evidence.length >= 3 && brief!.decisions!.requirements.length === 2)
  const results = await getMeasureResults(wdb, ws, null)
  const mine = results.themes.flatMap((t) => t.projects).find((p) => p.projectId === FINISHED_PROJECT_ID)
  assert.equal(mine?.caseStudy, true)
  assert.equal(mine?.watch?.result, 'worked')

  await wdb.transaction(async (tx) => { lines = await addFinishedProject(tx, ws, uid('user:david'), today) })
  assert.match(lines[0], /already there/)
  assert.equal(await projects(), before + 1)
})
