// A dialog that confirms something destructive is an alert dialog (Harmonic's confirm dialog): every Carbon Modal with `danger` has `alert`,
// with the same condition. Run with: npm run test:api
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const src = fileURLToPath(new URL('../src', import.meta.url))
const files = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(join(dir, e.name)) : e.name.endsWith('.tsx') ? [join(dir, e.name)] : []))

// The opening tag of each Modal: up to the first ">" outside braces.
function modals(code) {
  return [...code.matchAll(/<(?:Composed)?Modal\b/g)].map(({ index }) => {
    let depth = 0
    let end = index + 1
    for (; end < code.length; end++) {
      if (code[end] === '{') depth++
      else if (code[end] === '}') depth--
      else if (code[end] === '>' && depth === 0) break
    }
    return { tag: code.slice(index, end), line: code.slice(0, index).split('\n').length }
  })
}

const prop = (tag, name) => tag.match(new RegExp(`\\s${name}(=\\{([^}]*)\\})?(?=\\s|$|/)`))

test('every destructive dialog is an alert dialog', () => {
  const missing = []
  let found = 0
  for (const file of files(src)) {
    for (const { tag, line } of modals(readFileSync(file, 'utf8'))) {
      const danger = prop(tag, 'danger')
      if (!danger) continue
      found++
      const alert = prop(tag, 'alert')
      // A bare `alert` is always right; a conditional one must follow the same condition as `danger`.
      if (!alert || (alert[2] !== undefined && alert[2] !== danger[2])) missing.push(`${file.slice(src.length + 1)}:${line}`)
    }
  }
  assert.ok(found > 10, `the search finds the dialogs (${found})`)
  assert.deepEqual(missing, [])
})
