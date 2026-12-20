// Case study PDFs: the storyboard-style page for a project's brief and for a case study written by hand. Run with: npm run test:api
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createApp } from './app.js'
import { createDemoDatabase } from './test-utils.js'
import { caseStudyHtml, sheetFromStudy } from './case-study-export.js'

declare global {
  interface Response {
    json(): Promise<any>
  }
}

const headers = { authorization: 'Bearer s3cret' }

test('a case study written by hand becomes a PDF, escaped, recorded as an export; an unknown one is not found', async () => {
  const { db, pglite } = await createDemoDatabase()
  const seen: string[] = []
  const app = createApp({ env: { DEV_TOKEN: 's3cret' }, getDb: () => db, pdf: async (html) => { seen.push(html); return Buffer.from('%PDF-1.4 test') } })
  const list = (await (await app.request('/api/v1/insights/case-studies', { headers })).json()).data
  assert.ok(list.length > 0, 'the demo has written case studies')
  const one = list[0]
  const res = await app.request(`/api/v1/insights/case-studies/${one.id}/pdf`, { headers })
  assert.equal(res.status, 200)
  assert.equal(res.headers.get('content-type'), 'application/pdf')
  assert.match(res.headers.get('content-disposition') ?? '', /attachment; filename=".+-case-study\.pdf"/)
  assert.match(seen[0], /What the team did/)
  assert.match(seen[0], /What happened/)
  assert.ok(seen[0].includes(one.title.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')), 'the title is on the page')
  const audit = (await pglite.query<any>(`select verb, after from core.audit_log where entity = 'insights.case_studies' and entity_id = $1`, [one.id])).rows
  assert.equal(audit.length, 1)
  assert.equal(audit[0].verb, 'exported')
  assert.equal((await app.request('/api/v1/insights/case-studies/00000000-0000-4000-8000-000000000000/pdf', { headers })).status, 404)
  assert.equal((await app.request('/api/v1/insights/case-studies/not-an-id/pdf', { headers })).status, 404)
})

test('a project’s brief becomes a PDF, and every piece of text is escaped', async () => {
  const { db } = await createDemoDatabase()
  const app = createApp({ env: { DEV_TOKEN: 's3cret' }, getDb: () => db, pdf: async () => Buffer.from('%PDF-1.4 test') })
  // Any project has a brief (sections that do not exist yet read as empty); the gallery lists only those where something worked.
  const projects = (await (await app.request('/api/v1/projects', { headers })).json()).data
  assert.ok(projects.length > 0)
  const res = await app.request(`/api/v1/projects/${projects[0].id}/case-study.pdf`, { headers })
  assert.equal(res.status, 200)
  assert.equal((await app.request('/api/v1/projects/00000000-0000-4000-8000-000000000000/case-study.pdf', { headers })).status, 404)
  const html = caseStudyHtml(sheetFromStudy({ id: 'x', title: '<script>alert(1)</script>', summary: 'A & B', outcome: '<b>won</b>', ownerTeam: null, date: null, color: 'blue', themes: [], quotes: [{ id: 'q', text: '<img src=x onerror=1>', speaker: 'Sam', session: 'S1' }], opportunities: 0, prompt: '' }))
  assert.ok(!html.includes('<script>alert') && !html.includes('<img src=x') && !html.includes('<b>won'))
  assert.match(html, /&lt;script&gt;/)
})
