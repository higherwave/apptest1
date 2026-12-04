// Conversational Intelligence as a section of Signal Flow (the app switcher is off): a fourth item in Signal Flow's menu between Platform Insights and Projects,
// the page titled by that name with the same title graphic as the other screens, and one welcome screen that offers all three tours. Run by e2e/run.mjs against
// the copy of the app without VITE_SHOW_APP_SWITCHER; it switches the app on in Settings, Apps and back off again.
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
const flip = async (page, on) => {
  await page.goto(`${BASE}/settings/apps`, { waitUntil: 'networkidle0' })
  await page.waitForSelector('[data-testid="app-pulse"]')
  const now = await page.evaluate(() => document.querySelector('[data-testid="app-pulse"]').getAttribute('aria-checked') === 'true')
  if (now !== on) {
    await click(page, 'app-pulse')
    await page.waitForFunction((v) => document.querySelector('[data-testid="app-pulse"]')?.getAttribute('aria-checked') === String(v), { timeout: 8000 }, on)
  }
}

try {
  const context = await browser.createBrowserContext()
  const page = await context.newPage()
  await page.setViewport({ width: 1400, height: 1000 })
  await page.evaluateOnNewDocument((t) => {
    try { localStorage.setItem('signal-flow-tour', JSON.stringify({ welcomed: true, finished: [] })) } catch { /* ignore */ }
    try { sessionStorage.setItem('signalflow.editToken', t) } catch { /* ignore */ }
  }, TOKEN)
  page.on('pageerror', (e) => ok('no page errors', false, e.message))
  watchConsole(page, 'ci')

  await flip(page, false)
  await page.goto(`${BASE}/projects`, { waitUntil: 'networkidle0' })
  ok('switched off, the menu has no Conversational Intelligence item', !(await navItems(page)).includes('Conversational Intelligence'))
  ok('there is no app switcher in the header', !(await page.$('[data-testid="app-launcher"]')))

  await flip(page, true)
  await page.goto(`${BASE}/projects`, { waitUntil: 'networkidle0' })
  const items = await navItems(page)
  ok('switched on, the menu reads Platform Insights, Conversational Intelligence, Projects, Measure', items.join('|') === 'Platform Insights|Conversational Intelligence|Projects|Measure', items.join('|'))
  ok('the header is still Signal Flow\'s, with no app switcher', (await page.evaluate(() => document.querySelector('[data-testid="app-brand"]').innerText.trim())) === 'Signal Flow' && !(await page.$('[data-testid="app-launcher"]')))

  await page.evaluate(() => [...document.querySelectorAll('nav[data-nav] a')].find((a) => a.getAttribute('data-label') === 'Conversational Intelligence').click())
  await page.waitForFunction(() => location.pathname === '/pulse', { timeout: 8000 })
  await page.waitForSelector('main h1', { timeout: 8000 })
  await page.waitForFunction(() => /topic/i.test(document.body.innerText), { timeout: 10000 }).catch(() => {})
  const h1 = await page.evaluate(() => [...document.querySelectorAll('h1')].map((h) => h.innerText.trim()).join(' / '))
  ok('the page is titled Conversational Intelligence', h1 === 'Conversational Intelligence', h1)
  ok('its menu item is the current one, and the header is still Signal Flow\'s', await page.evaluate(() => document.querySelector('nav[data-nav] a[aria-current="page"]')?.getAttribute('data-label') === 'Conversational Intelligence' && document.querySelector('[data-testid="app-brand"]').innerText.trim() === 'Signal Flow'), await page.evaluate(() => `current=${document.querySelector('nav[data-nav] a[aria-current="page"]')?.getAttribute('data-label')} path=${location.pathname} body=${document.body.innerText.slice(0, 120).replace(/\n/g, ' ')}`))
  ok('the title region has the same signal bars as the other screens', await page.evaluate(() => document.querySelector('main [data-graphic]')?.getAttribute('data-graphic') === 'wave'))
  ok('the content keeps the topic wording', await page.evaluate(() => /topic/i.test(document.body.innerText)))
  ok('the word Pulse appears nowhere on the page', !/\bPulse\b/.test(await text(page)))

  await click(page, 'take-a-tour')
  await page.waitForSelector('[data-testid="start-insights"]', { visible: true, timeout: 5000 })
  const order = await page.evaluate(() => [...document.querySelectorAll('[data-testid^="start-"]')].map((b) => b.getAttribute('data-testid')))
  ok('Take a tour offers the three tours from one screen: Platform Insights, Conversational Intelligence, Projects', order.join('|') === 'start-insights|start-pulse|start-project', order.join('|'))
  ok('the welcome screen is Signal Flow\'s and does not say Pulse', await page.evaluate(() => { const m = document.querySelector('.cds--modal.is-visible'); return /Welcome to Signal Flow/.test(m.innerText) && !/\bPulse\b/.test(m.innerText) && /Conversational Intelligence/.test(m.innerText) }))

  await flip(page, false)
  await page.goto(`${BASE}/projects`, { waitUntil: 'networkidle0' })
  ok('switched off again, the menu item and the tour are gone', !(await navItems(page)).includes('Conversational Intelligence'))
  await click(page, 'take-a-tour')
  await page.waitForSelector('[data-testid="start-insights"]', { visible: true, timeout: 5000 })
  ok('and the welcome screen offers only the other two tours', !(await page.$('[data-testid="start-pulse"]')) && !!(await page.$('[data-testid="start-project"]')))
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
console.log(failed ? `\n${failed} failed` : '\nAll Conversational Intelligence checks passed')
process.exit(failed ? 1 : 0)
