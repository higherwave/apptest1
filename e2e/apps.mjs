// The app switcher and the four apps behind it: Pulse, Signal Flow, Resonance, Harmonic. Signal Flow always holds Platform Insights (where people land) and Projects;
// Pulse and Harmonic have a card only while an owner has them on. Run by e2e/run.mjs; it switches both on in Settings, Apps and back off again.
import puppeteer from 'puppeteer-core'
import { watchConsole } from './console-watch.mjs'
const BASE = process.env.E2E_BASE || 'http://localhost:5197'
const TOKEN = process.env.E2E_TOKEN || 'e2e-token'
let failed = 0
const ok = (name, cond, extra = '') => { if (!cond) failed++; console.log(`${cond ? '  ok  ' : '  FAIL'} ${name}${extra ? ' — ' + extra : ''}`) }
const browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: 'new', args: ['--window-size=1400,1000', ...(process.env.CI ? ['--no-sandbox'] : [])] })
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const text = (page) => page.evaluate(() => document.body.innerText)
const click = async (page, testid) => {
  await page.waitForFunction((id) => { const el = document.querySelector(`[data-testid="${id}"]`); return !!el && !el.disabled }, { timeout: 8000 }, testid)
  await page.evaluate((id) => { const el = document.querySelector(`[data-testid="${id}"]`); el.scrollIntoView({ block: 'center' }); el.click() }, testid)
}
const navItems = (page) => page.evaluate(() => [...document.querySelectorAll('nav[data-nav] a')].map((a) => a.getAttribute('data-label')))
// Switches an app on or off in Settings, Apps.
const flip = async (page, id, on) => {
  await page.goto(`${BASE}/settings/apps?tab=${id === 'app-timbre' ? 'timbre' : 'pulse'}`, { waitUntil: 'networkidle0' })
  const state = (v) => page.waitForFunction((i, x) => { const el = document.querySelector(`[data-testid="${i}"]`); return !!el && !el.disabled && (x === null || el.getAttribute('aria-checked') === String(x)) }, { timeout: 8000 }, id, v)
  await state(null)
  if ((await page.evaluate((i) => document.querySelector(`[data-testid="${i}"]`).getAttribute('aria-checked') === 'true', id)) !== on) {
    await click(page, id)
    await state(on)
  }
}
// Opens the switcher and reads its cards (the links out of the app at its foot are not cards).
const cards = async (page) => {
  await page.click('[data-testid="app-launcher"]')
  await page.waitForSelector('[data-testid="launcher-panel"]', { visible: true, timeout: 5000 })
  await page.waitForFunction(() => [...document.querySelectorAll('[data-testid="launcher-panel"] img')].every((i) => i.complete), { timeout: 5000 })
  return page.evaluate(() => [...document.querySelectorAll('[data-testid="launcher-panel"] a[aria-describedby]')].map((a) => ({ name: a.dataset.label, text: a.innerText, current: a.getAttribute('aria-current') === 'true', icon: a.querySelector('img').naturalWidth > 0 })))
}
const close = async (page) => { await page.keyboard.press('Escape'); await wait(300) }

try {
  const context = await browser.createBrowserContext()
  const page = await context.newPage()
  await page.setViewport({ width: 1400, height: 1000 })
  await page.evaluateOnNewDocument((t) => {
    try { localStorage.setItem('signal-flow-tour', JSON.stringify({ welcomed: true, finished: [] })) } catch { /* ignore */ }
    try { sessionStorage.setItem('signalflow.editToken', t) } catch { /* ignore */ }
  }, TOKEN)
  page.on('pageerror', (e) => ok('no page errors', false, e.message))
  watchConsole(page, 'apps')

  // Pulse and Harmonic off: the two apps everyone has.
  await flip(page, 'app-pulse', false)
  await flip(page, 'app-timbre', false)
  await page.goto(`${BASE}/`, { waitUntil: 'networkidle0' })
  ok('the app opens on Platform Insights, in Signal Flow', await page.evaluate(() => location.pathname.startsWith('/insights') && document.querySelector('[data-testid="app-brand"]').innerText.trim() === 'Signal Flow' && document.querySelector('nav[data-nav] a[aria-current="page"]')?.dataset.label === 'Platform Insights'))
  ok('Signal Flow has two items, Platform Insights and Projects', (await navItems(page)).join('|') === 'Platform Insights|Projects', (await navItems(page)).join('|'))
  ok('with Pulse and Harmonic off, the switcher has Signal Flow and Resonance', (await cards(page)).map((c) => c.name).join('|') === 'Signal Flow|Resonance')
  await close(page)

  // Both on: four cards in the order the work goes, each saying what the app is for.
  await flip(page, 'app-pulse', true)
  await flip(page, 'app-timbre', true)
  await page.goto(`${BASE}/projects`, { waitUntil: 'networkidle0' })
  const four = await cards(page)
  ok('with both on, the switcher has Pulse, Signal Flow, Resonance, Harmonic in that order', four.map((c) => c.name).join('|') === 'Pulse|Signal Flow|Resonance|Harmonic', four.map((c) => c.name).join('|'))
  ok('each card has its icon (loaded), a tagline and a description', four.every((c) => c.icon && c.text.split('\n').filter(Boolean).at(-1).length > 80), JSON.stringify(four.map((c) => c.icon)))
  ok('only the app a person is in says so', four.filter((c) => /You are here/.test(c.text)).map((c) => c.name).join('|') === 'Signal Flow' && four.filter((c) => c.current).map((c) => c.name).join('|') === 'Signal Flow')
  ok('the panel is wide, two cards to a row, and stays inside the window', await page.evaluate(() => { const p = document.querySelector('[data-testid="launcher-panel"]').getBoundingClientRect(); const c = [...document.querySelectorAll('[data-testid="launcher-panel"] a[aria-describedby]')].map((a) => a.getBoundingClientRect()); return p.width > 850 && p.right <= innerWidth && Math.abs(c[0].top - c[1].top) < 2 && c[2].top > c[0].bottom }))
  await close(page)
  // A tablet, then a short window: nothing is cut off.
  for (const [label, w, h] of [['a tablet in portrait', 820, 1180], ['a short window', 1024, 420]]) {
    await page.setViewport({ width: w, height: h })
    await page.goto(`${BASE}/projects`, { waitUntil: 'networkidle0' })
    await cards(page)
    ok(`on ${label} the panel fits the window and its last link can be reached`, await page.evaluate(async () => { const links = [...document.querySelectorAll('[data-testid="launcher-panel"] a')]; const last = links.at(-1); last.scrollIntoView({ block: 'end' }); await new Promise((r) => setTimeout(r, 200)); const r = last.getBoundingClientRect(); return r.bottom <= innerHeight && r.top >= 0 && links.every((a) => { const b = a.getBoundingClientRect(); return b.left >= 0 && b.right <= innerWidth }) }))
    await close(page)
  }
  await page.setViewport({ width: 1400, height: 1000 })

  // Each card opens its app, under its own name and items.
  for (const [name, path, items] of [['Pulse', '/pulse', 'Topics'], ['Resonance', '/measure', 'Results|Case studies|Personas|Journeys'], ['Harmonic', '/timbre', 'Home|Design system|Patterns and prototypes|Logs and monitors'], ['Signal Flow', '/insights/themes', 'Platform Insights|Projects']]) {
    await cards(page)
    await page.evaluate((n) => document.querySelector(`[data-testid="launcher-panel"] a[data-label="${n}"]`).click(), name)
    await page.waitForFunction((p) => location.pathname === p, { timeout: 8000 }, path)
    // The address changes a moment before the page does: wait for the header to name the app.
    await page.waitForFunction((n) => document.querySelector('[data-testid="app-brand"]')?.innerText.trim() === n && !!document.querySelector('main h1'), { timeout: 8000 }, name).catch(() => {})
    const got = (await navItems(page)).join('|')
    ok(`${name} opens at ${path} with its own name and items, and the switcher closes`, got === items && (await page.evaluate(() => document.querySelector('[data-testid="app-brand"]').innerText.trim())) === name && (await page.evaluate(() => document.querySelector('[data-testid="app-launcher"]').getAttribute('aria-expanded') === 'false')), got)
    if (name === 'Pulse' || name === 'Resonance') ok(`${name}'s page is titled ${name}`, await page.evaluate((n) => document.querySelector('main h1').innerText.trim() === n, name))
    ok(`the old name is nowhere on ${name}`, !/Conversational Intelligence/.test(await text(page)))
  }

  // Tours belong to their app: Signal Flow's welcome has its two, and an app with none has no button.
  await page.goto(`${BASE}/projects`, { waitUntil: 'networkidle0' })
  await click(page, 'take-a-tour')
  await page.waitForSelector('[data-testid="start-insights"]', { visible: true, timeout: 5000 })
  ok('Take a tour in Signal Flow offers its two tours', (await page.evaluate(() => [...document.querySelectorAll('[data-testid^="start-"]')].map((b) => b.getAttribute('data-testid')))).join('|') === 'start-insights|start-project')
  await page.goto(`${BASE}/measure`, { waitUntil: 'networkidle0' })
  ok('Resonance shares Signal Flow’s tours, so it has the Take a tour button', !!(await page.$('[data-testid="take-a-tour"]')))

  await flip(page, 'app-pulse', false)
  await flip(page, 'app-timbre', false)
  // The read-only visitor (no token): a published document's banner offers Send requirements to Confluence, enabled, and it is a preview that sends nothing.
  const visitor = await (await browser.createBrowserContext()).newPage()
  await visitor.setViewport({ width: 1400, height: 1000 })
  await visitor.evaluateOnNewDocument(() => { try { localStorage.setItem('signal-flow-tour', JSON.stringify({ welcomed: true, finished: [] })) } catch { /* ignore */ } })
  const API = process.env.E2E_API || 'http://localhost:8791'
  const specs = (await (await fetch(`${API}/api/v1/specs`)).json()).data ?? []
  const published = specs.find((x) => x.status === 'published' && !x.standalone)
  ok('the demo has a published document to look at', !!published)
  if (published) {
    await visitor.goto(`${BASE}/requirements/${published.id}`, { waitUntil: 'networkidle0' })
    await visitor.waitForSelector('[data-testid="send-to-confluence"]', { visible: true, timeout: 8000 })
    ok('a read-only visitor sees Send requirements to Confluence enabled in the banner', await visitor.evaluate(() => { const b = document.querySelector('section[aria-label="Published"] [data-testid="send-to-confluence"]'); return !!b && !b.disabled && /Send requirements to Confluence/.test(b.innerText) }))
    await visitor.evaluate(() => document.querySelector('[data-testid="send-to-confluence"]').click())
    await visitor.waitForSelector('.cds--modal.is-visible [data-testid="confluence-preview"]', { visible: true, timeout: 5000 })
    await visitor.evaluate(() => [...document.querySelectorAll('.cds--modal.is-visible button')].find((b) => b.innerText.trim() === 'Send (preview)').click())
    await visitor.waitForSelector('[data-testid="confluence-sent"]', { visible: true, timeout: 5000 })
    ok('and sending only says it was a preview (nothing is written)', await visitor.evaluate(() => /Nothing was written to Confluence/.test(document.querySelector('[data-testid="confluence-sent"]').innerText)))
  }
  await wait(100)
} catch (err) {
  failed++
  console.log('  FAIL ' + (err instanceof Error ? err.message : err))
}
await browser.close()
console.log(failed ? `\n${failed} failed` : '\nAll app switcher checks passed')
process.exit(failed ? 1 : 0)
