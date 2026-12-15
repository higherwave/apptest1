// Part of check:all. Proves the Clean Carbon sync still builds from the sources and writes the same files twice (so a repeat changes nothing), and, when the
// published repository is checked out next to this one (../clean-carbon, or the folder in CLEAN_CARBON_DIR), that it is in step with the sources.
// A run on CI has no such folder, so it checks the build only; run this on your own machine before pushing a token change, then
// `node scripts/clean-carbon-sync.mjs --out ../clean-carbon` and commit the result there.
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const root = resolve(import.meta.dirname, '..')
const sync = (...a) => spawnSync(process.execPath, [join(root, 'scripts', 'clean-carbon-sync.mjs'), ...a], { encoding: 'utf8' })
const tmp = mkdtempSync(join(tmpdir(), 'clean-carbon-'))
const fail = (msg) => { rmSync(tmp, { recursive: true, force: true }); console.error(`check:clean-carbon: ${msg}`); process.exit(1) }

try {
  const first = sync('--out', tmp)
  if (first.status !== 0) fail(`the sync does not run:\n${first.stderr}`)
  const again = sync('--out', tmp, '--check')
  if (again.status !== 0) fail(`a second run gives different files:\n${again.stderr}`)
  const published = resolve(process.env.CLEAN_CARBON_DIR ?? join(root, '..', 'clean-carbon'))
  if (existsSync(join(published, '.clean-carbon-files'))) {
    const against = sync('--out', published, '--check')
    if (against.status !== 0) fail(against.stderr)
    console.log('check:clean-carbon: builds, repeats and the published repository is in step')
  } else console.log('check:clean-carbon: builds and repeats (no published copy here to compare)')
} finally {
  rmSync(tmp, { recursive: true, force: true })
}
