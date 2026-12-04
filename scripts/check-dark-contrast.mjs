// Runs the design system's contrast pairs (vendor/design-rules) against the DARK values: theme.scss with src/theme-dark.scss laid over it,
// the way the browser lays [data-theme='dark'] over :root. The vendored checker reads plain `--at-x: value;` lines and keeps the last one, so the dark file simply goes last.
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'

const light = readFileSync('src/theme.scss', 'utf8')
const dark = readFileSync('src/theme-dark.scss', 'utf8').replace(/@(use|include)[^;]*;/g, '')
const dir = mkdtempSync(join(tmpdir(), 'dark-contrast-'))
const merged = join(dir, 'theme.scss')
writeFileSync(merged, `${light}\n${dark}`)
const r = spawnSync('node', ['vendor/design-rules/check-contrast.mjs', merged, 'vendor/design-rules/tokens.json'], { encoding: 'utf8' })
process.stdout.write(r.stdout.replace('Contrast:', 'Dark contrast:'))
process.stderr.write(r.stderr)
process.exit(r.status ?? 1)
