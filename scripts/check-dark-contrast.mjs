// Runs the design system's contrast pairs (the pinned pack, vendor/design-rules/pack) against the DARK values: theme.scss with
// src/theme-dark.scss laid over it, the way the browser lays [data-theme='dark'] over :root. The checker reads plain `--at-x: value;` lines
// and keeps the last one, so the dark file simply goes last.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { checkContrast } from '@higherwave/design-rules'
import { readPack } from '@higherwave/design-rules/pack'

const root = join(import.meta.dirname, '..')
const pack = readPack(join(root, 'vendor', 'design-rules', 'pack'))
const light = readFileSync(join(root, 'src', 'theme.scss'), 'utf8')
const dark = readFileSync(join(root, 'src', 'theme-dark.scss'), 'utf8').replace(/@(use|include)[^;]*;/g, '')
const r = checkContrast(`${light}\n${dark}`, pack.tokens, pack.profile)
if (r.ok) console.log(`Dark contrast: ${r.passing} of ${r.total} pairs pass.`)
else console.log(`Dark contrast:\n${r.problems.map((p) => `  ${p}`).join('\n')}`)
for (const k of r.known) console.log(`  known: ${k}`)
process.exit(r.ok ? 0 : 1)
