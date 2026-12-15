// Every tag's text on its background must reach 4.5:1, in light and in dark. The tag colours are --cds-tag-color-X and --cds-tag-background-X, re-pointed in
// src/_repoints.scss at palette tokens (and at rgb() text colours that are deliberately not registry colours, so the registry's contrast pairs cannot see them).
// This resolves each pair through theme.scss, _repoints.scss and (for dark) theme-dark.scss, the way the browser would, and measures it.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const root = join(import.meta.dirname, '..')
const read = (f) => readFileSync(join(root, 'src', f), 'utf8')
const lines = (text) => [...text.matchAll(/(--[a-z0-9-]+)\s*:\s*([^;]+);/gi)].map((m) => [m[1], m[2].replace(/\/\/.*$/, '').trim()])
const table = (...files) => { const t = {}; for (const f of files) for (const [k, v] of lines(read(f))) t[k] = v; return t }

const resolve = (t, v, depth = 0) => {
  const m = v.match(/^var\((--[a-z0-9-]+)\)$/i)
  if (!m || depth > 8) return v
  return t[m[1]] === undefined ? v : resolve(t, t[m[1]], depth + 1)
}
const rgb = (v) => {
  const hex = v.match(/^#([0-9a-f]{6})$/i)
  if (hex) return [0, 2, 4].map((i) => parseInt(hex[1].slice(i, i + 2), 16))
  const f = v.match(/^rgb\(\s*(\d+)[ ,]+(\d+)[ ,]+(\d+)\s*\)$/i)
  return f ? [+f[1], +f[2], +f[3]] : null
}
const lum = ([r, g, b]) => { const c = [r, g, b].map((x) => x / 255).map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2] }
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)]; return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05) }

let bad = 0, count = 0
for (const [mode, t] of [['light', table('theme.scss', '_repoints.scss')], ['dark', table('theme.scss', '_repoints.scss', 'theme-dark.scss')]]) {
  for (const name of Object.keys(t).filter((k) => k.startsWith('--cds-tag-color-'))) {
    const kind = name.slice('--cds-tag-color-'.length)
    const text = rgb(resolve(t, t[name]))
    const back = rgb(resolve(t, t[`--cds-tag-background-${kind}`] ?? ''))
    if (!text || !back) { console.log(`tag ${kind} (${mode}): could not resolve ${t[name]} on ${t[`--cds-tag-background-${kind}`]}`); bad++; continue }
    count++
    const r = ratio(text, back)
    if (r < 4.5) { console.log(`tag ${kind} (${mode}): ${r.toFixed(2)}:1, under 4.5:1`); bad++ }
  }
}
console.log(bad ? `Tag contrast: ${bad} problem(s).` : `Tag contrast: ${count} pairs pass (light and dark).`)
process.exit(bad ? 1 : 0)
