// Starts an in-memory API (no Neon) and the Vite dev server, runs the browser flow, and stops both.
//   npm run e2e            (needs Google Chrome; set CHROME_PATH to use another)
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const TOKEN = 'e2e-token'
const children = []
const start = (cmd, args, env = {}) => {
  const child = spawn(cmd, args, { cwd: root, env: { ...process.env, ...env }, stdio: 'ignore' })
  children.push(child)
  return child
}
const stopAll = () => children.forEach((c) => c.kill('SIGTERM'))
process.on('SIGINT', () => { stopAll(); process.exit(130) })

async function waitFor(url, label, ms = 60_000) {
  const end = Date.now() + ms
  while (Date.now() < end) {
    try { if ((await fetch(url)).ok) return } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 500))
  }
  stopAll()
  throw new Error(`${label} did not start within ${ms / 1000}s`)
}

// CAPTURE_TEST: thumbnails from links start switched off (the flow turns them on for its own section) and use this machine's Chrome.
start('npx', ['tsx', 'server/dev-memory.ts'], { DEV_TOKEN: TOKEN, API_PORT: '8791', CAPTURE_TEST: 'true', SLACK_DEMO: 'true', SALESFORCE_DEMO: 'true', HUBSPOT_DEMO: 'true', CONNECT_DEMO: 'true', CHROME_PATH: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' })
// --bypass-lock: Vite refuses a second dev server for one project folder, so a person's own `npm run dev` would stop this copy from starting. The port is fixed and --strictPort fails loudly if it is taken, so the bypass cannot start the tests against the wrong server.
start('npx', ['vite', '--port', '5197', '--strictPort', '--bypass-lock'], { API_PORT: '8791', VITE_SHOW_ACCESS_CONTROLS: 'true', VITE_NAV_DEFAULT: 'header' }) // the tests lock and unlock editing, so the controls are shown
await waitFor('http://localhost:8791/api/v1/health', 'The API')
await waitFor('http://localhost:5197/', 'The app')

const run = (script, env) => new Promise((resolve) => {
  const child = spawn('node', [script], { cwd: root, env: { ...process.env, ...env }, stdio: 'inherit' })
  child.on('exit', (code) => resolve(code ?? 1))
})

// The main flow, with the access token. Then the sign-in flow, against a second API that has the stand-in sign-in service.
let code = await run('e2e/flow.mjs', { E2E_BASE: 'http://localhost:5197', E2E_API: 'http://localhost:8791', E2E_TOKEN: TOKEN })
console.log('\nWelcome screen and guided tours')
code = (await run('e2e/tour.mjs', { E2E_BASE: 'http://localhost:5197' })) || code
console.log('\nThe app switcher and the four apps')
code = (await run('e2e/apps.mjs', { E2E_BASE: 'http://localhost:5197', E2E_TOKEN: TOKEN, E2E_API: 'http://localhost:8791' })) || code
console.log('\nPulse preview')
code = (await run('e2e/pulse.mjs', { E2E_BASE: 'http://localhost:5197', E2E_TOKEN: TOKEN, E2E_API: 'http://localhost:8791' })) || code
console.log('\nHarmonic preview')
code = (await run('e2e/timbre.mjs', { E2E_BASE: 'http://localhost:5197', E2E_TOKEN: TOKEN, E2E_API: 'http://localhost:8791' })) || code
start('npx', ['tsx', 'server/dev-memory.ts'], { API_PORT: '8792', AUTH_TEST: 'true' })
start('npx', ['vite', '--port', '5199', '--strictPort'], { API_PORT: '8792', VITE_NAV_DEFAULT: 'header' })
await waitFor('http://localhost:8792/api/v1/health', 'The sign-in test API')
await waitFor('http://localhost:5199/', 'The sign-in test app')
console.log('\nSign-in and roles')
code = (await run('e2e/auth.mjs', { E2E_AUTH_BASE: 'http://localhost:5199', E2E_AUTH_API: 'http://localhost:8792' })) || code
stopAll()
process.exit(code)
