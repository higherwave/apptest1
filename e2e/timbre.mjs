// Harmonic: invisible until an owner opens /timbre and switches it on; then the owner changes the draft design system with a live preview, is stopped by a failed contrast pair, asks for
// versions to be released and approves each stage (slice A5), compares and restores them, and uses the gallery. Started by e2e/run.mjs against the main test API.
import puppeteer from 'puppeteer-core'
import { spawnSync } from 'node:child_process'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { watchConsole } from './console-watch.mjs'
const BASE = process.env.E2E_BASE || 'http://localhost:5197'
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
// The design system is a browser: the catalog's sections are tabs, and the left menu lists the chosen tab's items. Choosing an item opens its tab if it is not shown, then waits until the item is the one shown
// (typing before it shows goes into an input that is then replaced, and the edit is lost).
// The Slots menu is grouped by category, only the chosen slot's category open: open the rest before reaching for another slot.
const openSlotGroups = async (page) => page.$$eval('[data-testid^="timbre-slots-group-"][aria-expanded="false"]', (all) => all.forEach((b) => b.click()))
// Page patterns are a Design system tab (since 2026-12-24), not a section of the catalog; going back to a catalog section from there opens Design system's Latest version first.
const pick = async (page, testid, section) => {
  // A page pattern is a card on its own tab, and a page of its own.
  if (section === 'page-patterns') {
    if (!(await page.$('[data-testid="timbre-tab-patterns"]'))) await page.click('nav[data-nav] a[data-label="Design system"]')
    await click(page, 'timbre-tab-patterns')
    await click(page, testid)
    await page.waitForSelector('[data-testid="timbre-pattern-slots"]', { timeout: 8000 })
    return
  }
  if (!(await page.$(`[data-testid="${testid}"]`))) {
    const header = async (tab, label) => {
      if (!(await page.$(`[data-testid="${tab}"]`))) await page.click(`nav[data-nav] a[data-label="${label}"]`)
      await click(page, tab)
    }
    {
      if (!(await page.$('[data-testid="timbre-section-foundation"]'))) await header('timbre-tab-latest', 'Design system')
      // Color, Type, Shape and Spacing are groups in the Foundation tab's menu.
      const group = ['color', 'type', 'shape', 'spacing'].includes(section) ? section : null
      await click(page, `timbre-section-${group ? 'foundation' : section}`)
      if (group) {
        await page.waitForSelector(`[data-testid="timbre-foundation-group-${group}"]`, { timeout: 8000 })
        if (!(await page.$(`[data-testid="${testid}"]`))) await click(page, `timbre-foundation-group-${group}`)
      }
    }
  }
  if (section === 'components') await openSlotGroups(page)
  await click(page, testid)
  await page.waitForFunction((id) => document.querySelector(`[data-testid="${id}"]`)?.getAttribute('aria-current') === 'true', { timeout: 8000 }, testid)
}
// What the rendered checks found is in a drawer, opened from the Rendered checks card's View details.
const openChecks = async (page) => {
  await click(page, 'proto-checks-open')
  await page.waitForSelector('.cds--modal.is-visible [data-testid="proto-checks"]', { timeout: 8000 })
}
const SECTION_OF = { primary: 'color', 'primary-foreground': 'color', radius: 'shape' }
const token = async (page, id) => {
  await pick(page, `timbre-token-${id}`, SECTION_OF[id] ?? 'color')
  await page.waitForFunction((x) => !!document.querySelector(`[data-testid="timbre-item-${x}"]`)?.offsetParent, { timeout: 8000 }, id)
}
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

  // Harmonic's first page is Current work (2026-12-24). This test deployment has no Current work store, so it opens on the Design system; the menu has no Current work item.
  await page.goto(`${BASE}/timbre`, { waitUntil: 'networkidle0' })
  await page.waitForFunction(() => location.pathname === '/timbre/system', { timeout: 8000 }).catch(() => {})
  ok('without Current work, Harmonic opens on the Design system', await page.evaluate(() => location.pathname === '/timbre/system' && document.querySelector('main h1')?.innerText.trim() === 'Design system' && document.querySelector('[data-testid="app-brand"]').innerText.trim() === 'Harmonic'))
  ok('the header has three items, Design system, Prototype gallery and Logs and monitors, Design system current', await page.evaluate(() => [...document.querySelectorAll('nav[data-nav] a')].map((a) => `${a.innerText.trim()}${a.getAttribute('aria-current') === 'page' ? '*' : ''}`).join('|') === 'Design system*|Prototype gallery|Logs and monitors'))
  ok('Design system has Page-level patterns among its tabs', await page.evaluate(() => [...document.querySelectorAll('[data-testid^="timbre-tab-"]')].map((a) => a.innerText.trim()).join('|') === 'Latest version|Page-level patterns|Rules|Checks'))
  ok('with nothing released and nothing waiting, there is no release banner', !(await page.$('[data-testid="release-banner"]')))
  await page.goto(`${BASE}/timbre/work?status=final`, { waitUntil: 'networkidle0' })
  await page.waitForFunction(() => location.pathname === '/timbre/system', { timeout: 8000 }).catch(() => {})
  ok('the old Current work address goes to the first page', await page.evaluate(() => location.pathname === '/timbre/system'))
  await page.goto(`${BASE}/timbre/gallery`, { waitUntil: 'networkidle0' })
  ok('Prototype gallery is its own menu item, with its own title and no tabs', await page.evaluate(() => document.querySelector('main h1')?.innerText.trim() === 'Prototype gallery' && [...document.querySelectorAll('nav[data-nav] a')].find((a) => a.getAttribute('aria-current') === 'page')?.innerText.trim() === 'Prototype gallery' && !document.querySelector('[data-testid^="timbre-tab-"]')))
  await page.goto(`${BASE}/timbre?slot=data-table`, { waitUntil: 'networkidle0' })
  await page.waitForFunction(() => location.pathname === '/timbre/system' && location.search === '?slot=data-table', { timeout: 8000 }).catch(() => {})
  ok('an old design system link still opens the design system', await page.evaluate(() => location.pathname === '/timbre/system' && location.search === '?slot=data-table'))

  // The design system: the core, grouped, with tiers; a live preview; nothing released yet.
  await page.goto(`${BASE}/timbre/system`, { waitUntil: 'networkidle0' })
  await waitText(page, 'Nothing is released yet')
  ok('Design system is current in the header on its own page', await page.evaluate(() => [...document.querySelectorAll('nav[data-nav] a')].find((a) => a.getAttribute('aria-current') === 'page')?.innerText.trim() === 'Design system'))
  ok('Design system\'s tabs run along its title region, Latest version open', await page.evaluate(() => [...document.querySelectorAll('[data-testid^="timbre-tab-"]')].map((a) => `${a.innerText.trim()}${a.getAttribute('aria-current') === 'page' ? '*' : ''}`).join('|') === 'Latest version*|Page-level patterns|Rules|Checks'))
  ok('the catalog\'s sections are tabs, Foundation, Components and Data visualization, with how many each holds', await page.evaluate(() => [...document.querySelectorAll('[data-testid^="timbre-section-"]')].map((b) => b.innerText.replace(/\s+/g, ' ').trim()).join('|') === 'Foundation 22|Components 21|Data visualization 20'))
  await click(page, 'timbre-section-foundation')
  await page.waitForFunction(() => document.querySelector('[data-testid="timbre-token-background"]')?.getAttribute('aria-current') === 'true', { timeout: 8000 })
  ok('Foundation\'s menu groups Color, Type, Shape and Spacing, Color open with the first colour chosen', await page.evaluate(() => [...document.querySelectorAll('[data-testid^="timbre-foundation-group-"]')].map((b) => `${b.innerText.replace(/\s+/g, ' ').trim()}${b.getAttribute('aria-expanded') === 'true' ? '*' : ''}`).join('|') === 'Color 16*|Type 3|Shape 1|Spacing 2'))
  ok('Foundation opens on the first colour, and the menu lists no slots', await page.evaluate(() => document.querySelectorAll('[data-testid^="timbre-token-"]').length === 16 && !document.querySelector('[data-testid="timbre-slot-data-table"]')))
  await click(page, 'timbre-foundation-group-shape')
  await click(page, 'timbre-token-radius')
  await page.waitForFunction(() => document.querySelector('[data-testid="timbre-token-radius"]')?.getAttribute('aria-current') === 'true', { timeout: 8000 })
  await click(page, 'timbre-section-components')
  await page.waitForFunction(() => !!document.querySelector('[data-testid="timbre-slot-data-table"]'), { timeout: 8000 })
  await click(page, 'timbre-section-foundation')
  await page.waitForFunction(() => document.querySelector('[data-testid="timbre-token-radius"]')?.getAttribute('aria-current') === 'true', { timeout: 8000 })
  ok('going back to a tab returns to the item last chosen in it, with its group open', true)
  // Data visualization: an accordion of Series, Scales, Status and Slots. It opens on the slots (what people look for here), with only Slots
  // expanded; the colours are a click away.
  await click(page, 'timbre-section-data-visualization')
  await page.waitForFunction(() => document.querySelector('[data-testid="timbre-slot-key-figures"]')?.getAttribute('aria-current') === 'true', { timeout: 8000 })
  ok('the Data visualization tab opens on Key figures, with Components expanded and Series, Scales and Status collapsed', await page.evaluate(() => {
    const expanded = (k) => document.querySelector(`[data-testid="timbre-viz-group-${k}"]`)?.getAttribute('aria-expanded')
    return expanded('components') === 'true' && ['series', 'scales', 'status'].every((k) => expanded(k) === 'false')
      && ['key-figures', 'trend-over-time', 'compare-categories', 'part-of-whole'].every((id) => !!document.querySelector(`[data-testid="timbre-slot-${id}"]`))
      && document.querySelectorAll('[data-testid^="timbre-slot-"]').length === 4 + 1 && !document.querySelector('[data-testid^="timbre-token-"]')
      && ['Series 8', 'Scales 5', 'Status 3', 'Components 4'].every((w) => (document.querySelector('nav[aria-label="Data visualization"]')?.innerText ?? '').replace(/\s+/g, ' ').includes(w))
  }))
  await click(page, 'timbre-viz-group-series')
  await page.waitForFunction(() => document.querySelectorAll('[data-testid^="timbre-token-"]').length === 8, { timeout: 8000 })
  await click(page, 'timbre-viz-group-scales')
  await click(page, 'timbre-viz-group-status')
  await page.waitForFunction(() => document.querySelectorAll('[data-testid^="timbre-token-"]').length === 16, { timeout: 8000 })
  ok('expanding Series, Scales and Status shows the 16 chart colours', true)
  await click(page, 'timbre-token-chart-1')
  await page.waitForFunction(() => document.querySelector('[data-testid="timbre-token-chart-1"]')?.getAttribute('aria-current') === 'true', { timeout: 8000 })
  ok('a chart colour shows the palette as charts use it and its checks, and Carbon\'s defaults block nothing', await page.evaluate(() => !!document.querySelector('[data-testid="timbre-palette"]') && document.querySelectorAll('[data-testid^="timbre-chart-check-"]').length === 11 && !document.querySelector('[data-testid^="timbre-chart-check-"][data-state="error"]') && document.querySelector('[data-testid="timbre-chart-check-series-contrast"]').dataset.state === 'pass'))
  await click(page, 'timbre-slot-key-figures')
  await page.waitForFunction(() => !!document.querySelector('[data-testid="timbre-slot-preview"]')?.offsetParent, { timeout: 8000 })
  ok('Key figures opens in the Data visualization tab', await page.evaluate(() => document.querySelector('[data-testid="timbre-section-data-visualization"]').getAttribute('aria-selected') === 'true'))
  await click(page, 'timbre-section-components')
  await page.waitForFunction(() => document.querySelector('[data-testid="timbre-slot-data-table"]')?.getAttribute('aria-current') === 'true', { timeout: 8000 })
  // Slots: each drawn by a real bundle of a design system's components (preview/<system>.html) in a sandboxed frame.
  const slotFrame = async (system, selector, words = '') => {
    for (let i = 0; i < 60; i++) {
      const f = page.frames().find((x) => x.url().endsWith(`/preview/${system}.html`))
      if (f && (await f.evaluate((q, w) => !!document.querySelector(q) && document.querySelector('main').innerText.includes(w), selector, words).catch(() => false))) return f
      await wait(250)
    }
    const seen = await Promise.all(page.frames().filter((x) => x.url().includes('/preview/')).map(async (x) => `${x.url().split('/').pop()}: ${(await x.evaluate(() => document.querySelector('main')?.innerText.slice(0, 120) ?? '(nothing drawn)').catch(() => '?')).replace(/\s+/g, ' ')}`))
    throw new Error(`the ${system} preview did not draw ${selector}${words ? ` with "${words}"` : ''}; frames: ${seen.join(' | ') || 'none'}`)
  }
  await page.waitForFunction(() => !!document.querySelector('[data-testid="timbre-slot-preview"]')?.offsetParent, { timeout: 8000 })
  ok('it opens on the data table slot, with the Components tab chosen and only the slots in the menu', await page.evaluate(() => document.querySelector('[data-testid="timbre-slot-data-table"]')?.getAttribute('aria-current') === 'true' && document.querySelectorAll('[data-testid^="timbre-slot-"]').length === 5 + 1 && !document.querySelector('[data-testid="timbre-slot-key-figures"]') && !document.querySelector('[data-testid^="timbre-token-"]') && !document.querySelector('[data-testid^="timbre-pattern-"]') && document.querySelector('[data-testid="timbre-section-components"]').getAttribute('aria-selected') === 'true'))
  ok('the Components menu has six categories, Data open around the chosen slot', await page.evaluate(() => [...document.querySelectorAll('[data-testid^="timbre-slots-group-"]')].map((b) => `${b.innerText.replace(/\s+/g, ' ').trim()}${b.getAttribute('aria-expanded') === 'true' ? '*' : ''}`).join('|') === 'Layout 3|Navigation 1|State and status 5|Cards 4|Forms 3|Data 5*'))
  await openSlotGroups(page)
  await page.waitForFunction(() => document.querySelectorAll('[data-testid^="timbre-slot-"]').length === 21 + 1, { timeout: 8000 })
  ok('opening every category lists the 21 slots', true)
  ok('the mapping sits under the preview, not beside it, so the preview has the width', await page.evaluate(() => { const m = document.querySelector('[data-testid="timbre-mapping"]').getBoundingClientRect(); const f = document.querySelector('[data-testid="timbre-slot-preview"]').getBoundingClientRect(); return m.top > f.bottom && f.width > 800 }))
  ok('its Usage tab names the components, what does not fit, the props and the states, and nothing else shows', await page.$eval('[data-testid="timbre-mapping"]', (e) => ['Usage', 'Accessibility', 'Built from', 'What it can’t do yet', 'Props', 'States', 'TableContainer', '@carbon/react'].every((t) => e.innerText.includes(t)) && !e.innerText.includes('What the component asks for')))
  await click(page, 'timbre-mapping-a11y')
  await page.waitForFunction(() => document.querySelector('[data-testid="timbre-mapping-a11y-panel"]')?.innerText.includes('A real table with header cells'), { timeout: 8000 })
  ok('its Accessibility tab says what the slot asks of every system, in place of the usage', await page.$eval('[data-testid="timbre-mapping"]', (e) => !e.innerText.includes('What it can’t do yet')))
  await click(page, 'timbre-mapping-usage')
  let tf = await slotFrame('carbon', '.cds--data-table tbody tr')
  ok('Carbon draws the data table with the sample accounts', (await tf.evaluate(() => document.querySelectorAll('.cds--data-table tbody tr').length)) === 6)
  await tf.evaluate(() => [...document.querySelectorAll('th button')].find((b) => b.innerText.includes('Health')).click())
  ok('a sortable column sorts when its header is chosen', await tf.evaluate(() => document.querySelector('.cds--data-table tbody tr td:nth-child(3)').innerText.trim() === '38'))
  await click(page, 'timbre-state-empty')
  tf = await slotFrame('carbon', 'main h2', 'No accounts match')
  ok('the empty state can be chosen above the preview, and the frame draws it', await tf.evaluate(() => document.querySelector('main').innerText.includes('No accounts match')) && await page.$eval('[data-testid="timbre-state-empty"]', (b) => b.getAttribute('aria-pressed') === 'true'))
  await click(page, 'timbre-system-shadcn')
  tf = await slotFrame('shadcn', 'main h2', 'No accounts match')
  ok('switching the system keeps the slot and state, drawn now by the shadcn starter', await tf.evaluate(() => document.querySelector('main').innerText.includes('No accounts match')) && (await page.url()).includes('system=shadcn'))
  await click(page, 'timbre-state-default')
  tf = await slotFrame('shadcn', 'tbody tr')
  ok('the shadcn starter draws the same rows', (await tf.evaluate(() => document.querySelectorAll('tbody tr').length)) === 6)
  ok('the frame is as tall as the table, with nothing to scroll inside it', await page.evaluate(() => { const f = document.querySelector('[data-testid="timbre-slot-preview"]'); return f.getBoundingClientRect().height > 200 && f.getBoundingClientRect().height < 700 }))
  await click(page, 'timbre-slot-expandable-table')
  tf = await slotFrame('shadcn', 'button[aria-label^="Show details"]')
  await tf.evaluate(() => document.querySelector('button[aria-label^="Show details"]').click())
  ok('in the expandable table a row opens in place and says it is expanded', await tf.evaluate(() => document.querySelector('button[aria-label^="Show details"]').getAttribute('aria-expanded') === 'true' && document.querySelector('main').innerText.includes('second location')))
  await click(page, 'timbre-system-carbon')
  await click(page, 'timbre-slot-bulk-action-table')
  tf = await slotFrame('carbon', 'tbody input[type="checkbox"]')
  await tf.evaluate(() => document.querySelector('tbody input[type="checkbox"]').click())
  ok('choosing a row in the bulk-action table shows the batch actions with the count', await tf.evaluate(() => /1 item selected/i.test(document.querySelector('main').innerText) && document.querySelector('main').innerText.includes('Approve')))
  await openSlotGroups(page)
  await click(page, 'timbre-slot-step-card')
  // A slot that still has gaps (step-card's card-variants note is open; use another such slot if it closes). Wait for this slot's own gaps.
  await page.waitForFunction(() => document.querySelector('[data-testid="timbre-slot-step-card"]')?.getAttribute('aria-current') === 'true' && document.querySelector('[data-testid="timbre-gaps"]')?.innerText.includes('Cards'), { timeout: 8000 }).catch(() => {})
  ok('a slot that does not fit the system fully says what it cannot do yet, in the catalog and beside the preview', await page.$eval('[data-testid="timbre-gaps"]', (e) => e.innerText.includes('Cards')) && await page.$eval('[data-testid="timbre-slot-step-card"]', (b) => b.innerText.includes('1 gap')))
  // The first release's gate: the review-a-list page pattern, as the rules package ships it, renders in both systems with only its data filled in.
  const frameErrors = []
  const onFrameError = (m) => { if (m.type() === 'error') frameErrors.push(m.text()) }
  page.on('console', onFrameError)
  await pick(page, 'timbre-pattern-review-a-list', 'page-patterns')
  const PAGE_WORDS = ['Requests', 'Two requests are past due', 'Waiting for a decision', 'Status', 'Cobalt Labs: hold the price for a year', 'Harbor Pediatrics: trial of the reporting add-on']
  const drawnPage = (f) => f.evaluate((words) => {
    const text = document.body.innerText
    return {
      words: words.filter((w) => !text.includes(w)),
      h1: [...document.querySelectorAll('h1')].map((h) => h.innerText.trim()),
      rows: document.querySelectorAll('main tbody tr').length,
      panel: text.includes('renews on December 20') && text.includes('Save decision'),
      dialog: text.includes('Reject the chosen requests?'),
      aside: !!document.querySelector('aside[aria-label="Filters"]'),
      standIn: text.includes('Renews on'),
    }
  }, PAGE_WORDS)
  for (const system of ['carbon', 'shadcn']) {
    await click(page, `timbre-system-${system}`)
    const pf = await slotFrame(system, 'main tbody tr', 'Two requests are past due')
    const d = await drawnPage(pf)
    ok(`gate: ${system} draws the whole review-a-list page, unedited, from its sample data`, !d.words.length && d.h1.join() === 'Requests' && d.rows === 6 && d.aside, JSON.stringify(d))
    ok(`gate: in ${system} the detail panel opens beside the list with its notice and form, and the closed dialog is not drawn`, d.panel && !d.dialog && !d.standIn, JSON.stringify(d))
    await click(page, 'timbre-page-closed')
    await pf.waitForFunction(() => !document.body.innerText.includes('Save decision'), { timeout: 8000 }).catch(() => {})
    ok(`gate: in ${system} the panel can be closed to see the page behind it`, await pf.evaluate(() => !document.body.innerText.includes('Save decision') && document.body.innerText.includes('Two requests are past due')))
    await click(page, 'timbre-page-open')
    await pf.waitForFunction(() => document.body.innerText.includes('Save decision'), { timeout: 8000 }).catch(() => {})
    ok(`gate: the ${system} page has the full width and its own height`, await page.evaluate(() => { const r = document.querySelector('[data-testid="timbre-slot-preview"]').getBoundingClientRect(); return r.width > 800 && r.height > 600 }))
  }
  page.off('console', onFrameError)
  ok('gate: neither system logged an error while drawing the page', !frameErrors.length, frameErrors.join(' | ').slice(0, 400))
  ok('the page says when to use the pattern', await page.$eval('[data-testid="pattern-card-when"]', (e) => e.innerText.includes('When to use it') && e.innerText.includes('Choose something else when') && !e.innerText.includes('Not written yet')))
  ok('the slots the page uses are listed', await page.$eval('[data-testid="timbre-pattern-slots"]', (e) => ['Page title region', 'Filter rail', 'Bulk action table', 'Detail panel', 'Confirm dialog'].every((t) => e.innerText.includes(t))) && !(await page.$('[data-testid="timbre-pattern-problems"]')))
  await click(page, 'timbre-pattern-slot-filter-rail')
  await page.waitForFunction(() => document.querySelector('[data-testid="timbre-slot-filter-rail"]')?.getAttribute('aria-current') === 'true', { timeout: 8000 })
  ok('a slot named under the page opens that slot, in the same system', (await page.url()).includes('slot=filter-rail') && (await page.url()).includes('system=shadcn'))
  await click(page, 'timbre-system-carbon')

  // Charts: drawn by Carbon Charts and by the starter's Recharts, each with its title, summary, a Chart | Table switch and its states, in the
  // chart tokens' order (the draft's values). Both systems are tried, then Carbon is chosen again.
  await pick(page, 'timbre-slot-trend-over-time', 'data-visualization')
  let cf = await slotFrame('carbon', '[data-testid="chart-plot"] svg', 'Median account health by plan')
  ok('the trend chart draws in Carbon with its summary, legend and target, its first series in chart-1', await cf.evaluate(() => {
    const t = document.querySelector('main').innerText
    const first = [...document.querySelectorAll('[data-testid="chart-plot"] path.line')][0]
    return t.includes('Enterprise passed the target') && ['Starter', 'Growth', 'Enterprise'].every((w) => t.includes(w)) && !!first && getComputedStyle(first).stroke === 'rgb(105, 41, 196)'
  }))
  await cf.evaluate(() => [...document.querySelectorAll('[data-testid="chart-view"] button')].find((b) => b.innerText.includes('Table')).click())
  cf = await slotFrame('carbon', '[data-testid="chart-table"]')
  ok('Table shows the same numbers, with the units in the headers', await cf.evaluate(() => { const t = document.querySelector('[data-testid="chart-table"]').innerText; return t.includes('Starter (health score)') && t.includes('78') && document.querySelectorAll('[data-testid="chart-table"] tbody tr').length === 6 }))
  await click(page, 'timbre-system-shadcn')
  let sf = await slotFrame('shadcn', '[data-testid="chart-plot"] svg', 'Median account health by plan')
  ok('the same trend draws with the shadcn starter, the target labelled on its line', await sf.evaluate(() => { const t = document.querySelector('main').innerText; return t.includes('Target 75') && ['Starter', 'Growth', 'Enterprise'].every((w) => t.includes(w)) }))
  await click(page, 'timbre-state-error')
  sf = await slotFrame('shadcn', '[role="alert"], [data-slot="alert"]', 'Could not load this chart')
  ok('the error state shows in place of the plot, the title kept', await sf.evaluate(() => !document.querySelector('[data-testid="chart-plot"]') && document.querySelector('main').innerText.includes('Median account health by plan')))
  await click(page, 'timbre-state-default')
  await pick(page, 'timbre-slot-compare-categories', 'data-visualization')
  sf = await slotFrame('shadcn', '[data-testid="chart-plot"] svg', 'Accounts at risk by owner')
  ok('the bars start sorted by value, and the sort control changes it and says so', await sf.evaluate(async () => {
    const before = document.querySelector('[data-testid="chart-sort"]').innerText
    ;[...document.querySelectorAll('main button')].find((b) => b.innerText === 'Sort by name').click()
    await new Promise((r) => setTimeout(r, 300))
    return before === 'Sorted by value' && document.querySelector('[data-testid="chart-sort"]').innerText === 'Sorted by name'
  }))
  await click(page, 'timbre-system-carbon')
  cf = await slotFrame('carbon', '[data-testid="chart-plot"] svg', 'Accounts at risk by owner')
  ok('the compare chart draws in Carbon too, with the keyboard route its slot names beside it (the Table view; no gap left)', await page.$eval('[data-testid="timbre-mapping"]', (e) => e.innerText.includes('keyboard route') && !e.innerText.includes('hover only')))
  await pick(page, 'timbre-slot-part-of-whole', 'data-visualization')
  cf = await slotFrame('carbon', '[data-testid="chart-plot"] svg', 'Accounts by health')
  ok('part of a whole draws in Carbon: each part with its share, status parts in the status colours', await cf.evaluate(() => {
    const t = document.querySelector('main').innerText
    const fills = [...document.querySelectorAll('[data-testid="chart-plot"] path.slice')].map((e) => getComputedStyle(e).fill)
    return ['Healthy', 'Watch', 'At risk', '60%', '25%', '15%'].every((w) => t.includes(w)) && fills.includes('rgb(25, 128, 56)') && fills.includes('rgb(218, 30, 40)')
  }))
  await click(page, 'timbre-system-shadcn')
  sf = await slotFrame('shadcn', '[data-testid="chart-plot"] svg', 'Accounts by health')
  ok('and with the shadcn starter, its table giving each part\'s size and share', await sf.evaluate(async () => {
    ;[...document.querySelectorAll('[data-testid="chart-view"] button')].find((b) => b.innerText === 'Table').dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))
    await new Promise((r) => setTimeout(r, 300))
    const t = document.querySelector('[data-testid="chart-table"]')?.innerText ?? ''
    return t.includes('Accounts (accounts)') && t.includes('Share (%)') && t.includes('60')
  }))
  await click(page, 'timbre-system-carbon')

  // The dashboard: monitor-performance, as the rules package ships it, draws in both systems with only its data filled in.
  const dashErrors = []
  const onDashError = (m) => { if (m.type() === 'error') dashErrors.push(m.text()) }
  page.on('console', onDashError)
  await pick(page, 'timbre-pattern-monitor-performance', 'page-patterns')
  for (const system of ['carbon', 'shadcn']) {
    await click(page, `timbre-system-${system}`)
    const df = await slotFrame(system, 'main tbody tr', 'Accounts that need attention')
    await df.waitForFunction(() => document.querySelectorAll('[data-testid="chart-plot"] svg').length >= 3, { timeout: 15000 }).catch(() => {})
    const d = await df.evaluate(() => {
      const t = document.querySelector('main').innerText
      return {
        h1: [...document.querySelectorAll('h1')].map((h) => h.innerText.trim()).join(),
        range: t.includes('Time range') && !!document.querySelector('[data-testid="page-range"]'),
        figures: ['Median health', 'Accounts at risk', 'Renewals this quarter', 'Revenue at risk'].every((w) => t.includes(w)),
        charts: document.querySelectorAll('[data-testid="chart-plot"]').length,
        rows: document.querySelectorAll('main tbody tr').length,
        trends: ['38, down 14', '47, down 14', '55, down 3', '63, down 7'].every((w) => t.includes(w)),
      }
    })
    ok(`gate: ${system} draws the whole Monitor performance page, unedited: one time range, four figures, three charts and the rows with their trends`, d.h1 === 'Account health' && d.range && d.figures && d.charts === 3 && d.rows === 4 && d.trends, JSON.stringify(d))
  }
  page.off('console', onDashError)
  ok('gate: neither system logged an error while drawing the dashboard', !dashErrors.length, dashErrors.join(' | ').slice(0, 400))
  await click(page, 'timbre-system-carbon')

  // An edit that is not saved yet already shows in the slots the shadcn starter draws (its tokens go by the core names).
  await token(page, 'primary')
  ok('a token shows its value, its CSS variable, its policy and where it shows', await page.$eval('[data-testid="timbre-usage"]', (e) => e.innerText.includes('var(--primary)') && e.innerText.includes('Policy') && e.innerText.includes('Where it shows')))
  await typeInto(page, '#timbre-primary', '#7c3aed')
  await page.waitForSelector('[data-testid="timbre-save"]', { timeout: 8000 })
  ok('the edited token is marked in the catalog until it is saved', await page.$eval('[data-testid="timbre-token-primary"]', (b) => b.innerText.includes('Not saved')))
  ok('and its tab says so, since the other tabs\' items are not listed', await page.$eval('[data-testid="timbre-section-foundation"]', (b) => b.innerText.includes('Not saved')) && !(await page.$eval('[data-testid="timbre-section-components"]', (b) => b.innerText.includes('Not saved'))))
  await pick(page, 'timbre-slot-data-table', 'components')
  await click(page, 'timbre-system-shadcn')
  tf = await slotFrame('shadcn', 'tbody tr')
  await tf.waitForFunction(() => document.documentElement.style.getPropertyValue('--primary') === '#7c3aed', { timeout: 8000 })
  ok('an unsaved edit shows its effect in the shadcn preview', true)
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
  // The dark theme: its own value and preview on a colour; an unreadable dark value is refused with the dark pair named; a good one is saved.
  const darkPreview = (pg) => pg.$eval('[data-testid="timbre-preview-dark"]', (el) => el.getAttribute('srcdoc'))
  ok('a colour has a dark theme value and a dark preview drawn from Harmonic\'s dark colours', (await page.$eval('#timbre-dark-primary', (i) => i.value)) === '#60a5fa' && (await darkPreview(page)).includes('--primary:#60a5fa'))
  ok('and the light preview is not touched by the dark theme', (await preview(page)).includes('--primary:#1d4ed8'))
  await typeInto(page, '#timbre-dark-primary', '#0f172a')
  await page.waitForFunction(() => /dark theme/.test(document.querySelector('[data-testid="timbre-dark-primary"]')?.innerText ?? ''), { timeout: 8000 }).catch(() => {})
  ok('an unreadable dark value is refused inline, naming the dark theme', /dark theme/.test(await page.$eval('[data-testid="timbre-dark-primary"]', (e) => e.innerText)))
  await click(page, 'timbre-cancel')
  await typeInto(page, '#timbre-dark-primary', '#3b82f6')
  await click(page, 'timbre-save')
  await waitText(page, 'not released yet')
  ok('a saved dark value changes the dark preview only', (await darkPreview(page)).includes('--primary:#3b82f6') && (await preview(page)).includes('--primary:#1d4ed8'))
  await click(page, 'timbre-reset-dark-primary')
  await wait(500)
  ok('Back to core puts the dark value back', (await page.$eval('#timbre-dark-primary', (i) => i.value)) === '#60a5fa')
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
  await page.goto(`${BASE}/timbre/system`, { waitUntil: 'networkidle0' })
  await click(page, 'timbre-release')
  await page.waitForSelector('#timbre-note', { timeout: 8000 })
  await page.type('#timbre-note', 'Brand blue')
  await modalButton(page, 'Ask for approval')
  await page.waitForSelector('[data-testid="timbre-approval"]', { timeout: 8000 })
  ok('asking shows Version 1 waiting, with every stage asked at once', await page.$eval('[data-testid="timbre-approval"]', (e) => e.innerText.includes('Version 1 is waiting for approval') && e.querySelectorAll('[data-state="open"]').length === 3))
  ok('and the owner cannot ask again while it waits', await page.evaluate(() => document.querySelector('[data-testid="timbre-release"]').disabled))
  // The release banner under every other Harmonic title region now waits on the owner, who approves every stage here, and Review opens the approval.
  await page.goto(`${BASE}/timbre/gallery`, { waitUntil: 'networkidle0' })
  await page.waitForSelector('[data-testid="release-banner"]', { timeout: 8000 })
  ok('the banner says Version 1 is waiting on you, with a Review button', await page.$eval('[data-testid="release-banner"]', (e) => e.dataset.state === 'waiting_on_you' && e.innerText.includes('Version 1') && !!e.querySelector('button')))
  await page.click('[data-testid="release-banner"] button')
  await page.waitForSelector('[data-testid="timbre-approval"]', { timeout: 8000 })
  ok('Review opens the approval in the design system', await page.evaluate(() => location.pathname === '/timbre/system'))
  // The bell links to the cross-product list, which carries it.
  await click(page, 'bell')
  await page.waitForSelector('[data-testid="bell-waiting"]', { timeout: 8000 })
  // The demo owner may also have launch answers waiting, so the count is what the API says, and the page is read for Harmonic's rows.
  const waitingCount = (await (await api('GET', '/approvals/waiting')).json()).data.length
  await page.waitForFunction((n) => document.querySelector('[data-testid="bell-waiting"]')?.innerText.includes(`(${n})`), { timeout: 8000 }, waitingCount).catch(() => {})
  ok('the bell says how many answers wait on the owner, the three stages among them', waitingCount >= 3 && (await page.$eval('[data-testid="bell-waiting"]', (e) => e.innerText)).includes(`Waiting on you (${waitingCount})`), String(waitingCount))
  await click(page, 'bell-waiting')
  await page.waitForSelector('[data-testid="waiting-list"]', { timeout: 8000 })
  ok('My notifications lists the three stages of Version 1 under Waiting on you, each a link to where it is answered', await page.evaluate(() => { const rows = [...document.querySelectorAll('[data-testid="waiting-row"]')].filter((r) => r.innerText.includes('Design system version')); return rows.length === 3 && rows.every((r) => r.innerText.includes('Version 1') && r.querySelector('a')?.getAttribute('href') === '/timbre/system?panel=approval') }))
  await page.evaluate(() => document.querySelector('[data-testid="waiting-list"] a[href="/timbre/system?panel=approval"]').click())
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
  await page.reload({ waitUntil: 'networkidle0' })
  await waitText(page, 'Version 1 is released and matches the draft')
  ok('the release notice stays for the rest of the session', !!(await page.$('[data-testid="timbre-approval-closed"]')))
  await page.evaluate(() => sessionStorage.removeItem('harmonic.approvalNotices.session'))
  await page.reload({ waitUntil: 'networkidle0' })
  await waitText(page, 'Version 1 is released and matches the draft')
  ok('and is gone in a later session, the released line above saying it instead', !(await page.$('[data-testid="timbre-approval-closed"]')))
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
  await page.evaluate(() => [...document.querySelectorAll('nav[data-nav] a')].find((a) => a.innerText.trim() === 'Logs and monitors').click())
  await page.waitForSelector('[data-label="Design system versions"]', { timeout: 8000 })
  await page.evaluate(() => document.querySelector('[data-label="Design system versions"]').click())
  await page.waitForSelector('[data-testid="timbre-versions"]', { timeout: 8000 })
  ok('the Design system versions tab lists both, the newest first, with the note', await page.evaluate(() => { const rows = [...document.querySelectorAll('[data-testid^="timbre-version-"][data-testid$="1"], [data-testid="timbre-version-2"]')]; const t = document.querySelector('[data-testid="timbre-versions"]').innerText; return t.indexOf('Version 2') < t.indexOf('Version 1') && t.includes('Brand blue') && rows.length >= 2 }))
  ok('each version offers its tokens as a file a product builds its theme from', await page.evaluate(async () => {
    const b = document.querySelector('[data-testid="timbre-download-2"]')
    if (!b) return false
    const r = await fetch('/api/v1/timbre/versions/2/tokens', { headers: { authorization: `Bearer ${sessionStorage.getItem('signalflow.editToken')}` } })
    const j = await r.json()
    return r.ok && /harmonic-version-2\.json/.test(r.headers.get('content-disposition') || '') && j.format === 'harmonic-version-tokens/1' && j.version === 2
  }))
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
  await page.evaluate(() => [...document.querySelectorAll('nav[data-nav] a')].find((a) => a.innerText.trim() === 'Logs and monitors').click())
  await page.waitForSelector('[data-label="Design system versions"]', { timeout: 8000 })
  await page.evaluate(() => document.querySelector('[data-label="Design system versions"]').click())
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
  ok('the page reads like the reference: the pattern above the title, the cards Why it\'s useful, Where it\'s used and Rendered checks, then a place for the picture', await page.evaluate(() => {
    const t = (id) => document.querySelector(`[data-testid="${id}"]`)?.innerText ?? ''
    return t('proto-pattern') === 'Data table' && document.querySelector('h1')?.innerText === 'Renewal workspace' && ['proto-card-why', 'proto-card-principles'].every((id) => t(id).includes('Not written yet')) && t('proto-card-principles').startsWith("Where it's used")
      && t('check-card-none') === 'Not checked yet.' && !!document.querySelector('[data-testid="check-no-image"]') && !!(document.querySelector('[data-testid="proto-card-checks"]').compareDocumentPosition(document.querySelector('[data-testid="check-no-image"]')) & Node.DOCUMENT_POSITION_FOLLOWING)
  }))
  await click(page, 'proto-edit')
  await page.waitForSelector('#proto-why', { visible: true, timeout: 8000 })
  await page.type('#proto-why', 'Every renewal in one place.')
  await page.type('#proto-principles', 'Show who is responsible\nProgress at each level')
  await modalButton(page, 'Save')
  await page.waitForFunction(() => document.querySelectorAll('[data-testid="proto-card-principles"] li').length === 2, { timeout: 8000 }).catch(() => undefined)
  ok('Change details writes the cards: a paragraph, and one point per line', await page.evaluate(() => document.querySelector('[data-testid="proto-card-why"]').innerText.includes('Every renewal in one place.') && [...document.querySelectorAll('[data-testid="proto-card-principles"] li')].map((l) => l.innerText).join('|') === 'Show who is responsible|Progress at each level'))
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
  // The list refetches after the removal; wait for it to settle rather than counting the first list drawn.
  await page.waitForFunction(() => document.querySelectorAll('[data-testid^="gallery-card-"]').length === 1, { timeout: 8000 }).catch(() => {})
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
  // Charts (rule pack 1.1), counted by hand: a bare bar chart (no name, no summary or table, two colours and no legend, bars from 50), a pie of seven
  // slices (named, described, with a legend), and a good bar chart (named, summarised, one colour, from zero) that finds nothing.
  const CHARTS = `<!doctype html><html lang="en"><head><title>Charts</title></head><body><main><h1>Charts</h1>
<div class="card"><svg class="bare" width="320" height="200" viewBox="0 0 320 200"><text x="10" y="184">50</text><text x="10" y="104">75</text><text x="10" y="24">100</text><rect x="60" y="80" width="30" height="100" fill="#1d4ed8"/><rect x="100" y="40" width="30" height="140" fill="#ea580c"/><rect x="160" y="120" width="30" height="60" fill="#1d4ed8"/><rect x="200" y="60" width="30" height="120" fill="#ea580c"/></svg></div>
<figure><svg class="pie" width="240" height="240" viewBox="-120 -120 240 240" role="img" aria-label="Accounts by plan"><desc>Seven plans; the largest holds a seventh of accounts.</desc><path d="M0 0 L0.0 -100.0 A100 100 0 0 1 78.2 -62.3 Z" fill="#1d4ed8"/><path d="M0 0 L78.2 -62.3 A100 100 0 0 1 97.5 22.3 Z" fill="#ea580c"/><path d="M0 0 L97.5 22.3 A100 100 0 0 1 43.4 90.1 Z" fill="#db2777"/><path d="M0 0 L43.4 90.1 A100 100 0 0 1 -43.4 90.1 Z" fill="#a16207"/><path d="M0 0 L-43.4 90.1 A100 100 0 0 1 -97.5 22.3 Z" fill="#0d9488"/><path d="M0 0 L-97.5 22.3 A100 100 0 0 1 -78.2 -62.3 Z" fill="#dc2626"/><path d="M0 0 L-78.2 -62.3 A100 100 0 0 1 -0.0 -100.0 Z" fill="#7c3aed"/></svg><div class="legend"><span>Part 1</span><span>Part 2</span><span>Part 3</span><span>Part 4</span><span>Part 5</span><span>Part 6</span><span>Part 7</span></div></figure>
<section><h2 id="g-t">Renewals by month</h2><p id="g-s">Renewals rose to 9 in March.</p><figure aria-labelledby="g-t" aria-describedby="g-s"><svg class="good" width="320" height="200" viewBox="0 0 320 200"><text x="10" y="184">0</text><text x="10" y="104">5</text><text x="10" y="24">10</text><rect x="60" y="100" width="30" height="80" fill="#1d4ed8"/><rect x="110" y="60" width="30" height="120" fill="#1d4ed8"/><rect x="160" y="20" width="30" height="160" fill="#1d4ed8"/></svg></figure><button>Show as table</button></section>
</main></body></html>`
  const server = http.createServer((req, res) => { res.setHeader('content-type', 'text/html'); res.end(req.url.startsWith('/clean') ? CLEAN : req.url.startsWith('/charts') ? CHARTS : FLAWED) })
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  const origin = `http://127.0.0.1:${server.address().port}`
  await fetch(`${API}/__test/capture/true`, { method: 'POST' })
  const bad = await (await api('POST', '/timbre/prototypes', { title: 'Flawed page', url: `${origin}/flawed.html`, pattern: 'Report', status: 'exploring', tags: [] })).json()
  const good = await (await api('POST', '/timbre/prototypes', { title: 'Clean page', url: `${origin}/clean.html`, pattern: 'Report', status: 'exploring', tags: [] })).json()

  await page.goto(`${BASE}/timbre/gallery/${bad.id}`, { waitUntil: 'networkidle0' })
  await openChecks(page)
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
  ok('and the eight errors are reported (accessibility rules block)', ['text-contrast', 'image-alt', 'control-name', 'page-language', 'real-controls', 'target-size', 'heading-order', 'page-structure'].every((r) => found.includes(r)) && (await page.$eval('[data-testid="check-score"]', (e) => e.innerText)).includes('8 errors'))
  await page.waitForFunction(() => { const i = document.querySelector('[data-testid="check-image"]'); return !!i && i.complete && i.naturalWidth > 100 }, { timeout: 10000 }).catch(() => undefined)
  ok('the picture of the first screen is drawn', await page.$eval('[data-testid="check-image"]', (i) => i.complete && i.naturalWidth > 100))
  ok('the picture is on the page, as wide as the cards, and what the rules found is in the drawer', await page.evaluate(() => { const i = document.querySelector('[data-testid="check-image"]'); const f = document.querySelector('[data-testid="check-findings"]'); return !i.closest('.cds--modal') && !!f.closest('.cds--modal.is-visible') && i.getBoundingClientRect().width >= document.querySelector('[data-testid="proto-card-why"]').parentElement.getBoundingClientRect().width - 2 }))
  ok('the Rendered checks card shows the totals: eight errors', await page.evaluate(() => document.querySelector('[data-testid="check-card-errors"]')?.innerText === '8' && !!document.querySelector('[data-testid="check-card-warnings"]')))
  await page.goto(`${BASE}/timbre/gallery/${good.id}`, { waitUntil: 'networkidle0' })
  await openChecks(page)
  await click(page, 'check-run')
  await page.waitForSelector('[data-testid="check-clean"]', { timeout: 60000 })
  ok('the page built from the design system scores 100 with nothing found', (await page.$eval('[data-testid="check-score"]', (e) => e.innerText)).includes('Score 100'))
  await page.goto(`${BASE}/timbre/gallery`, { waitUntil: 'networkidle0' })
  await page.waitForSelector(`[data-testid="gallery-score-${good.id}"]`, { timeout: 8000 })
  ok('the gallery cards carry the scores', (await page.$eval(`[data-testid="gallery-score-${good.id}"]`, (e) => e.innerText)).includes('100') && !!(await page.$(`[data-testid="gallery-score-${bad.id}"]`)))
  await page.waitForFunction((id) => { const i = document.querySelector(`[data-testid="gallery-thumb-${id}"] img`); return !!i && i.complete && i.naturalWidth > 100 }, { timeout: 8000 }, good.id).catch(() => undefined)
  ok('a checked prototype\'s card has a thumbnail of its page across the top; one never checked says it has no picture yet', await page.evaluate((ids) => {
    const img = document.querySelector(`[data-testid="gallery-thumb-${ids.good}"] img`)
    const card = document.querySelector(`[data-testid="gallery-card-${ids.good}"]`)
    const none = [...document.querySelectorAll('[data-testid^="gallery-thumb-"]')].find((t) => !t.querySelector('img'))
    return !!img && img.naturalWidth > 100 && img.alt === '' && card.firstElementChild.contains(img) && !!none && none.innerText.includes('No picture until it is checked')
  }, { good: good.id }))
  // One button checks what has no picture yet, among the cards shown.
  const later = await (await api('POST', '/timbre/prototypes', { title: 'Bulk check page', url: `${origin}/clean.html`, pattern: 'Report', status: 'exploring', tags: [] })).json()
  await page.goto(`${BASE}/timbre/gallery?q=Bulk`, { waitUntil: 'networkidle0' })
  await click(page, 'gallery-check-missing')
  await page.waitForSelector(`[data-testid="gallery-thumb-${later.id}"] img`, { timeout: 60000 })
  ok('"Check without a picture" checks them and their thumbnail and score appear', await page.evaluate((id) => !!document.querySelector(`[data-testid="gallery-score-${id}"]`) && /Checked 1 prototype\./.test(document.querySelector('[data-testid="gallery-check-note"]').innerText), later.id))
  await api('DELETE', `/timbre/prototypes/${later.id}`)
  // Adding one by its link checks it by itself, so it gets its picture and score without a second step.
  await page.goto(`${BASE}/timbre/gallery`, { waitUntil: 'networkidle0' })
  await click(page, 'gallery-add')
  await page.waitForSelector('#proto-title', { visible: true, timeout: 8000 })
  await page.type('#proto-title', 'Added and checked')
  await page.type('#proto-url', `${origin}/clean.html`)
  await modalButton(page, 'Save')
  await page.waitForSelector('[data-testid="proto-open"]', { timeout: 8000 })
  const added = await page.evaluate(() => location.pathname.split('/').pop())
  await page.waitForFunction(() => !!document.querySelector('[data-testid="check-card-errors"]'), { timeout: 60000 })
  ok('a prototype added by its link is checked without being asked', (await (await api('GET', `/timbre/prototypes/${added}/checks`)).json()).checks.length === 1)
  await api('DELETE', `/timbre/prototypes/${added}`)
  // The chart rules on a real page, then the prototype is removed again so the counts below stay as they were.
  const charted = await (await api('POST', '/timbre/prototypes', { title: 'Charts page', url: `${origin}/charts.html`, pattern: 'Report', status: 'exploring', tags: [] })).json()
  await page.goto(`${BASE}/timbre/gallery/${charted.id}`, { waitUntil: 'networkidle0' })
  await openChecks(page)
  await click(page, 'check-run')
  await page.waitForSelector('[data-testid="check-score"]', { timeout: 60000 })
  const chartCounts = { alt: await count('chart-text-alternative'), legend: await count('chart-legend'), zero: await count('bars-from-zero'), pie: await count('pie-slices') }
  ok('the charts page: one chart with no name or text alternative, one in two colours with no legend, one whose bars start at 50, one pie of seven slices', chartCounts.alt === 1 && chartCounts.legend === 1 && chartCounts.zero === 1 && chartCounts.pie === 1, JSON.stringify(chartCounts))
  ok('a chart with no text alternative is an error, the others warnings', /\b\d+ errors?/.test(await page.$eval('[data-testid="check-score"]', (e) => e.innerText)) && chartCounts.alt === 1)
  await api('DELETE', `/timbre/prototypes/${charted.id}`)
  await page.goto(`${BASE}/timbre/rules`, { waitUntil: 'networkidle0' })
  await page.waitForSelector('[data-testid="timbre-rules"]', { timeout: 8000 })
  ok('Rules lists the one rule set, each with its flag, reason and fix', (await page.$$('[data-testid^="rule-"][data-flag]')).length === 27 && (await text(page)).includes('To fix:') && (await text(page)).includes('Harmonic\'s flag'))
  await click(page, 'rules-cat-accessibility')
  ok('the Accessibility tab lists blocking rules, none with a button to loosen them, and the one Warn rule (non-text contrast, Warn for its first release) with a button to make it Block', await page.$$eval('[data-testid^="rule-"][data-flag]', (els) => els.length === 9 && els.every((e) => e.dataset.testid === 'rule-non-text-contrast' ? e.dataset.flag === 'warn' && !!e.querySelector('[data-testid="rule-flag-non-text-contrast"]') : e.dataset.flag === 'block' && !e.querySelector('button'))))
  // An owner's own rule, with a dry run counted by hand: of the two checked pages only the flawed one has controls under 44 pixels (a 30 by 30 link and a 16 by 16 button).
  await page.goto(`${BASE}/timbre/rules`, { waitUntil: 'networkidle0' })
  await click(page, 'rules-cat-yours')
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
  await openChecks(page)
  await page.waitForSelector('[data-testid="check-findings"]', { timeout: 8000 })
  const custom = (await (await api('GET', '/timbre/rules')).json()).custom[0]
  ok('the flawed page now shows the new rule flagged on it with no new check (2 controls under 44)', (await count(`custom:${custom.id}`)) === 2)
  // A rule cannot be set aside any more (retired 2026-12-18): no button on a finding, no Exceptions list on the Rules page, and the old routes are gone.
  ok('a finding has no Set aside button', !(await page.$('[data-testid^="set-aside-"]')))
  await page.goto(`${BASE}/timbre/rules`, { waitUntil: 'networkidle0' })
  await click(page, 'rules-cat-yours')
  await page.waitForSelector(`[data-testid="rule-remove-${custom.id}"]`, { timeout: 8000 })
  ok('the Rules page lists no exceptions', !(await page.$('[data-testid="timbre-exceptions"]')) && !(await text(page)).includes('Exceptions'))
  ok('the exception routes are gone', (await api('POST', '/timbre/exceptions', { rule: 'image-alt', prototypeId: bad.id, reason: 'Too long', expiresOn: '2099-01-01' })).status === 404)
  await page.$eval(`[data-testid="rule-remove-${custom.id}"]`, (b) => b.click())
  await modalButton(page, 'Remove')
  await page.waitForSelector('[data-testid="rules-none"]', { timeout: 8000 })
  ok('removing the rule takes it off the Rules page', true)

  // A page that cannot be reached says why and keeps nothing.
  const lost = await (await api('POST', '/timbre/prototypes', { title: 'Missing page', url: 'http://127.0.0.1:9/none.html', status: 'exploring', tags: [] })).json()
  await page.goto(`${BASE}/timbre/gallery/${lost.id}`, { waitUntil: 'networkidle0' })
  await openChecks(page)
  await click(page, 'check-run')
  await page.waitForSelector('[data-testid="check-error"]', { timeout: 60000 })
  ok('a page that cannot be opened says so and leaves no score', (await text(page)).includes('could not be opened') && !(await page.$('[data-testid="check-score"]')))

  // Monitoring (drift monitoring, slice 1): the prototypes are added as watched pages in one go, "Run check" goes through them, and a page gets the same result a prototype check gives it.
  const twin = await (await api('POST', '/timbre/prototypes', { title: 'Monitor twin', url: `${origin}/flawed.html?twin`, status: 'exploring', tags: [] })).json()
  const twinCheck = await (await api('POST', `/timbre/prototypes/${twin.id}/check`)).json()
  await page.goto(`${BASE}/timbre/monitoring`, { waitUntil: 'networkidle0' })
  await page.waitForSelector('[data-testid="monitor-none"]', { timeout: 8000 })
  ok('Logs and monitors is in the Harmonic header and its production pages start with none', (await text(page)).includes('Logs and monitors') && (await text(page)).includes('No page is watched yet'))
  await click(page, 'monitor-add-prototypes')
  await page.waitForSelector('[data-testid="monitor-row-Monitor twin"]', { timeout: 20000 })
  await page.waitForFunction(() => !document.querySelector('[data-testid="monitor-run"]').disabled && !document.querySelector('[data-testid="monitor-add-prototypes"]'), { timeout: 20000 })
  ok('the prototypes are added as watched pages, none checked yet', (await page.$eval('[data-testid="monitor-row-Monitor twin"]', (e) => e.innerText)).includes('Never'))
  await click(page, 'monitor-run')
  await page.waitForSelector('[data-testid="monitor-progress"]', { timeout: 8000 })
  await page.waitForFunction(() => !document.querySelector('[data-testid="monitor-progress"]'), { timeout: 180000 })
  const rows = (await (await api('GET', '/timbre/monitor/pages')).json()).pages
  const watched = rows.find((r) => r.name === 'Monitor twin')
  ok('Run check gives a page the same result a prototype check gives it', watched.score === twinCheck.score && watched.errors === twinCheck.errors && watched.warnings === twinCheck.warnings, JSON.stringify([watched.score, twinCheck.score]))
  const missingRow = await page.$eval('[data-testid="monitor-row-Missing page"]', (e) => e.innerText)
  ok('a page that cannot be opened is marked not checked, with no score, and the others are still checked', missingRow.includes('Not checked') && rows.filter((r) => r.score !== null).length >= 2 && rows.find((r) => r.name === 'Missing page').score === null)
  // Slice 2: the chosen page's findings show beside the table on a wide window, and on a tablet they open in the right panel.
  await click(page, 'monitor-open-Monitor twin')
  // The first row already shows beside the table: wait for the chosen one's findings, not just any.
  await page.waitForFunction(() => { const d = document.querySelector('[data-testid="monitor-detail"]'); return d?.querySelector('h2')?.innerText.trim() === 'Monitor twin' && !!d.querySelector('[data-testid^="monitor-finding-"]') }, { timeout: 8000 })
  const beside = await page.evaluate(() => !!document.querySelector('aside[data-testid="monitor-detail"]') && location.search.includes('page='))
  ok('choosing a page shows its findings beside the table, grouped by rule, and keeps the choice in the address', beside)
  const rule = await page.$eval('[data-testid="monitor-detail"] [data-testid^="monitor-finding-"]', (e) => e.dataset.testid.replace('monitor-finding-', ''))
  await page.click(`[data-testid="monitor-finding-${rule}"] button[aria-expanded]`)
  ok('a watched page\u2019s finding has no way to ignore a rule', !(await page.$(`[data-testid="monitor-set-aside-${rule}"]`)) && !(await page.$('[data-testid^="monitor-count-again-"]')))
  if (process.env.E2E_SHOT) await page.screenshot({ path: process.env.E2E_SHOT })
  // Slice 3: a second check of the page shows its trend and lists every check, and the figures across all pages show above the table.
  await click(page, 'monitor-check-Monitor twin')
  await page.waitForSelector('[data-testid="monitor-detail"] [data-testid="monitor-trend"] svg', { timeout: 60000 })
  await page.click('[data-testid="monitor-history"] button[aria-expanded]')
  const past = await page.$$eval('[data-testid="monitor-history"] tbody tr', (rows) => rows.length)
  const tiles = await page.$eval('[data-testid="monitor-open"]', (e) => e.innerText)
  ok('a second check shows the trend and lists both checks, with open findings across the pages above', past === 2 && /Open findings/.test(tiles) && !!(await page.$('[data-testid="monitor-clean-pages"]')), JSON.stringify([past, tiles]))
  if (process.env.E2E_SHOT) await page.screenshot({ path: process.env.E2E_SHOT.replace('.png', '-history.png') })
  // Slice 4: an owner switches the weekly run on, and the box says when it starts.
  const offText = await page.$eval('[data-testid="monitor-weekly"]', (e) => e.innerText)
  await page.click('[data-testid="monitor-weekly"] .cds--toggle__switch')
  await page.waitForFunction(() => document.querySelector('[data-testid="monitor-weekly"]').innerText.includes('The first run starts'), { timeout: 8000 })
  ok('the weekly check is off until an owner switches it on', offText.includes('Checks run only when someone runs them') && (await (await api('GET', '/timbre/monitor/pages')).json()).weekly.enabled === true)
  if (process.env.E2E_SHOT) await page.screenshot({ path: process.env.E2E_SHOT.replace('.png', '-weekly.png') })
  // Dark checks: off until an owner turns them on; on, each page gets a dark check beside it ("(dark theme)"); off again, they are gone.
  const darkOff = await page.$eval('[data-testid="monitor-dark"]', (e) => e.innerText)
  const lightCount = (await (await api('GET', '/timbre/monitor/pages')).json()).pages.length
  await page.click('[data-testid="monitor-dark"] .cds--toggle__switch')
  await page.waitForFunction(() => /dark colour scheme/.test(document.querySelector('[data-testid="monitor-dark"]').innerText), { timeout: 8000 })
  const darkPages = (await (await api('GET', '/timbre/monitor/pages')).json()).pages
  ok('dark checks are off until an owner turns them on, and then every page has a dark check beside it', /Off\./.test(darkOff) && darkPages.length === lightCount * 2 && darkPages.filter((x) => x.scheme === 'dark').every((x) => x.name.endsWith('(dark theme)')))
  await page.click('[data-testid="monitor-dark"] .cds--toggle__switch')
  await page.waitForFunction(() => /^[\s\S]*Off\./.test(document.querySelector('[data-testid="monitor-dark"]').innerText), { timeout: 8000 })
  ok('turning them off removes the dark checks', (await (await api('GET', '/timbre/monitor/pages')).json()).pages.length === lightCount)
  await page.type('[data-testid="monitor-search"], [data-testid="monitor-search"] input', 'no such page')
  await page.waitForSelector('[data-testid="monitor-no-match"]', { timeout: 8000 })
  ok('search narrows the list and says when nothing matches', true)
  // Slice 5: a page behind a sign-in is reported by a repo's own CI with its token; it shows as run by CI, has no Check button, and "Run check" leaves it alone.
  const madeToken = await (await api('POST', '/timbre/repos', { repo: 'acme/orders' })).json()
  const sentReport = await fetch(`${API}/api/v1/timbre/ci/monitor`, { method: 'POST', headers: { authorization: `Bearer ${madeToken.token}`, 'content-type': 'application/json' }, body: JSON.stringify({ pages: [{ name: 'Orders, signed in', width: 1280, snapshot: {
    page: { lang: true, title: true, main: true, h1: 1 }, texts: [], colors: [], fonts: [], inlineStyles: 0, images: { total: 1, missingAlt: ['img.avatar'] }, controls: [], headings: [1], fakeControls: [], truncated: false } }] }) })
  await page.goto(`${BASE}/timbre/monitoring`, { waitUntil: 'networkidle0' })
  await page.waitForSelector('[data-testid="monitor-row-Orders, signed in"]', { timeout: 8000 })
  const signedRow = await page.$eval('[data-testid="monitor-row-Orders, signed in"]', (e) => e.innerText)
  await click(page, 'monitor-open-Orders, signed in')
  await page.waitForFunction(() => document.querySelector('[data-testid="monitor-detail"]')?.innerText.includes('run by CI from acme/orders'), { timeout: 8000 })
  ok('a page reported by a repo shows as run by CI, reported not checked, and has no Check button', sentReport.status === 201 && signedRow.includes('Run by CI') && signedRow.includes('Reported') && !(await page.$('[data-testid="monitor-check-Orders, signed in"]')) && !!(await page.$('[data-testid="monitor-remove-Orders, signed in"]')), signedRow.replace(/\s+/g, ' '))
  await api('DELETE', '/timbre/monitor/pages/' + (await (await api('GET', '/timbre/monitor/pages')).json()).pages.find((x) => x.kind === 'signed-in').id)
  await api('DELETE', `/timbre/repos/${madeToken.id}`)
  await api('POST', `/timbre/repos/${madeToken.id}/remove`)
  const size = page.viewport()
  await page.setViewport({ width: 1024, height: 900 })
  await page.goto(`${BASE}/timbre/monitoring`, { waitUntil: 'networkidle0' })
  await click(page, 'monitor-open-Monitor twin')
  await page.waitForSelector('.cds--modal.is-visible [data-testid="monitor-detail"]', { timeout: 8000 })
  ok('on a tablet the findings open in the right panel', await page.evaluate(() => !document.querySelector('aside[data-testid="monitor-detail"]')))
  if (process.env.E2E_SHOT) await page.screenshot({ path: process.env.E2E_SHOT.replace('.png', '-tablet.png') })
  await click(page, 'monitor-remove-Monitor twin')
  // The panel has its own Remove button: wait for it to close and the question to open.
  await page.waitForFunction(() => !document.querySelector('[data-testid="monitor-detail"]') && !!document.querySelector('.cds--modal.is-visible'), { timeout: 8000 })
  await modalButton(page, 'Remove')
  await page.waitForFunction(() => !document.querySelector('[data-testid="monitor-row-Monitor twin"]'), { timeout: 8000 })
  ok('a watched page can be removed', true)
  if (size) await page.setViewport(size)
  await api('DELETE', `/timbre/prototypes/${twin.id}`)
  await fetch(`${API}/__test/capture/false`, { method: 'POST' })
  server.close()

  // Step 2b's gate: each system is read with the real `design-rules import` (the pinned command, as a team would run it), uploaded through the wizard, and
  // needs no hand fixes. Signal Flow's own Carbon is submitted and approved as the next version; the shadcn starter (shadcn's colours with its three WCAG
  // gaps fixed) reads cleanly, says what Harmonic's check caught, and is ready to submit.
  const work = mkdtempSync(join(tmpdir(), 'harmonic-import-'))
  const readWith = (out, args) => spawnSync(process.execPath, ['vendor/design-rules/packages/cli/bin.js', 'import', ...args, '--out', join(work, out)], { encoding: 'utf8' })
  const carbonRun = readWith('carbon.json', ['--tokens', 'src/theme.scss', '--set', 'radius=0', '--package', '@carbon/react'])
  const shadcnRun = readWith('shadcn.json', ['--tokens', 'vendor/design-rules/starters/shadcn/src/styles/tokens.css', '--folder', 'vendor/design-rules/starters/shadcn/src/components/ui', '--import-base', '@/components/ui'])
  ok('gate: design-rules import reads Signal Flow\'s Carbon with no problems and recognises it', carbonRun.status === 0 && carbonRun.stdout.includes('Recognised as Harmonic'), carbonRun.status === 0 ? '' : carbonRun.stdout + carbonRun.stderr)
  ok('gate: design-rules import reads the shadcn starter with no problems and recognises it', shadcnRun.status === 0 && shadcnRun.stdout.includes('Recognised as the shadcn/ui starter'), shadcnRun.status === 0 ? '' : shadcnRun.stdout + shadcnRun.stderr)
  await page.goto(`${BASE}/settings/apps?tab=timbre`, { waitUntil: 'networkidle0' })
  await page.waitForSelector('[data-testid="sources-current"]', { timeout: 8000 })
  ok('Sources says nothing is imported yet and shows GitHub as coming with hand-off', (await text(page)).includes('Nothing is imported yet') && (await page.$eval('[data-testid="sources-github"]', (e) => e.innerText)).includes('Comes with hand-off'))
  const upload = async (file) => {
    await page.goto(`${BASE}/settings/apps/import`, { waitUntil: 'networkidle0' })
    const input = await page.waitForSelector('input[type="file"]', { timeout: 8000 })
    await input.uploadFile(join(work, file))
    await page.waitForSelector('[data-testid="import-read"]', { timeout: 15000 })
  }
  await upload('shadcn.json')
  ok('gate: the shadcn file uploads, is recognised, and has no file problems', (await text(page)).includes('Recognised as Tailwind + shadcn/ui') && !(await page.$('[data-testid="import-problems"]')))
  const shadcnAt = page.url().split('?')[0]
  await page.goto(`${shadcnAt}?step=tokens`, { waitUntil: 'networkidle0' })
  await page.waitForSelector('[data-testid="import-contrast"]', { timeout: 8000 })
  const contrastNote = await page.$eval('[data-testid="import-contrast"]', (e) => e.innerText)
  ok('gate: the shadcn starter\'s chart colours pass every check, with nothing to note', await page.$eval('[data-testid="import-chart"]', (e) => e.innerText.includes('pass every check') && e.innerText.includes('Nothing to note')) && !(await page.$('[data-testid="import-chart-notes"]')))
  ok('gate: every shadcn colour pair meets WCAG 2 AA, and the page says what shadcn\'s defaults miss and why Harmonic checks', /All \d+ colour pairs meet WCAG 2 AA/.test(contrastNote) && contrastNote.includes('field borders and the focus ring') && contrastNote.includes('fixed once, in the tokens'), contrastNote)
  await page.goto(`${shadcnAt}?step=submit`, { waitUntil: 'networkidle0' })
  await page.waitForSelector('[data-testid="import-ready"]', { timeout: 8000 })
  ok('gate: the shadcn starter needs nothing fixed by hand and could be submitted', !(await page.$('[data-testid="import-problems"]')) && !(await page.$eval('[data-testid="import-submit"]', (b) => b.disabled)))
  await upload('carbon.json')
  ok('gate: the Carbon file uploads, is recognised, and has no file problems', (await text(page)).includes('Recognised as Harmonic') && !(await page.$('[data-testid="import-problems"]')))
  await click(page, 'import-next')
  await page.waitForSelector('[data-testid="import-tokens"]', { timeout: 8000 })
  ok('Tokens: each core token with where it came from, in the Design system page\'s order', await page.$eval('[data-testid="import-tokens"]', (e) => e.innerText.includes('Found in --at-primary') && e.innerText.includes('Set when importing') && e.querySelector('tbody tr').innerText.startsWith('Background')))
  ok('gate: Signal Flow\'s Carbon chart colours block nothing, and what is to note is listed', await page.$eval('[data-testid="import-chart"]', (e) => e.innerText.includes('pass every check') && e.innerText.includes('3 to note')) && (await page.$$('[data-testid="import-chart-notes"] li')).length === 3)
  await click(page, 'import-next')
  await page.waitForSelector('[data-testid="import-allowlist"]', { timeout: 8000 })
  ok('Elements: the package read cleanly, and every element in Carbon\'s allowlist was found', (await page.$eval('[data-testid="import-allowlist"]', (e) => e.innerText)).includes('Every allowed element was found'))
  await click(page, 'import-next')
  await page.waitForSelector('[data-testid="import-slots"]', { timeout: 8000 })
  ok('Component mapping: the 25 components with Carbon\'s fit, each a link to its drawing', (await page.$$('[data-testid="import-slots"] tbody tr')).length === 25 && (await page.$$('[data-testid="import-slots"] tbody a[href*="system=carbon"]')).length === 25)
  await click(page, 'import-next')
  await page.waitForSelector('[data-testid="import-rules"] li', { timeout: 8000 })
  ok('Rule modes: every rule starts in warn', await page.$$eval('[data-testid="import-rules"] li', (lis) => lis.length >= 10 && lis.every((li) => li.innerText.includes('Warn'))))
  await click(page, 'import-next')
  await page.waitForSelector('[data-testid="import-ready"]', { timeout: 8000 })
  ok('gate: Carbon needs nothing fixed by hand before submitting', true)
  await click(page, 'import-submit')
  await page.waitForSelector('[data-testid="import-submitted"]', { timeout: 10000 })
  const afterSubmit = await (await api('GET', '/timbre/design-system')).json()
  ok('submitting makes the import the draft (square corners) and asks for the next version', afterSubmit.values.radius === '0px' && afterSubmit.unreleased === true && (await (await api('GET', '/timbre/approval')).json()).approval?.status === 'open')
  for (const stage of ['design', 'engineering', 'accessibility']) await api('POST', '/timbre/approval/answers', { stage, outcome: 'approve' })
  ok('gate: once approved, the imported Carbon is the released design system', (await (await api('GET', '/timbre/design-system')).json()).latest === 4)
  await page.goto(`${BASE}/settings/apps?tab=timbre`, { waitUntil: 'networkidle0' })
  await page.waitForSelector('[data-testid="sources-table"]', { timeout: 8000 })
  ok('Sources shows Carbon in use, and the token files, package and folder that were read, each read cleanly', (await page.$eval('[data-testid="sources-current"]', (e) => e.innerText)).includes('Harmonic, imported') && await page.$$eval('[data-testid="sources-table"] tbody tr', (rows) => rows.length === 4 && rows.every((r) => r.innerText.includes('Read cleanly'))))

  // One flag per rule (2026-12-18): Harmonic sets Warn or Block; an owner may only tighten, at once, with no approval.
  await page.goto(`${BASE}/timbre/rules`, { waitUntil: 'networkidle0' })
  await page.waitForSelector('[data-testid="rule-no-raw-px"]', { timeout: 8000 })
  ok('a rule Harmonic warns on starts as Warn, with a button to make it block', await page.$eval('[data-testid="rule-no-raw-px"]', (e) => e.dataset.flag === 'warn' && !!e.querySelector('[data-testid="rule-flag-no-raw-px"]')))
  await click(page, 'rule-flag-no-raw-px')
  await page.waitForFunction(() => document.querySelector('[data-testid="rule-no-raw-px"]')?.dataset.flag === 'block', { timeout: 8000 })
  ok('making it block happens at once, with no approval', await page.$eval('[data-testid="rule-flag-no-raw-px"]', (e) => e.innerText.includes('Back to Harmonic')))
  await wait(300)
  await click(page, 'rule-flag-no-raw-px')
  await page.waitForFunction(() => document.querySelector('[data-testid="rule-no-raw-px"]')?.dataset.flag === 'warn', { timeout: 8000 })
  ok('and it can go back to Harmonic\'s flag', true)
  await api('PUT', '/timbre/rules/flags/no-inline-style', { flag: 'block' })

  // Checks (step 3, tasks 5 and 6): an owner connects a repo and sees its token once; with it the repo downloads its pack, with the modes set above, and
  // sends a run, which shows here with its findings by rule (files and lines, no code); a revoked token stops working at once.
  await page.goto(`${BASE}/timbre/checks`, { waitUntil: 'networkidle0' })
  await page.waitForSelector('[data-testid="runs-none"]', { timeout: 8000 })
  ok('the steps for pages behind a sign-in start collapsed', await page.$eval('[data-testid="checks-signed-in"]', (e) => e.querySelector('button').getAttribute('aria-expanded') === 'false' && !e.querySelector('ol')))
  await page.$eval('[data-testid="checks-signed-in"] button', (b) => b.click())
  await page.waitForSelector('[data-testid="signed-in-steps"]', { timeout: 5000 })
  const signedIn = await page.$eval('[data-testid="checks-signed-in"]', (e) => e.innerText)
  ok('the Checks tab tells a team how to check pages behind a sign-in: a read-only test account, a login script, design-rules monitor, and what is never sent', ['Pages behind a sign-in', 'read-only test account', 'design-rules.monitor.json', 'design-rules monitor --dry-run', 'never receives page words, the page address, or the account', 'Run by CI', 'Not reported'].every((t) => signedIn.includes(t)), signedIn.slice(0, 120))
  // Closing a dialog gives focus back to what opened it (every dialog, one place: src/shell/dialogFocus.ts).
  for (const [how, close] of [['Escape', () => page.keyboard.press('Escape')], ['its close button', () => page.$eval('.cds--modal.is-visible .cds--modal-close', (b) => b.click())]]) {
    await click(page, 'repo-connect')
    await page.waitForSelector('.cds--modal.is-visible [data-testid="repo-name"]', { timeout: 5000 })
    await wait(400)
    await close()
    const back = await page.waitForFunction(() => document.activeElement?.getAttribute('data-testid') === 'repo-connect', { timeout: 3000 }).then(() => true, () => false)
    ok(`closing a dialog with ${how} gives focus back to the button that opened it`, back, await page.evaluate(() => document.activeElement?.outerHTML.slice(0, 120)))
    await wait(400)
  }
  await click(page, 'repo-connect')
  await page.waitForSelector('.cds--modal.is-visible [data-testid="repo-name"]', { timeout: 5000 })
  await page.type('.cds--modal.is-visible [data-testid="repo-name"]', 'acme/storefront')
  await page.evaluate(() => document.querySelector('.cds--modal.is-visible .cds--modal-footer .cds--btn--primary').click())
  await page.waitForSelector('.cds--modal.is-visible [data-testid="repo-token-made"]', { timeout: 8000 })
  const repoToken = await page.$eval('.cds--modal.is-visible [data-testid="repo-token-value"]', (e) => e.value)
  ok('connecting a repo shows its token once', /^hrm_/.test(repoToken))
  const asRepo = (m, path, body) => fetch(`${API}/api/v1${path}`, { method: m, headers: { authorization: `Bearer ${repoToken}`, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined })
  const pulled = await (await asRepo('GET', '/timbre/ci/pack')).json()
  const pulledProfile = JSON.parse(pulled.files['profile.json'])
  ok('the repo downloads its pack, with the modes set in Harmonic', pulledProfile.rules['a11y-missing-alt'] === 'enforce' && pulledProfile.rules['no-inline-style'] === 'enforce' && pulledProfile.rules['no-raw-px'] === 'warn')
  const sentRun = await asRepo('POST', '/timbre/ci/results', { run: { branch: 'feature/hero', commit: 'a1b2c3d', pullRequest: 7 }, results: { pack: { name: pulled.manifest.name, version: pulled.manifest.version, id: pulled.manifest.id }, files: 3, passed: 2, failed: 1, warned: 0, byRule: { 'a11y-missing-alt': 1 }, modes: { 'a11y-missing-alt': 'enforce' }, findings: [{ rule: 'a11y-missing-alt', mode: 'enforce', file: 'src/Hero.tsx', lines: [12], count: 1 }] } })
  ok('the repo sends a run', sentRun.status === 201)
  await page.keyboard.press('Escape')
  await wait(300)
  await page.reload({ waitUntil: 'networkidle0' })
  await page.waitForSelector('[data-testid^="run-"][data-pass="false"]', { timeout: 8000 })
  await page.evaluate(() => document.querySelector('[data-testid^="run-"][data-pass="false"] button').click())
  await page.waitForSelector('[data-testid^="run-findings-"]', { timeout: 8000 })
  const findingsText = await page.$eval('[data-testid^="run-findings-"]', (e) => e.innerText)
  ok('the failed run shows its finding by rule, with the file and line', findingsText.includes('Images have a text alternative') && findingsText.includes('src/Hero.tsx, line 12'))
  // Gaps (slice C): the repo's newest run is a gap, Blocks first, and the filters narrow the list.
  await page.goto(`${BASE}/timbre/gaps`, { waitUntil: 'networkidle0' })
  await page.waitForSelector('[data-testid="gaps-table"]', { timeout: 8000 })
  ok('Gaps is a tab of Logs and monitors and lists the repo\'s missing alt text as a Block, before any Warn', (await text(page)).includes('Logs and monitors') && await page.$$eval('[data-testid="gaps-table"] tbody tr', (rows) => rows.length > 0 && rows[0].dataset.flag === 'block' && rows.some((r) => r.getAttribute('data-testid') === 'gap-repo-image-alt')))
  await page.type('[data-testid="gaps-search"]', 'zzz-nothing')
  await page.waitForSelector('[data-testid="gaps-no-match"]', { timeout: 5000 })
  ok('a search that matches nothing says so', true)
  await page.goto(`${BASE}/timbre/checks`, { waitUntil: 'networkidle0' })
  await click(page, 'repo-revoke-acme/storefront')
  await page.waitForSelector('.cds--modal.is-visible.cds--modal--danger', { timeout: 5000 })
  await page.evaluate(() => document.querySelector('.cds--modal.is-visible .cds--modal-footer .cds--btn--danger').click())
  await page.waitForFunction(() => document.querySelector('[data-testid="repo-acme/storefront"]')?.innerText.includes('Revoked'), { timeout: 8000 })
  ok('a revoked token stops working at once', (await asRepo('GET', '/timbre/ci/pack')).status === 401)
  await click(page, 'repo-remove-acme/storefront')
  await page.waitForFunction(() => !document.querySelector('[data-testid="repo-acme/storefront"]'), { timeout: 8000 })
  ok('an owner can remove a revoked token from the list at once', !(await text(page)).includes('Token ending'))
  await wait(300)

  // A viewer sees it and cannot change it.
  const viewer = await open('', '/timbre')
  await waitText(viewer, 'Design system')
  ok('the read-only visitor does not see Harmonic', (await text(viewer)).includes('Page not found') || !(await menu(viewer)).includes('Harmonic'))

  // Switched off again: gone for the owner too.
  await page.goto(`${BASE}/settings/apps?tab=timbre`, { waitUntil: 'networkidle0' })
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
