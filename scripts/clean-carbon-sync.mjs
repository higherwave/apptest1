// Writes the Clean Carbon design system repository from this app's sources, so the repository is never edited by hand and cannot drift:
//
//   node scripts/clean-carbon-sync.mjs --out ../clean-carbon           write the files (replacing what the script wrote before)
//   node scripts/clean-carbon-sync.mjs --out ../clean-carbon --check   exit 1 when the files there are not what the sources give
//
// Sources: the slot mappings and page patterns of the pinned pack (vendor/design-rules/pack) with their sample data (src/previews/fixtures.ts), the versions in package-lock.json, src/theme.scss, src/theme-dark.scss, src/_repoints.scss and src/tokens.scss (compiled here, and copied as written), the pinned Harmonic version
// (harmonic/version.json and harmonic/theme-map.json) and the component list (vendor/design-rules/pack/components.json). The output holds no dates and no
// commit ids, so running it twice with the same sources gives the same files and a repeat changes nothing.
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import * as sass from 'sass'
import { STARTER_PATTERNS } from '@higherwave/design-rules'
import { tsImport } from 'tsx/esm/api'

const root = resolve(import.meta.dirname, '..')
const args = process.argv.slice(2)
const out = args.includes('--out') ? resolve(args[args.indexOf('--out') + 1]) : ''
const check = args.includes('--check')
if (!out) {
  console.error('clean-carbon-sync: give the folder with --out <folder>')
  process.exit(1)
}

const read = (p) => readFileSync(join(root, p), 'utf8')
const sha = (text) => createHash('sha256').update(text).digest('hex').slice(0, 12)

// Everything the script owns, as { path: text }. Files outside this list (a LICENSE, a .git folder, a .gitignore) are never touched.
const files = {}
const add = (path, text) => { files[path] = text.endsWith('\n') ? text : `${text}\n` }

// -- Sources ------------------------------------------------------------------
const version = JSON.parse(read('harmonic/version.json'))
const compile = (file) => sass.compile(join(root, file), { loadPaths: [join(root, 'node_modules')], style: 'expanded', quietDeps: true, logger: sass.Logger.silent }).css
const lightCss = compile('src/theme.scss')
const darkCss = compile('src/theme-dark.scss')

const banner = (what) => `/* ${what}\n   Written by a script from the Clean Carbon sources. Do not edit by hand: change the token in Harmonic or in the app, then run the sync. */\n`
// One class per type role (from src/tokens.scss), so a static page can use the same names a React page gets from role().
const ROLES = [...readFileSync(join(root, 'src/tokens.scss'), 'utf8').matchAll(/\$name == '([a-z0-9-]+)'/g)].map((m) => m[1])
const roleCss = sass.compileString(`@use 'tokens' as t;\n${ROLES.map((r) => `.${r} { @include t.role('${r}'); }`).join('\n')}`, { loadPaths: [join(root, 'src')], style: 'expanded', quietDeps: true, logger: sass.Logger.silent }).css
add('tokens/clean-carbon.css', `${banner('Clean Carbon tokens: light (the default) and dark, then one class per type role. Use var(--at-*) and var(--cds-*) only, never a literal color.')}\n${lightCss}\n${darkCss}\n${roleCss}`)

// A plain list of the custom properties, light and dark, so a tool can read names and values without parsing CSS.
const properties = (css, selector) => {
  const found = {}
  for (const block of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (!selector.test(block[1])) continue
    for (const m of block[2].matchAll(/(--[a-z0-9-]+)\s*:\s*([^;]+);/gi)) found[m[1]] = m[2].trim()
  }
  return found
}
const light = properties(lightCss, /:root,\s*\[data-theme=['"]?light['"]?\]/)
const dark = properties(darkCss, /:root\[data-theme=['"]?dark['"]?\]/)
const own = (o) => Object.fromEntries(Object.entries(o).filter(([k]) => k.startsWith('--at-')))
add('tokens/tokens.json', JSON.stringify({ note: 'The --at-* tokens of Clean Carbon. The --cds-* tokens re-point Carbon at these (see tokens/clean-carbon.css).', light: own(light), dark: own(dark) }, null, 2))

add('harmonic/version.json', JSON.stringify(version, null, 2))
add('harmonic/theme-map.json', read('harmonic/theme-map.json').trimEnd())
add('scss/theme.scss', read('src/theme.scss'))
add('scss/theme-dark.scss', read('src/theme-dark.scss'))
add('scss/_repoints.scss', read('src/_repoints.scss'))
add('scss/tokens.scss', read('src/tokens.scss'))
add('rules/components.json', read('vendor/design-rules/pack/components.json').trimEnd())

// Slots (the organisms: a table with bulk actions, a filter rail, a detail panel...) and page patterns (whole pages built from slots), each with the sample data the
// previews draw, so a design tool sees the same content the checked previews show. Sample data is the made-up Anchor CX story, never real data.
const { FIXTURES, PAGE_DATA } = await tsImport('../src/previews/fixtures.ts', import.meta.url)
const jsonIn = (dir) => readdirSync(join(root, dir)).filter((f) => f.endsWith('.json')).sort()
const slotCount = []
for (const f of jsonIn('vendor/design-rules/pack/mappings')) {
  const mapping = JSON.parse(read(`vendor/design-rules/pack/mappings/${f}`))
  add(`slots/${f}`, JSON.stringify({ ...mapping, sample: FIXTURES[mapping.slot] ?? null }, null, 2))
  slotCount.push(mapping.slot)
}
const patternCount = []
for (const pattern of [...STARTER_PATTERNS].sort((a, b) => a.id.localeCompare(b.id))) {
  add(`page-patterns/${pattern.id}.json`, JSON.stringify({ ...pattern, sampleData: PAGE_DATA[pattern.id] ?? null }, null, 2))
  patternCount.push(pattern.id)
}
// Reference patterns: worked examples (with code) of pages the app already has, from the pack the validator and the MCP search read.
const referenceCount = []
for (const f of jsonIn('vendor/design-rules/pack/patterns')) {
  const pattern = JSON.parse(read(`vendor/design-rules/pack/patterns/${f}`))
  add(`reference-patterns/${f}`, JSON.stringify(pattern, null, 2))
  referenceCount.push(pattern.id)
}

// The versions the app really runs, from the lock file, so a tool builds with the same components (nothing guessed).
const lock = JSON.parse(read('package-lock.json')).packages
const versionOf = (name) => lock[`node_modules/${name}`]?.version ?? null
add('versions.json', JSON.stringify(Object.fromEntries(['@carbon/react', '@carbon/styles', '@carbon/icons-react', '@fontsource-variable/inter', 'react', 'react-dom', 'sass'].map((n) => [n, versionOf(n)])), null, 2))
const carbon = versionOf('@carbon/react')

// -- Words ----------------------------------------------------------------------
add(
  'DESIGN-BRIEF.md',
  `# Brief for AI design tools

Read this before drawing anything. Everything you make is checked against these rules afterward, and anything that breaks them has to be redone.

## Rules

1. **Tokens only.** Take every color, space, radius and type style from \`tokens/clean-carbon.css\`. Never write a hex value, an rgb value or a font name in a page.
2. **No inline styles.** No \`style\` attributes. Style with classes and the tokens.
3. **Carbon components only.** Build with the components in \`rules/components.json\` (from \`@carbon/react\`, version ${carbon}). If nothing fits, say what is missing rather than inventing a component. The app's own components are not part of this system.
4. **Sample content only.** Use made-up names, companies and numbers. Never real customer data.
5. **Semantic structure.** One \`h1\` per page, headings in order, landmarks (\`header\`, \`nav\`, \`main\`), a \`lang\` on the page, and a visible label on every control.
6. **Both themes.** Light is the default; dark is \`data-theme="dark"\` on the page. A page must read correctly in both, and at tablet width (744 to 1024 px).
7. **Sentence case** for every label and heading.
8. **No raw pixel sizes.** Only \`0\` and \`1px\` (a hairline) may be written in pixels. Spacing and radius come from the \`--at-space-*\` and \`--at-radius-*\` tokens. Sizes that are not spacing (a sidebar width, a column width, an icon box) are written in \`rem\` or set with flex, grid or a percentage. No numeric \`z-index\`: use the \`--at-z-*\` layers. Never set \`font-size\`, \`line-height\`, \`letter-spacing\` or \`font-family\` by hand.
9. **Type comes from named roles.** Every piece of text uses one role from \`scss/tokens.scss\` (\`heading-1\`, \`heading-section\`, \`label-md\`, \`reading-md\`, \`body-md\`, \`eyebrow-sm\`, \`caption\`, \`meta\` and the others listed there). In a static page use the class of the same name; in React use \`@include role('name')\` in the component's stylesheet. If no role fits, say so rather than inventing a size.
10. **Start from slots and page patterns.** \`slots/\` holds the larger building blocks (tables, filter rail, detail panel, empty state and more) and \`page-patterns/\` whole pages built from them, each with sample content. Pick the nearest one before composing anything yourself, and say which you used.

## Where things are

- \`tokens/clean-carbon.css\`: the compiled tokens, light and dark. \`tokens/tokens.json\`: the same as a list.
- \`scss/\`: the sources of those tokens, including the type roles in \`scss/tokens.scss\`.
- \`harmonic/\`: the released design system version these tokens follow.
- \`slots/\`: ${slotCount.length} slots, each with the Carbon components that fill it, its rules and sample content.
- \`page-patterns/\`: ${patternCount.length} page patterns built from slots, with sample data.
- \`reference-patterns/\`: ${referenceCount.length} worked examples with code, from pages the app already has.
- \`versions.json\`: the exact versions of Carbon, React and the font that the app runs. Build with these.
- \`examples/\`: a small static page that shows the tokens and the page structure. It is plain HTML so it needs no build; in React, use the Carbon components from rule 3 for the same elements.
`,
)

add(
  'README.md',
  `# Clean Carbon

The Clean Carbon design system: Carbon's components with a restyled token layer. This repository is written by a script from the design system's sources. **Do not edit it by hand**; changes made here are overwritten.

- Follows Harmonic design system **version ${version.version}** (core release ${version.coreRelease}).
- Source stamp: \`${sha(lightCss + darkCss + JSON.stringify(version))}\`.

## What is here

| Path | What it holds |
| --- | --- |
| \`DESIGN-BRIEF.md\` | The rules an AI design tool follows. Read first. |
| \`tokens/clean-carbon.css\` | The compiled tokens, light and dark. |
| \`tokens/tokens.json\` | The same tokens as a list. |
| \`scss/\` | The token sources and type roles. |
| \`harmonic/\` | The pinned Harmonic version and the map from its tokens to these. |
| \`rules/components.json\` | The Carbon components a page may use. |
| \`slots/\` | ${slotCount.length} slots (the larger blocks), with sample content. |
| \`page-patterns/\` | ${patternCount.length} page patterns, with sample data. |
| \`reference-patterns/\` | ${referenceCount.length} worked examples with code. |
| \`versions.json\` | The exact package versions (Carbon ${carbon}). |
| \`examples/\` | A small example page. |

## Use

Import Carbon, then the tokens:

\`\`\`css
@import '@carbon/react';
@import './tokens/clean-carbon.css';
\`\`\`

Light is the default. Set \`data-theme="dark"\` on the root element for dark mode.
`,
)

add(
  'examples/index.html',
  `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Example: project overview</title>
    <link rel="stylesheet" href="../tokens/clean-carbon.css" />
    <link rel="stylesheet" href="example.css" />
  </head>
  <body>
    <header class="bar">
      <span class="brand">Sample app</span>
      <nav aria-label="Main">
        <a href="#overview" aria-current="page">Overview</a>
        <a href="#tasks">Tasks</a>
      </nav>
    </header>
    <main id="overview">
      <h1>Project overview</h1>
      <p class="lede">A small page built only from Clean Carbon tokens, with made-up content.</p>
      <section class="cards" aria-labelledby="summary">
        <h2 id="summary">Summary</h2>
        <article class="card">
          <h3>Open tasks</h3>
          <p class="figure">12</p>
        </article>
        <article class="card">
          <h3>Due this week</h3>
          <p class="figure">4</p>
        </article>
      </section>
      <section aria-labelledby="tasks">
        <h2 id="tasks">Tasks</h2>
        <table>
          <caption class="visually-hidden">Open tasks</caption>
          <thead>
            <tr><th scope="col">Task</th><th scope="col">Owner</th><th scope="col">Status</th></tr>
          </thead>
          <tbody>
            <tr><td>Draft the onboarding checklist</td><td>Sample Person A</td><td><span class="tag">In progress</span></td></tr>
            <tr><td>Review the pricing page</td><td>Sample Person B</td><td><span class="tag">Not started</span></td></tr>
          </tbody>
        </table>
        <p><a class="button" href="#tasks">Add task</a></p>
      </section>
    </main>
  </body>
</html>
`,
)

add(
  'examples/example.css',
  `/* The example page's layout. Only tokens from ../tokens/clean-carbon.css: no hex values, no font names. */
body { margin: 0; background: var(--at-page); color: var(--at-ink); font-family: var(--at-font-text); }
.bar { display: flex; align-items: center; gap: var(--at-space-lg); padding: var(--at-space-sm) var(--at-space-lg); background: var(--at-canvas); border-bottom: 1px solid var(--at-hairline); }
.brand { font-weight: 600; }
nav { display: flex; gap: var(--at-space-md); }
a { color: var(--at-link); text-decoration: none; }
a:hover { text-decoration: underline; }
main { max-width: 64rem; margin: 0 auto; padding: var(--at-space-xl) var(--at-space-lg); }
h1, h2, h3 { margin: 0 0 var(--at-space-xs); }
.lede { color: var(--at-muted); margin: 0 0 var(--at-space-xl); }
.cards { display: grid; grid-template-columns: repeat(2, 1fr); gap: var(--at-space-md); margin-bottom: var(--at-space-xl); }
.cards h2 { grid-column: 1 / -1; }
.card { background: var(--at-canvas); border: 1px solid var(--at-hairline); border-radius: var(--at-radius-md); padding: var(--at-space-md); }
.figure { font-size: 2rem; margin: 0; }
table { width: 100%; border-collapse: collapse; background: var(--at-canvas); border-radius: var(--at-radius-md); }
th, td { text-align: left; padding: var(--at-space-sm) var(--at-space-md); border-bottom: 1px solid var(--at-hairline); }
.tag { background: var(--at-surface-strong); border-radius: var(--at-radius-sm); padding: var(--at-space-xxs) var(--at-space-xs); }
.button { display: inline-block; margin-top: var(--at-space-md); background: var(--at-primary); color: var(--at-on-primary); border-radius: var(--at-radius-sm); padding: var(--at-space-xs) var(--at-space-md); }
.button:hover { background: var(--at-primary-active); text-decoration: none; }
.visually-hidden { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); }
`,
)

// -- Write or check ---------------------------------------------------------------
const MANIFEST = '.clean-carbon-files'
const listing = `${Object.keys(files).sort().join('\n')}\n`

if (check) {
  const problems = []
  for (const [path, text] of Object.entries(files)) {
    const full = join(out, path)
    if (!existsSync(full)) problems.push(`missing: ${path}`)
    else if (readFileSync(full, 'utf8') !== text) problems.push(`out of step: ${path}`)
  }
  if (problems.length) {
    console.error(`clean-carbon-sync: ${out} is not what the sources give:\n  ${problems.join('\n  ')}\nRun: node scripts/clean-carbon-sync.mjs --out ${out}`)
    process.exit(1)
  }
  console.log(`clean-carbon-sync: ${Object.keys(files).length} files are in step`)
} else {
  // Remove what an earlier run wrote and this one no longer does, then write everything.
  const manifest = join(out, MANIFEST)
  if (existsSync(manifest)) for (const old of readFileSync(manifest, 'utf8').split('\n').filter(Boolean)) if (!(old in files)) rmSync(join(out, old), { force: true })
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(out, path)), { recursive: true })
    writeFileSync(join(out, path), text)
  }
  writeFileSync(manifest, listing)
  console.log(`clean-carbon-sync: wrote ${Object.keys(files).length} files to ${out}`)
}
