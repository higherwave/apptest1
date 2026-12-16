// Builds the preview host for Vercel's Build Output API: one Node function that answers every path. The app's server files it needs
// (server/current-work-serve.ts, -store.ts, -links.ts) are bundled in, with the packages from this folder, so nothing of the rest of the
// app is installed or deployed here.
import { build } from 'esbuild'
import { mkdir, rm, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const here = dirname(fileURLToPath(import.meta.url))
const out = join(here, '.vercel/output')
const fn = join(out, 'functions/index.func')
await rm(out, { recursive: true, force: true })
await mkdir(fn, { recursive: true })
await build({
  entryPoints: [join(here, 'src/index.ts')],
  outfile: join(fn, 'index.mjs'),
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  // Packages resolve from this folder's node_modules even when imported from ../server.
  nodePaths: [join(here, 'node_modules')],
  // pg's optional native driver is never used.
  external: ['pg-native'],
  // Some bundled packages still call require(); give the ES module one.
  banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" },
  logLevel: 'warning',
})
await writeFile(join(fn, '.vc-config.json'), JSON.stringify({ runtime: 'nodejs22.x', handler: 'index.mjs', launcherType: 'Nodejs', regions: ['pdx1'], maxDuration: 10 }, null, 2))
await writeFile(join(fn, 'package.json'), JSON.stringify({ type: 'module' }))
// Every path goes to the function; it decides what is served.
await writeFile(join(out, 'config.json'), JSON.stringify({ version: 3, routes: [{ src: '/(.*)', dest: '/index' }] }, null, 2))
console.log('preview host built')
