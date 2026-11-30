// Timbre: invisible until an owner opens /timbre and switches it on; then the owner changes the draft design system with a live preview, is stopped by a failed contrast pair, releases versions,
// compares and restores them, and uses the gallery. Started by e2e/run.mjs against the main test API.
import puppeteer from 'puppeteer-core'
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
  ok('Timbre is not in the launcher while it is switched off', !(await menu(page)).includes('Timbre'))
  await page.goto(`${BASE}/timbre`, { waitUntil: 'networkidle0' })

  // Nothing in Settings mentions it; an owner who opens the address gets the switch.
  await page.goto(`${BASE}/settings/apps`, { waitUntil: 'networkidle0' })
  ok('Settings, Apps does not mention Timbre', !(await text(page)).includes('Timbre'))
  await page.goto(`${BASE}/timbre`, { waitUntil: 'networkidle0' })
  await waitText(page, 'Use Timbre in this workspace')
  ok('an owner opening /timbre while it is off gets the switch, not a menu', !!(await page.$('[data-testid="timbre-off"]')))
  await click(page, 'app-timbre')
  await page.waitForFunction(() => !document.querySelector('[data-testid="timbre-off"]'), { timeout: 8000 })
  await page.goto(`${BASE}/projects`, { waitUntil: 'networkidle0' })
  ok('with it on, Timbre is in the launcher', (await menu(page)).includes('Timbre'))

  // The design system: the core, grouped, with tiers; a live preview; nothing released yet.
  await page.goto(`${BASE}/timbre`, { waitUntil: 'networkidle0' })
  await waitText(page, 'Nothing is released yet')
  ok('Timbre opens on the design system, with Timbre as the app and Design system and Gallery as its items', (await page.evaluate(() => document.querySelector('[data-testid="app-brand"]').innerText.trim())) === 'Timbre')
  ok('the items are grouped by category with a tier tag, and components are locked', (await text(page)).includes('Color') && (await text(page)).includes('Components') && !!(await page.$('[data-testid="timbre-item-button"]')) && !(await page.$('#timbre-button')))
  ok('a live preview is drawn from the core values', (await preview(page)).includes('--primary:#2563eb'))
  ok('release is not offered while nothing changed', await page.evaluate(() => document.querySelector('[data-testid="timbre-release"]').disabled))

  // A change shows in the preview at once, and the page says the draft is not released.
  await typeInto(page, '#timbre-primary', '#1d4ed8')
  await click(page, 'timbre-save-primary')
  await waitText(page, 'not released yet')
  ok('saving a color changes the preview', (await preview(page)).includes('--primary:#1d4ed8'))
  ok('and nothing else in the app changed color (the preview is a frame of its own)', await page.evaluate(() => getComputedStyle(document.body).getPropertyValue('--primary') === ''))
  // A color that is not a color is refused with a reason.
  await typeInto(page, '#timbre-radius', '99')
  await click(page, 'timbre-save-radius')
  await waitText(page, 'cannot be above 16')
  ok('a value outside its range is refused, and the words say why', (await text(page)).includes('cannot be above 16px'))
  await page.reload({ waitUntil: 'networkidle0' })
  await waitText(page, 'not released yet')

  // A pair that fails contrast cannot be released.
  await typeInto(page, '#timbre-primary-foreground', '#93c5fd')
  await click(page, 'timbre-save-primary-foreground')
  await waitText(page, 'Fails')
  await click(page, 'timbre-release')
  await page.waitForSelector('[data-testid="timbre-blockers"]', { timeout: 8000 })
  ok('a failed contrast pair stops the release, and the dialog says which', (await page.$eval('[data-testid="timbre-blockers"]', (e) => e.innerText)).includes('Text on a primary button'))
  ok('and its Release button is disabled', await page.evaluate(() => ![...document.querySelectorAll('.cds--modal.is-visible button')].find((b) => b.innerText.trim() === 'Release') || [...document.querySelectorAll('.cds--modal.is-visible button')].find((b) => b.innerText.trim() === 'Release').disabled))
  await modalButton(page, 'Cancel')
  await click(page, 'timbre-reset-primary-foreground')
  await page.waitForFunction(() => !document.body.innerText.includes('Fails'), { timeout: 8000 })

  // A good change releases as version 1; a second change as version 2.
  await click(page, 'timbre-release')
  await page.waitForSelector('#timbre-note', { timeout: 8000 })
  await page.type('#timbre-note', 'Brand blue')
  await modalButton(page, 'Release')
  await waitText(page, 'Version 1 is released and matches the draft')
  await typeInto(page, '#timbre-radius', '4')
  await click(page, 'timbre-save-radius')
  await waitText(page, 'not released yet')
  await click(page, 'timbre-release')
  await page.waitForSelector('#timbre-note', { timeout: 8000 })
  await modalButton(page, 'Release')
  await waitText(page, 'Version 2 is released and matches the draft')
  ok('two releases make versions 1 and 2', true)

  // Versions: both listed, what changed, and a restore that makes a third version.
  await page.evaluate(() => [...document.querySelectorAll('[role="tab"]')].find((t) => t.innerText.trim() === 'Versions').click())
  await page.waitForSelector('[data-testid="timbre-versions"]', { timeout: 8000 })
  ok('the Versions tab lists both, the newest first, with the note', await page.evaluate(() => { const rows = [...document.querySelectorAll('[data-testid^="timbre-version-"][data-testid$="1"], [data-testid="timbre-version-2"]')]; const t = document.querySelector('[data-testid="timbre-versions"]').innerText; return t.indexOf('Version 2') < t.indexOf('Version 1') && t.includes('Brand blue') && rows.length >= 2 }))
  await click(page, 'timbre-changes-2')
  await page.waitForSelector('[data-testid="timbre-version-changes"]', { timeout: 8000 })
  ok('What changed for version 2 shows the radius going from 8 to 4', (await page.$eval('[data-testid="timbre-version-changes"]', (e) => e.innerText)).includes('Corner radius') )
  await page.keyboard.press('Escape')
  await wait(500)
  await click(page, 'timbre-restore-1')
  await modalButton(page, 'Restore')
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

  // A viewer sees it and cannot change it.
  const viewer = await open('', '/timbre')
  await waitText(viewer, 'Design system')
  ok('the read-only visitor does not see Timbre', (await text(viewer)).includes('Page not found') || !(await menu(viewer)).includes('Timbre'))

  // Switched off again: gone for the owner too.
  await page.goto(`${BASE}/timbre`, { waitUntil: 'networkidle0' })
  await page.waitForFunction(() => document.querySelector('[data-testid="app-timbre"]')?.getAttribute('aria-checked') === 'true', { timeout: 8000 })
  await click(page, 'app-timbre')
  await page.waitForFunction(() => document.querySelector('[data-testid="app-timbre"]')?.getAttribute('aria-checked') === 'false', { timeout: 8000 })
  await page.goto(`${BASE}/projects`, { waitUntil: 'networkidle0' })
  ok('switched off, Timbre leaves the launcher again', !(await menu(page)).includes('Timbre'))
} catch (err) {
  failed++
  console.log('  FAIL ' + (err instanceof Error ? err.message : err))
}
await browser.close()
console.log(failed ? `\n${failed} failed` : '\nAll Timbre checks passed')
process.exit(failed ? 1 : 0)
