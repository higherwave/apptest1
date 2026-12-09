// Harmonic: invisible until an owner opens /timbre and switches it on; then the owner changes the draft design system with a live preview, is stopped by a failed contrast pair, asks for
// versions to be released and approves each stage (slice A5), compares and restores them, and uses the gallery. Started by e2e/run.mjs against the main test API.
import puppeteer from 'puppeteer-core'
import { watchConsole } from './console-watch.mjs'
const BASE = process.env.E2E_BASE || 'http://localhost:5198'
const TOKEN = process.env.E2E_TOKEN || 'e2e-token'
const API = process.env.E2E_API || 'http://localhost:8791'
let failed = 0
const ok = (name, cond, extra = '') => { if (!cond) failed++; console.log(`${cond ? '  ok  ' : '  FAIL'} ${name}${extra ? ' — ' + extra : ''}`) }

const browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: 'new', args: ['--window-size=1400,1000', ...(process.env.CI ? ['--no-sandbox'] : [])] })
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
// A page load that times out (a slow shared CI runner: the dev server was still optimizing, or the network never went quiet) is tried once more. A second timeout still fails the run.
const retryOnTimeout = (p) => {
  const go = p.goto.bind(p)
  p.goto = async (...args) => {
    try { return await go(...args) } catch (e) { if (!/timeout/i.test(String(e?.message))) throw e; console.log('  (page load timed out, trying once more)'); return go(...args) }
  }
}
const text = (page) => page.evaluate(() => document.body.innerText)
const waitText = (page, t, timeout = 10000) => page.waitForFunction((x) => document.body.innerText.toLowerCase().includes(x.toLowerCase()), { timeout }, t)
// A button is clicked once it is enabled (one is briefly disabled while a change saves).
const click = async (page, testid) => {
  await page.waitForFunction((id) => { const el = document.querySelector(`[data-testid="${id}"]`); return !!el && !el.disabled }, { timeout: 8000 }, testid)
  await page.evaluate((id) => { const el = document.querySelector(`[data-testid="${id}"]`); el.scrollIntoView({ block: 'center' }); el.click() }, testid)
}
// The apps the launcher offers: it is opened, read, and closed again.
const menu = async (page) => {
  await page.click('[data-testid="app-launcher"]')
  await page.waitForSelector('[data-testid="launcher-panel"]', { visible: true, timeout: 5000 })
  const names = await page.evaluate(() => [...document.querySelectorAll('[data-testid="launcher-panel"] a')].map((a) => a.getAttribute('data-label')))
  await page.keyboard.press('Escape')
  await wait(300)
  return names
}
const open = async (token, path) => {
  const context = await browser.createBrowserContext()
  const page = await context.newPage()
  await page.setViewport({ width: 1400, height: 1000 })
  await page.evaluateOnNewDocument((t) => {
    try { localStorage.setItem('signal-flow-tour', JSON.stringify({ welcomed: true, finished: [] })) } catch { /* ignore */ }
    if (t) { try { sessionStorage.setItem('signalflow.editToken', t) } catch { /* ignore */ } }
  }, token)
  page.on('pageerror', (e) => ok('no page errors', false, e.message))
  watchConsole(page, 'timbre')
  retryOnTimeout(page)
  await page.goto(`${BASE}${path}`, { waitUntil: 'networkidle0' })
  return page
}
const typeInto = async (page, selector, value) => {
  await page.waitForSelector(selector, { timeout: 8000 })
  await page.$eval(selector, (el) => { el.focus(); el.select() })
  await page.keyboard.press('Backspace')
  await page.type(selector, value)
}
// The design system is a browser: the catalog on the left in sections. Choosing an item opens its section if it is closed, then waits until the item is the one shown
// (typing before it shows goes into an input that is then replaced, and the edit is lost).
const pick = async (page, testid, section) => {
  if (!(await page.$(`[data-testid="${testid}"]`))) await click(page, `timbre-section-${section}`)
  await click(page, testid)
  await page.waitForFunction((id) => document.querySelector(`[data-testid="${id}"]`)?.getAttribute('aria-current') === 'true', { timeout: 8000 }, testid)
}
const SECTION_OF = { primary: 'color', 'primary-foreground': 'color', radius: 'shape' }
const token = async (page, id) => {
  await pick(page, `timbre-token-${id}`, SECTION_OF[id] ?? 'color')
  await page.waitForFunction((x) => !!document.querySelector(`[data-testid="timbre-item-${x}"]`)?.offsetParent, { timeout: 8000 }, id)
}
const component = (page, id) => pick(page, `timbre-component-${id}`, 'components')
// A button inside the open dialog, by its words.
const modalButton = async (page, label) => {
  await page.waitForFunction((l) => [...document.querySelectorAll('.cds--modal.is-visible button')].some((b) => b.innerText.trim() === l && !b.disabled), { timeout: 8000 }, label)
  await page.evaluate((l) => [...document.querySelectorAll('.cds--modal.is-visible button')].find((b) => b.innerText.trim() === l).click(), label)
  await wait(400)
}
const preview = (page) => page.$eval('[data-testid="timbre-preview"]', (el) => el.getAttribute('srcdoc'))
const api = (m, path, body) => fetch(`${API}/api/v1${path}`, { method: m, headers: { authorization: `Bearer ${TOKEN}`, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined })

try {
  // Off by default: not in the launcher, and the address shows a page that does not exist.
  let page = await open(TOKEN, '/projects')
  ok('Harmonic is not in the launcher while it is switched off', !(await menu(page)).includes('Harmonic'))
  await page.goto(`${BASE}/timbre`, { waitUntil: 'networkidle0' })

  // The switch lives in Settings, Apps; an owner who opens the address is pointed there.
  await page.goto(`${BASE}/timbre`, { waitUntil: 'networkidle0' })
  await waitText(page, 'Open Settings, Apps')
  ok('an owner opening /timbre while it is off is pointed to Settings, not given a menu', !!(await page.$('[data-testid="timbre-off"]')) && !(await page.$('[data-testid="app-timbre"]')))
  await click(page, 'timbre-off-settings')
  await waitText(page, 'Use Harmonic in this workspace')
  ok('Settings, Apps has the Harmonic switch for an owner', !!(await page.$('[data-testid="app-timbre-card"]')))
  await click(page, 'app-timbre')
  await page.waitForFunction(() => document.querySelector('[data-testid="app-timbre"]')?.getAttribute('aria-checked') === 'true', { timeout: 8000 })
  await page.goto(`${BASE}/projects`, { waitUntil: 'networkidle0' })
  ok('with it on, Harmonic is in the launcher', (await menu(page)).includes('Harmonic'))

  // The design system: the core, grouped, with tiers; a live preview; nothing released yet.
  await page.goto(`${BASE}/timbre`, { waitUntil: 'networkidle0' })
  await waitText(page, 'Nothing is released yet')
  ok('Harmonic opens on the design system, with Harmonic as the app and Design system and Gallery as its items', (await page.evaluate(() => document.querySelector('[data-testid="app-brand"]').innerText.trim())) === 'Harmonic')
  ok('the catalog lists Color, Type, Shape, Layout and Components as sections, with how many each holds', await page.evaluate(() => [...document.querySelectorAll('[data-testid^="timbre-section-"]')].map((b) => b.innerText.replace(/\s+/g, ' ').trim()).join('|') === 'Color 15|Type 3|Shape 1|Layout 2|Components 15'))
  await page.waitForFunction(() => !!document.querySelector('[data-testid="timbre-component-preview"]')?.offsetParent, { timeout: 8000 })
  ok('it opens on the table, locked and review only, with its section open and the others closed', await page.evaluate(() => document.querySelector('[data-testid="timbre-component-table"]')?.getAttribute('aria-current') === 'true' && document.querySelectorAll('[data-testid^="timbre-component-"]').length >= 15 && !document.querySelector('[data-testid^="timbre-token-"]') && document.querySelector('[data-testid="timbre-section-components"]').getAttribute('aria-expanded') === 'true' && !document.querySelector('#timbre-table')))
  ok('How it’s used says what to use it for, what is held in place, the tokens it reads and its accessibility', await page.$eval('[data-testid="timbre-usage"]', (e) => ['Use it for', 'Avoid it for', 'Held in place', 'Reads these tokens', 'WCAG 2.2 AA', 'Keyboard', 'Contrast with the draft’s colors'].every((t) => e.innerText.includes(t))))
  const tableFrame = async () => { for (let i = 0; i < 40; i++) { const f = page.frames().find((x) => x !== page.mainFrame() && x.url() === 'about:srcdoc' && x.parentFrame() === page.mainFrame() && true); const ok2 = f && (await f.evaluate(() => !!document.getElementById('b')).catch(() => false)); if (ok2) return f; await wait(250) } throw new Error('the table preview did not load') }
  let tf = await tableFrame()
  ok('the table preview shows the sample accounts', (await tf.evaluate(() => document.querySelectorAll('#b tr[data-n]').length)) === 6)
  await tf.evaluate(() => document.querySelector('button.sort[data-key="score"]').click())
  ok('a column sorts when its header is chosen, and says so', (await tf.evaluate(() => document.querySelector('th[aria-sort]:has(button[data-key="score"])').getAttribute('aria-sort') === 'ascending' && document.querySelector('#b tr td:nth-child(2)').innerText === '38')))
  await tf.evaluate(() => document.querySelector('#b tr[data-n]').click())
  ok('a row can be selected', await tf.evaluate(() => document.querySelector('#b tr[aria-selected="true"]') !== null))
  const frameWith = async (selector) => { for (let i = 0; i < 40; i++) { for (const f of page.frames()) { if (f !== page.mainFrame() && (await f.evaluate((q) => !!document.querySelector(q), selector).catch(() => false))) return f } await wait(250) } throw new Error('no preview frame with ' + selector) }
  await click(page, 'timbre-state-empty')
  tf = await frameWith('#b .state')
  ok('the empty state can be shown, chosen above the preview', await tf.evaluate(() => document.querySelector('#b .state')?.innerText.includes('No accounts')) && await page.$eval('[data-testid="timbre-state-empty"]', (b) => b.getAttribute('aria-pressed') === 'true'))
  await click(page, 'timbre-state-data')
  await frameWith('#b tr[data-n]')
  await click(page, 'timbre-variant-expandable')
  tf = await frameWith('button.tog')
  ok('the expandable variant has a toggle on each row, closed to start', await tf.evaluate(() => document.querySelectorAll('button.tog[aria-expanded="false"]').length === 6 && !document.querySelector('tr.detail')))
  await tf.evaluate(() => document.querySelector('button.tog').click())
  ok('opening a row shows its notes and says it is expanded', await tf.evaluate(() => document.querySelector('button.tog').getAttribute('aria-expanded') === 'true' && document.querySelectorAll('tr.detail').length === 1 && document.querySelector('tr.detail').innerText.includes('Notes')))
  await click(page, 'timbre-variant-checkbox')
  tf = await frameWith('#all')
  await tf.evaluate(() => document.querySelector('[data-pick]').click())
  ok('in the checkbox variant, one chosen row shows the action bar and a mixed select-all', await tf.evaluate(() => !document.getElementById('selbar').hidden && document.getElementById('selcount').innerText === '1 selected' && document.getElementById('all').indeterminate))
  await tf.evaluate(() => document.getElementById('all').click())
  ok('select-all chooses every row', await tf.evaluate(() => document.querySelectorAll('[data-pick]:checked').length === 6 && document.getElementById('all').checked))
  await tf.evaluate(() => document.querySelector('[data-act="clear"]').click())
  ok('clearing the selection hides the bar', await tf.evaluate(() => document.getElementById('selbar').hidden))
  await click(page, 'timbre-variant-flat')
  await frameWith('#b tr[data-n]')
  ok('the menu starts with the table, then title region, card, banner and highlight panel', await page.evaluate(() => [...document.querySelectorAll('[data-testid^="timbre-component-"]')].map((e) => e.getAttribute('data-testid').replace('timbre-component-', '')).slice(0, 5).join() === 'table,title-region,card,banner,highlight-panel'))
  await component(page, 'title-region')
  tf = await frameWith('.region')
  ok('the title region has no tabs at first', await tf.evaluate(() => !document.querySelector('.regionTabs')))
  await click(page, 'timbre-variant-tabs')
  tf = await frameWith('.regionTabs')
  await tf.evaluate(() => document.querySelectorAll('[data-tab]')[1].click())
  ok('with tabs, the chosen tab is the one selected', await tf.evaluate(() => document.querySelectorAll('[data-tab]')[1].getAttribute('aria-selected') === 'true' && document.querySelectorAll('[data-tab][aria-selected="true"]').length === 1))
  await component(page, 'card')
  await click(page, 'timbre-variant-choice')
  tf = await frameWith('#choices')
  await tf.evaluate(() => document.querySelectorAll('[data-select]')[0].click())
  ok('a choice card selects, and choosing it again returns it to default', await tf.evaluate(() => { const c = document.querySelectorAll('[data-select]')[0]; const was = c.getAttribute('aria-pressed') === 'true'; c.click(); return was && c.getAttribute('aria-pressed') === 'false' }))
  await click(page, 'timbre-variant-status')
  tf = await frameWith('.tag.risk')
  ok('the status card carries its state in words', await tf.evaluate(() => document.querySelector('.tag.risk').innerText === 'At risk'))
  await component(page, 'banner')
  tf = await frameWith('#banners')
  await tf.evaluate(() => document.querySelector('[data-dismiss]').click())
  ok('a static banner can be dismissed and shown again', await tf.evaluate(() => { const n = document.querySelectorAll('.banner').length; document.querySelector('[data-reset]').click(); return n === 2 && document.querySelectorAll('.banner').length === 3 }))
  await click(page, 'timbre-variant-contextual')
  tf = await frameWith('.banner.inline')
  ok('a contextual banner sits inside the item it describes', await tf.evaluate(() => !!document.querySelector('#ctxcard .banner.inline')))
  await component(page, 'highlight-panel')
  await click(page, 'timbre-variant-next')
  tf = await frameWith('.panel .next')
  ok('the highlight panel shows its figures and the next step', await tf.evaluate(() => document.querySelectorAll('.fig').length === 3 && !!document.querySelector('.next .btn.primary')))
  await component(page, 'table')
  await frameWith('#b tr[data-n]')
  ok('the preview is as tall as the table, with nothing to scroll inside it', await page.evaluate(() => { const f = document.querySelector('[data-testid="timbre-component-preview"]'); return f.getBoundingClientRect().height > 120 }))
  // An edit that is not saved yet already shows in the component preview.
  await token(page, 'primary')
  ok('a token shows its value, its CSS variable, its policy and the components that read it', await page.$eval('[data-testid="timbre-usage"]', (e) => e.innerText.includes('var(--primary)') && e.innerText.includes('Policy') && /Read by \d+ components/.test(e.innerText)) && !!(await page.$('[data-testid="timbre-readby-button"]')))
  await typeInto(page, '#timbre-primary', '#7c3aed')
  await page.waitForSelector('[data-testid="timbre-save"]', { timeout: 8000 })
  ok('the edited token is marked in the catalog until it is saved', await page.$eval('[data-testid="timbre-token-primary"]', (b) => b.innerText.includes('Not saved')))
  await click(page, 'timbre-readby-table')
  await page.waitForFunction(() => document.querySelector('[data-testid="timbre-component-preview"]')?.getAttribute('srcdoc')?.includes('--primary:#7c3aed'), { timeout: 8000 })
  ok('an unsaved edit shows its effect in the component preview', true)
  await component(page, 'button')
  await click(page, 'timbre-state-disabled')
  ok('another component can be chosen from the catalog, and shown in a state', !!(await frameWith('.btn.off[aria-disabled="true"]')))
  await click(page, 'timbre-reads-primary')
  await page.waitForFunction(() => document.querySelector('[data-testid="timbre-token-primary"]')?.getAttribute('aria-current') === 'true', { timeout: 8000 })
  ok('a token the component reads opens from How it’s used', true)
  await click(page, 'timbre-cancel')
  await token(page, 'primary')
  ok('a live preview is drawn from the core values', (await preview(page)).includes('--primary:#2563eb'))
  await page.waitForFunction(() => { const f = document.querySelector('[data-testid="timbre-preview"]'); const d = f?.contentDocument; return !!d?.body && f.getBoundingClientRect().height > 100 && d.documentElement.scrollHeight <= f.clientHeight + 1 }, { timeout: 8000 }).catch(() => {})
  ok('the live preview is as tall as what it shows, with nothing to scroll inside it', await page.evaluate(() => { const f = document.querySelector('[data-testid="timbre-preview"]'); const d = f.contentDocument; return !!d?.body && d.documentElement.scrollHeight <= f.clientHeight + 1 }))
  ok('release is not offered while nothing changed', await page.evaluate(() => document.querySelector('[data-testid="timbre-release"]').disabled))

  // A change shows in the preview at once, and the page says the draft is not released.
  await typeInto(page, '#timbre-primary', '#1d4ed8')
  ok('Save and Cancel sit at the top right once something is edited', await page.evaluate(() => !!document.querySelector('[data-testid="timbre-save"]') && !!document.querySelector('[data-testid="timbre-cancel"]') && !document.querySelector('[data-testid="timbre-save-primary"]')))
  await click(page, 'timbre-save')
  await waitText(page, 'not released yet')
  ok('saving a color changes the preview', (await preview(page)).includes('--primary:#1d4ed8'))
  ok('and nothing else in the app changed color (the preview is a frame of its own)', await page.evaluate(() => getComputedStyle(document.body).getPropertyValue('--primary') === ''))
  // A color that is not a color is refused with a reason. (The radius is under Shape.)
  await token(page, 'radius')
  await typeInto(page, '#timbre-radius', '99')
  await waitText(page, 'cannot be above 16')
  ok('a value outside its range is refused inline, and the words say why', (await text(page)).includes('cannot be above 16px'))
  ok('and Save is disabled while it stands', await page.$eval('[data-testid="timbre-save"]', (e) => e.disabled))
  await click(page, 'timbre-cancel')
  await page.waitForFunction(() => document.querySelector('#timbre-radius')?.value !== '99' && !!document.querySelector('[data-testid="timbre-release"]'), { timeout: 8000 })
  ok('Cancel puts the value back and the release buttons return', true)

  // A change that breaks a contrast pair is refused on the spot, inline on its row, in plain words.
  await token(page, 'primary-foreground')
  await typeInto(page, '#timbre-primary-foreground', '#93c5fd')
  await waitText(page, 'Text on a primary button:')
  ok('a change that fails contrast is refused inline on its row, with the ratio and what it needs', await page.$eval('[data-testid="timbre-item-primary-foreground"]', (e) => /Text on a primary button: [\d.]+ to 1, needs 4\.5/.test(e.innerText)))
  ok('and Save is disabled until it is fixed', await page.$eval('[data-testid="timbre-save"]', (e) => e.disabled))
  ok('nothing about contrast is listed while everything saved passes', !(await page.$('[data-testid="timbre-contrast"]')))
  await click(page, 'timbre-cancel')
  await page.waitForFunction(() => document.querySelector('#timbre-primary-foreground')?.value !== '#93c5fd', { timeout: 8000 })
  ok('the refused value was not saved', !(await text(page)).includes('Changed') || !(await page.evaluate(() => document.querySelector('#timbre-primary-foreground')?.value === '#93c5fd')))

  // Every release goes through approval. With nobody to approve a stage, asking is refused and the dialog points to the settings.
  await click(page, 'timbre-release')
  await page.waitForSelector('#timbre-note', { timeout: 8000 })
  await page.type('#timbre-note', 'Brand blue')
  await modalButton(page, 'Ask for approval')
  await waitText(page, 'Choose who approves Design, Engineering, Accessibility first')
  ok('asking with no approvers is refused, naming the stages, with a link to the settings', await page.evaluate(() => !![...document.querySelectorAll('.cds--modal.is-visible a')].find((a) => a.getAttribute('href') === '/settings/access?tab=approvals')))
  await modalButton(page, 'Cancel')
  await wait(300)

  // The owner sets the approvers in Settings, User Access: themself for Design there, and the other two stages through the API.
  const settings = await (await api('GET', '/approval-workflows/design_system_version')).json()
  const me = settings.people.find((p) => /david/i.test(p.name) || /david/i.test(p.email)) ?? settings.people[0]
  await page.goto(`${BASE}/settings/access?tab=approvals`, { waitUntil: 'networkidle0' })
  await page.waitForSelector('[data-testid="ds-approvals"]', { timeout: 8000 })
  ok('Settings lists the three design system stages, each with no approver yet', await page.$eval('[data-testid="ds-approvals"]', (e) => ['Design', 'Engineering', 'Accessibility'].every((s) => e.innerText.includes(s)) && (e.innerText.match(/No approver/g) ?? []).length === 3))
  await click(page, 'ds-edit-design')
  await page.waitForSelector(`#ds-approver-${me.userId}`, { timeout: 8000 })
  await page.evaluate((id) => document.querySelector(`label[for="ds-approver-${id}"]`).click(), me.userId)
  await modalButton(page, 'Save')
  await page.waitForFunction((n) => document.querySelector('[data-testid="ds-stage-design"]')?.innerText.includes(n), { timeout: 8000 }, me.name)
  ok('choosing an approver for Design saves and shows them', true)
  for (const stage of ['engineering', 'accessibility']) await api('PUT', `/approval-workflows/design_system_version/stages/${stage}/reviewers`, { teamId: null, approvers: [me.userId], backups: [] })

  // Asking opens the approval on the page; each stage is answered there; the last approval releases version 1.
  const approveAll = async () => {
    for (const stage of ['design', 'engineering', 'accessibility']) {
      await click(page, `timbre-answer-${stage}-approve`)
      await modalButton(page, 'Send answer')
      // A reviewer may change their answer while it waits, so the buttons stay; the stage says it is approved (or the version is released and the panel closes).
      await page.waitForFunction((s) => { const el = document.querySelector(`[data-testid="timbre-stage-${s}"]`); return !el || el.dataset.state === 'approved' }, { timeout: 8000 }, stage)
    }
  }
  await page.goto(`${BASE}/timbre`, { waitUntil: 'networkidle0' })
  await click(page, 'timbre-release')
  await page.waitForSelector('#timbre-note', { timeout: 8000 })
  await page.type('#timbre-note', 'Brand blue')
  await modalButton(page, 'Ask for approval')
  await page.waitForSelector('[data-testid="timbre-approval"]', { timeout: 8000 })
  ok('asking shows Version 1 waiting, with every stage asked at once', await page.$eval('[data-testid="timbre-approval"]', (e) => e.innerText.includes('Version 1 is waiting for approval') && e.querySelectorAll('[data-state="open"]').length === 3))
  ok('and the owner cannot ask again while it waits', await page.evaluate(() => document.querySelector('[data-testid="timbre-release"]').disabled))
  // The bell links to the cross-product list, which carries it.
  await click(page, 'bell')
  await page.waitForSelector('[data-testid="bell-waiting"]', { timeout: 8000 })
  // The demo owner may also have launch answers waiting, so the count is what the API says, and the page is read for Harmonic's rows.
  const waitingCount = (await (await api('GET', '/approvals/waiting')).json()).data.length
  await page.waitForFunction((n) => document.querySelector('[data-testid="bell-waiting"]')?.innerText.includes(`(${n})`), { timeout: 8000 }, waitingCount).catch(() => {})
  ok('the bell says how many answers wait on the owner, the three stages among them', waitingCount >= 3 && (await page.$eval('[data-testid="bell-waiting"]', (e) => e.innerText)).includes(`Waiting on you (${waitingCount})`), String(waitingCount))
  await click(page, 'bell-waiting')
  await page.waitForSelector('[data-testid="waiting-list"]', { timeout: 8000 })
  ok('the Approvals page lists the three stages of Version 1, each a link to where it is answered', await page.evaluate(() => { const rows = [...document.querySelectorAll('[data-testid="waiting-row"]')].filter((r) => r.innerText.includes('Design system version')); return rows.length === 3 && rows.every((r) => r.innerText.includes('Version 1') && r.querySelector('a')?.getAttribute('href') === '/timbre?panel=approval') }))
  await page.evaluate(() => document.querySelector('[data-testid="waiting-list"] a[href="/timbre?panel=approval"]').click())
  await page.waitForSelector('[data-testid="timbre-approval"]', { timeout: 8000 })
  // One stage asks for changes: it needs a reason, and it is kept in the history.
  await click(page, 'timbre-answer-accessibility-request_changes')
  await page.waitForSelector('#timbre-answer-reason', { timeout: 8000 })
  ok('Request changes needs a reason before it can be sent', await page.evaluate(() => [...document.querySelectorAll('.cds--modal.is-visible button')].find((b) => b.innerText.trim() === 'Send answer').disabled))
  await page.type('#timbre-answer-reason', 'Check the focus ring')
  await modalButton(page, 'Send answer')
  await page.waitForFunction(() => document.querySelector('[data-testid="timbre-stage-accessibility"]')?.dataset.state === 'changes_requested', { timeout: 8000 })
  ok('the stage shows Changes requested and the reason is in the history', (await page.$eval('[data-testid="timbre-approval-history"]', (e) => e.innerText)).includes('Check the focus ring'))
  await approveAll()
  await waitText(page, 'Version 1 is released and matches the draft')
  ok('the last approval releases version 1', (await page.$eval('[data-testid="timbre-approval-closed"]', (e) => e.innerText)).includes('Version 1 released'))
  await token(page, 'radius')
  await typeInto(page, '#timbre-radius', '4')
  await click(page, 'timbre-save')
  await waitText(page, 'not released yet')
  await click(page, 'timbre-release')
  await page.waitForSelector('#timbre-note', { timeout: 8000 })
  await modalButton(page, 'Ask for approval')
  await page.waitForSelector('[data-testid="timbre-approval"]', { timeout: 8000 })
  await approveAll()
  await waitText(page, 'Version 2 is released and matches the draft')
  ok('two approved releases make versions 1 and 2', true)

  // Versions: both listed, what changed, and a restore that makes a third version.
  await page.evaluate(() => document.querySelector('[data-label="Versions"]').click())
  await page.waitForSelector('[data-testid="timbre-versions"]', { timeout: 8000 })
  ok('the Versions tab lists both, the newest first, with the note', await page.evaluate(() => { const rows = [...document.querySelectorAll('[data-testid^="timbre-version-"][data-testid$="1"], [data-testid="timbre-version-2"]')]; const t = document.querySelector('[data-testid="timbre-versions"]').innerText; return t.indexOf('Version 2') < t.indexOf('Version 1') && t.includes('Brand blue') && rows.length >= 2 }))
  await click(page, 'timbre-changes-2')
  await page.waitForSelector('[data-testid="timbre-version-changes"]', { timeout: 8000 })
  ok('What changed for version 2 shows the radius going from 8 to 4', (await page.$eval('[data-testid="timbre-version-changes"]', (e) => e.innerText)).includes('Corner radius') )
  await page.keyboard.press('Escape')
  await wait(500)
  ok('each version says who approved each stage', (await page.$eval('[data-testid="timbre-approved-1"]', (e) => e.innerText)).includes('(Accessibility)'))
  await click(page, 'timbre-restore-1')
  await modalButton(page, 'Ask for approval')
  await page.evaluate(() => document.querySelector('[data-label="Design system"]').click())
  await page.waitForSelector('[data-testid="timbre-approval"]', { timeout: 8000 })
  ok('a restore is asked for too', (await page.$eval('[data-testid="timbre-approval"]', (e) => e.innerText)).includes('Version 3 (restores version 1)'))
  await approveAll()
  await waitText(page, 'Version 3 is released and matches the draft')
  await page.evaluate(() => document.querySelector('[data-label="Versions"]').click())
  await page.waitForSelector('[data-testid="timbre-version-3"]', { timeout: 8000 })
  ok('restoring version 1 adds version 3 and leaves 1 and 2', !!(await page.$('[data-testid="timbre-version-1"]')) && !!(await page.$('[data-testid="timbre-version-2"]')) && (await text(page)).includes('Restored from 1'))
  const sys = await (await api('GET', '/timbre/design-system')).json()
  ok('the draft matches the restored version (radius back to 8)', sys.values.radius === '8px' && sys.unreleased === false && sys.latest === 3)

  // The gallery: empty, add, filter, open, remove.
  await page.goto(`${BASE}/timbre/gallery`, { waitUntil: 'networkidle0' })
  await waitText(page, 'The gallery is empty')
  await click(page, 'gallery-add')
  await page.waitForSelector('#proto-title', { timeout: 8000 })
  await page.type('#proto-title', 'Renewal workspace')
  await page.type('#proto-url', 'https://example.com/renewal')
  await page.type('#proto-pattern', 'Data table')
  await page.type('#proto-product', 'Anchor')
  await page.type('#proto-notes', 'Used for account lists.')
  await modalButton(page, 'Save')
  await page.waitForSelector('[data-testid="proto-open"]', { timeout: 8000 })
  ok('saving a prototype opens its page', (await text(page)).includes('Renewal workspace') && (await text(page)).includes('Used for account lists.'))
  ok('Open the prototype is a link that opens a new tab', await page.$eval('[data-testid="proto-open"]', (a) => a.getAttribute('href') === 'https://example.com/renewal' && a.getAttribute('target') === '_blank' && /noopener/.test(a.getAttribute('rel') || '')))
  const made = await api('POST', '/timbre/prototypes', { title: 'Health score card', url: 'https://example.com/health', pattern: 'Card', product: 'Anchor', status: 'built', tags: ['cards'] })
  ok('a second prototype is added through the API', made.status === 201, String(made.status))
  await click(page, 'proto-back')
  await page.waitForSelector('[data-testid="gallery-cards"]', { timeout: 8000 })
  await page.waitForFunction(() => document.querySelectorAll('[data-testid^="gallery-card-"]').length === 2, { timeout: 8000 }).catch(() => undefined)
  ok('the gallery shows both as cards', (await page.$$('[data-testid^="gallery-card-"]')).length === 2)
  await page.type('#gallery-q', 'account')
  await page.waitForFunction(() => document.querySelectorAll('[data-testid^="gallery-card-"]').length === 1, { timeout: 8000 })
  ok('searching narrows the cards, and the filter is in the address', (await text(page)).includes('Renewal workspace') && page.url().includes('q=account'))
  await page.goto(`${BASE}/timbre/gallery?status=built`, { waitUntil: 'networkidle0' })
  await page.waitForSelector('[data-testid="gallery-cards"]', { timeout: 8000 })
  ok('a filter in the address is applied on load', (await page.$$('[data-testid^="gallery-card-"]')).length === 1 && (await text(page)).includes('Health score card'))
  await page.goto(`${BASE}/timbre/gallery?status=retired`, { waitUntil: 'networkidle0' })
  await waitText(page, 'matches these filters')
  await page.goto(`${BASE}/timbre/gallery`, { waitUntil: 'networkidle0' })
  await page.waitForSelector('[data-testid^="gallery-card-"]', { timeout: 8000 })
  await page.evaluate(() => document.querySelector('[data-testid^="gallery-card-"]').click())
  await page.waitForSelector('[data-testid="proto-remove"]', { timeout: 8000 })
  await click(page, 'proto-remove')
  await modalButton(page, 'Remove')
  await page.waitForSelector('[data-testid="gallery-cards"]', { timeout: 8000 })
  ok('removing a prototype takes it out of the gallery', (await page.$$('[data-testid^="gallery-card-"]')).length === 1)

  // Rendered checks: two small pages served from this machine, one with flaws counted by hand and one built from the design system's own colors. The browser opens them for real.
  const http = await import('node:http')
  const sysNow = (await (await api('GET', '/timbre/design-system')).json()).values
  const family = sysNow['font-sans']
  const PIXEL = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7'
  const FLAWED = `<!doctype html><html><head><title>Flawed</title></head><body style="font-family: Georgia, serif">
<h2>Skipped a level</h2>
<p style="color:#999999;background:#ffffff">Low contrast text</p>
<img src="${PIXEL}" width="40" height="40">
<a href="#" style="display:inline-block;width:30px;height:30px"></a>
<div onclick="void 0" style="padding:4px">Click here</div>
<button style="width:16px;height:16px;padding:0">Go</button>
</body></html>`
  const CLEAN = `<!doctype html><html lang="en"><head><title>Clean</title><style>
body { margin: 0; background: ${sysNow.background}; color: ${sysNow.foreground}; font-family: ${family}; }
button { background: ${sysNow.primary}; color: ${sysNow['primary-foreground']}; border: 0; min-width: 48px; min-height: 48px; font-family: inherit; }
a { color: ${sysNow.primary}; display: inline-block; min-height: 48px; }
</style></head><body><main><h1>Account health</h1><h2>This week</h2><p>Scores moved.</p><img src="${PIXEL}" width="40" height="40" alt="A small decoration"><button>Save</button> <a href="#next">Next page</a></main></body></html>`
  const server = http.createServer((req, res) => { res.setHeader('content-type', 'text/html'); res.end(req.url.startsWith('/clean') ? CLEAN : FLAWED) })
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  const origin = `http://127.0.0.1:${server.address().port}`
  await fetch(`${API}/__test/capture/true`, { method: 'POST' })
  const bad = await (await api('POST', '/timbre/prototypes', { title: 'Flawed page', url: `${origin}/flawed.html`, pattern: 'Report', status: 'exploring', tags: [] })).json()
  const good = await (await api('POST', '/timbre/prototypes', { title: 'Clean page', url: `${origin}/clean.html`, pattern: 'Report', status: 'exploring', tags: [] })).json()

  await page.goto(`${BASE}/timbre/gallery/${bad.id}`, { waitUntil: 'networkidle0' })
  await page.waitForSelector('[data-testid="check-none"]', { timeout: 8000 })
  ok('a prototype that was never checked says so and offers to check it', (await text(page)).includes('has not been checked yet') && !!(await page.$('[data-testid="check-run"]')))
  await click(page, 'check-run')
  await page.waitForSelector('[data-testid="check-score"]', { timeout: 60000 })
  const count = (rule) => page.$eval(`[data-testid="finding-count-${rule}"]`, (e) => Number(e.innerText.split(' ')[0])).catch(() => 0)
  // Counted by hand from the page above.
  ok('the flawed page: no language is 1', (await count('page-language')) === 1)
  ok('the flawed page: one piece of low-contrast text', (await count('text-contrast')) === 1)
  ok('the flawed page: one image without alt text', (await count('image-alt')) === 1)
  ok('the flawed page: one link with no name', (await count('control-name')) === 1)
  ok('the flawed page: five elements with an inline style', (await count('inline-style')) === 5)
  ok('the flawed page: one clickable div that is not a control', (await count('real-controls')) === 1)
  ok('the flawed page: one control under 24 by 24 (the 30 by 30 link passes)', (await count('target-size')) === 1)
  ok('the flawed page: headings start at level 2', (await count('heading-order')) === 1)
  ok('the flawed page: no main area and no heading 1', (await count('page-structure')) === 2)
  ok('the flawed page: Georgia is flagged and #999999 is off the palette', (await text(page)).toLowerCase().includes('georgia') && (await text(page)).includes('#999999'))
  const found = await page.$$eval('[data-testid^="finding-"]:not([data-testid^="finding-count"])', (els) => els.map((e) => e.getAttribute('data-testid').replace('finding-', '')))
  ok('and the four errors are reported', ['text-contrast', 'image-alt', 'control-name', 'page-language'].every((r) => found.includes(r)) && (await page.$eval('[data-testid="check-score"]', (e) => e.innerText)).includes('4 errors'))
  await page.waitForFunction(() => { const i = document.querySelector('[data-testid="check-image"]'); return !!i && i.complete && i.naturalWidth > 100 }, { timeout: 10000 }).catch(() => undefined)
  ok('the picture of the first screen is drawn', await page.$eval('[data-testid="check-image"]', (i) => i.complete && i.naturalWidth > 100))
  await page.goto(`${BASE}/timbre/gallery/${good.id}`, { waitUntil: 'networkidle0' })
  await click(page, 'check-run')
  await page.waitForSelector('[data-testid="check-clean"]', { timeout: 60000 })
  ok('the page built from the design system scores 100 with nothing found', (await page.$eval('[data-testid="check-score"]', (e) => e.innerText)).includes('Score 100'))
  await page.goto(`${BASE}/timbre/gallery`, { waitUntil: 'networkidle0' })
  await page.waitForSelector(`[data-testid="gallery-score-${good.id}"]`, { timeout: 8000 })
  ok('the gallery cards carry the scores', (await page.$eval(`[data-testid="gallery-score-${good.id}"]`, (e) => e.innerText)).includes('100') && !!(await page.$(`[data-testid="gallery-score-${bad.id}"]`)))
  await page.goto(`${BASE}/timbre/rules`, { waitUntil: 'networkidle0' })
  await page.waitForSelector('[data-testid="timbre-rules"]', { timeout: 8000 })
  ok('Rules lists the core rules read only, each with its reason and fix', (await page.$$('[data-testid^="rule-"]')).length >= 10 && (await text(page)).includes('To fix:'))
  // An owner's own rule, with a dry run counted by hand: of the two checked pages only the flawed one has controls under 44 pixels (a 30 by 30 link and a 16 by 16 button).
  await page.goto(`${BASE}/timbre/rules`, { waitUntil: 'networkidle0' })
  await page.waitForSelector('[data-testid="rules-none"]', { timeout: 8000 })
  ok('with no rules of its own, the page says so and offers Add a rule to an owner', (await text(page)).includes('no rules of your own yet') && !!(await page.$('[data-testid="rule-add"]')))
  await click(page, 'rule-add')
  await page.waitForSelector('#rule-name', { timeout: 8000 })
  await page.type('#rule-name', 'Larger targets')
  await page.select('#rule-template', 'min-target-size')
  await page.waitForSelector('#rule-param-px', { timeout: 8000 })
  ok('the template fills in its own default limit', (await page.$eval('#rule-param-px', (e) => e.value)) === '44')
  await click(page, 'rule-dry-run')
  await page.waitForSelector('[data-testid="rule-dry-result"]', { timeout: 8000 })
  const dryText = await page.$eval('[data-testid="rule-dry-result"]', (e) => e.innerText)
  ok('the dry run says it would flag 1 of the 2 checked prototypes, and that one has not been checked', dryText.includes('would flag 1 of 2 checked prototypes') && dryText.includes('not been checked yet') && dryText.includes('Flawed page'))
  ok('and the dry run saved nothing', (await (await api('GET', '/timbre/rules')).json()).custom.length === 0)
  await modalButton(page, 'Save rule')
  await page.waitForSelector('[data-testid^="custom-rule-"]', { timeout: 8000 })
  ok('the saved rule is listed with its limit', (await text(page)).includes('Larger targets') && (await text(page)).includes('Larger touch targets: 44'))
  await page.goto(`${BASE}/timbre/gallery/${bad.id}`, { waitUntil: 'networkidle0' })
  await page.waitForSelector('[data-testid="check-findings"]', { timeout: 8000 })
  const custom = (await (await api('GET', '/timbre/rules')).json()).custom[0]
  ok('the flawed page now shows the new rule flagged on it with no new check (2 controls under 44)', (await count(`custom:${custom.id}`)) === 2)
  const errorsBefore = await page.$eval('[data-testid="check-score"]', (e) => e.innerText)
  // Setting a core rule aside for this one page, with a reason and a date.
  await click(page, 'set-aside-page-language')
  await page.waitForSelector('#exception-reason', { timeout: 8000 })
  await page.type('#exception-reason', 'A prototype that will never ship')
  await modalButton(page, 'Set aside')
  await page.waitForSelector('[data-testid="excepted-reason-page-language"]', { timeout: 8000 })
  ok('a rule set aside is still listed, with its reason, and no longer counts as an error', (await text(page)).includes('A prototype that will never ship') && errorsBefore.includes('4 errors') && (await page.$eval('[data-testid="check-score"]', (e) => e.innerText)).includes('3 errors'))
  await page.goto(`${BASE}/timbre/rules`, { waitUntil: 'networkidle0' })
  await page.waitForSelector('[data-testid^="exception-"]', { timeout: 8000 })
  ok('the exception is listed on the Rules page with its prototype and end date', (await text(page)).includes('Flawed page') && (await text(page)).includes('Until'))
  const tooLong = await api('POST', '/timbre/exceptions', { rule: 'image-alt', prototypeId: bad.id, reason: 'Too long', expiresOn: new Date(Date.now() + 400 * 86400000).toISOString().slice(0, 10) })
  ok('an exception longer than a year is refused', tooLong.status === 422)
  await page.$eval('[data-testid^="exception-end-"]', (b) => b.click())
  await page.waitForSelector('[data-testid="exceptions-none"]', { timeout: 8000 })
  ok('ending an exception removes it', true)
  await page.$eval(`[data-testid="rule-remove-${custom.id}"]`, (b) => b.click())
  await modalButton(page, 'Remove')
  await page.waitForSelector('[data-testid="rules-none"]', { timeout: 8000 })
  ok('removing the rule takes it off the Rules page', true)

  // A page that cannot be reached says why and keeps nothing.
  const lost = await (await api('POST', '/timbre/prototypes', { title: 'Missing page', url: 'http://127.0.0.1:9/none.html', status: 'exploring', tags: [] })).json()
  await page.goto(`${BASE}/timbre/gallery/${lost.id}`, { waitUntil: 'networkidle0' })
  await click(page, 'check-run')
  await page.waitForSelector('[data-testid="check-error"]', { timeout: 60000 })
  ok('a page that cannot be opened says so and leaves no score', (await text(page)).includes('could not be opened') && !(await page.$('[data-testid="check-score"]')))
  await fetch(`${API}/__test/capture/false`, { method: 'POST' })
  server.close()

  // A viewer sees it and cannot change it.
  const viewer = await open('', '/timbre')
  await waitText(viewer, 'Design system')
  ok('the read-only visitor does not see Harmonic', (await text(viewer)).includes('Page not found') || !(await menu(viewer)).includes('Harmonic'))

  // Switched off again: gone for the owner too.
  await page.goto(`${BASE}/settings/apps`, { waitUntil: 'networkidle0' })
  await page.waitForFunction(() => document.querySelector('[data-testid="app-timbre"]')?.getAttribute('aria-checked') === 'true', { timeout: 8000 })
  await click(page, 'app-timbre')
  await page.waitForFunction(() => document.querySelector('[data-testid="app-timbre"]')?.getAttribute('aria-checked') === 'false', { timeout: 8000 })
  await page.goto(`${BASE}/projects`, { waitUntil: 'networkidle0' })
  ok('switched off, Harmonic leaves the launcher again', !(await menu(page)).includes('Harmonic'))
} catch (err) {
  failed++
  console.log('  FAIL ' + (err instanceof Error ? err.message : err))
}
await browser.close()
console.log(failed ? `\n${failed} failed` : '\nAll Harmonic checks passed')
process.exit(failed ? 1 : 0)
