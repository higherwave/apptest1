// Writes the Harmonic design system repository (higherwave/clean-carbon, its first name) from this app's sources, so the repository is never edited by hand and cannot drift:
//
//   node scripts/clean-carbon-sync.mjs --out ../clean-carbon           write the files (replacing what the script wrote before)
//   node scripts/clean-carbon-sync.mjs --out ../clean-carbon --check   exit 1 when the files there are not what the sources give
//
// Sources: the slot mappings and page patterns of the pinned pack (vendor/design-rules/pack) with their sample data (src/previews/fixtures.ts), the versions in package-lock.json, src/theme.scss, src/theme-dark.scss, src/_repoints.scss and src/tokens.scss (compiled here, and copied as written), the pinned Harmonic version
// (harmonic/version.json and harmonic/theme-map.json), the component list (vendor/design-rules/pack/components.json) and, for starter/, the pinned design rules
// (vendor/design-rules, without its shadcn starter). The output holds no dates and no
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

const banner = (what) => `/* ${what}\n   Written by a script from the Harmonic sources. Do not edit by hand: change the token in Harmonic or in the app, then run the sync. */\n`
// One class per type role (from src/tokens.scss), so a static page can use the same names a React page gets from role().
const ROLES = [...readFileSync(join(root, 'src/tokens.scss'), 'utf8').matchAll(/\$name == '([a-z0-9-]+)'/g)].map((m) => m[1])
const roleCss = sass.compileString(`@use 'tokens' as t;\n${ROLES.map((r) => `.${r} { @include t.role('${r}'); }`).join('\n')}`, { loadPaths: [join(root, 'src')], style: 'expanded', quietDeps: true, logger: sass.Logger.silent }).css
add('tokens/clean-carbon.css', `${banner('Harmonic tokens: light (the default) and dark, then one class per type role. Use var(--at-*) and var(--cds-*) only, never a literal color.')}\n${lightCss}\n${darkCss}\n${roleCss}`)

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
add('tokens/tokens.json', JSON.stringify({ note: 'The --at-* tokens of Harmonic. The --cds-* tokens re-point Carbon at these (see tokens/clean-carbon.css).', light: own(light), dark: own(dark) }, null, 2))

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
  `# Harmonic design system

The Harmonic design system: IBM's Carbon components with a restyled token layer. This repository is written by a script from the design system's sources. **Do not edit it by hand**; changes made here are overwritten.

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
| \`starter/\` | A Vite + React project on the Harmonic design system to build a design in, check it and publish it to Harmonic's Current work (see its README). |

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
      <p class="lede">A small page built only from Harmonic tokens, with made-up content.</p>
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

// -- Starter (Current work, slice 4) ------------------------------------------------
// starter/ is a small Vite + React project on the Harmonic design system that a designer's Claude Code builds in and publishes from: the brief, the tokens and type
// roles, the pinned design rules (the same pack the validator and the MCP server read) and the design-rules command with its publish step. It is
// written here like everything else, so its versions, tokens and rules never drift from the app's.
const S = 'starter'
const pin = (name) => {
  const v = versionOf(name)
  if (!v) throw new Error(`clean-carbon-sync: ${name} is not in package-lock.json`)
  return v
}
add(
  `${S}/package.json`,
  JSON.stringify(
    {
      name: 'clean-carbon-starter',
      private: true,
      version: '0.0.0',
      type: 'module',
      description: 'A page on the Harmonic design system, checked against the design rules and published to Harmonic Current work.',
      scripts: {
        dev: 'vite',
        build: 'vite build',
        check: 'design-rules check',
        'publish:design': 'design-rules check && vite build && node --env-file-if-exists=.env.local node_modules/@higherwave/design-rules-cli/bin.js publish dist --source src',
      },
      dependencies: {
        '@carbon/icons-react': pin('@carbon/icons-react'),
        '@carbon/react': pin('@carbon/react'),
        '@fontsource-variable/inter': pin('@fontsource-variable/inter'),
        react: pin('react'),
        'react-dom': pin('react-dom'),
      },
      devDependencies: {
        '@higherwave/design-rules': 'file:vendor/design-rules/packages/rules',
        '@higherwave/design-rules-cli': 'file:vendor/design-rules/packages/cli',
        '@higherwave/design-rules-mcp': 'file:vendor/design-rules/packages/mcp',
        '@modelcontextprotocol/server': pin('@modelcontextprotocol/server'),
        '@types/react': pin('@types/react'),
        '@types/react-dom': pin('@types/react-dom'),
        '@vitejs/plugin-react': pin('@vitejs/plugin-react'),
        sass: pin('sass'),
        typescript: pin('typescript'),
        vite: pin('vite'),
        zod: pin('zod'),
      },
    },
    null,
    2,
  ),
)
// The pinned rules: the packages and the pack, as the app vendors them (not the shadcn starter, which is another system).
const vendorFiles = (dir) =>
  readdirSync(join(root, dir)).sort().flatMap((name) => {
    const rel = `${dir}/${name}`
    if (rel === 'vendor/design-rules/starters') return []
    return statSync(join(root, rel)).isDirectory() ? vendorFiles(rel) : [rel]
  })
for (const f of vendorFiles('vendor/design-rules')) add(`${S}/${f}`, read(f))
add(
  `${S}/design-rules.config.json`,
  JSON.stringify(
    {
      note: 'Settings for the design-rules command and the design-rules MCP server: the pinned Harmonic pack, and the page source it checks. The token sources in src/scss are left out: they are where the values are written once.',
      pack: 'vendor/design-rules/pack',
      include: ['src'],
      exclude: ['src/scss/theme.scss', 'src/scss/theme-dark.scss', 'src/scss/_repoints.scss', 'src/scss/tokens.scss'],
      restricted: [],
    },
    null,
    2,
  ),
)
add(`${S}/.mcp.json`, JSON.stringify({ mcpServers: { 'design-rules': { command: 'npx', args: ['--no', 'design-rules-mcp'] } } }, null, 2))
add(`${S}/src/scss/theme.scss`, read('src/theme.scss'))
add(`${S}/src/scss/theme-dark.scss`, read('src/theme-dark.scss'))
add(`${S}/src/scss/_repoints.scss`, read('src/_repoints.scss'))
add(`${S}/src/scss/tokens.scss`, read('src/tokens.scss'))
add(`${S}/DESIGN-BRIEF.md`, files['DESIGN-BRIEF.md'])
add(
  `${S}/vite.config.ts`,
  `import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// base './': every file is found relative to the page, so the built folder works wherever Harmonic serves it (each version has its own address).
export default defineConfig({
  base: './',
  plugins: [react()],
  build: { outDir: 'dist', emptyOutDir: true },
})`,
)
add(
  `${S}/tsconfig.json`,
  JSON.stringify({ compilerOptions: { target: 'ES2022', lib: ['ES2022', 'DOM', 'DOM.Iterable'], module: 'ESNext', moduleResolution: 'bundler', jsx: 'react-jsx', strict: true, noEmit: true, skipLibCheck: true, types: ['vite/client'] }, include: ['src'] }, null, 2),
)
add(`${S}/.gitignore`, 'node_modules/\ndist/\n.env\n.env.local\n')
add(
  `${S}/.env.example`,
  `# Copy to .env.local (never committed) and fill in. The publish token is your own: make it in Harmonic, Patterns and prototypes, Current work,
# Publish from Claude Code. HARMONIC_URL is the address you sign in at.
HARMONIC_URL=
HARMONIC_PUBLISH_TOKEN=`,
)
add(
  `${S}/index.html`,
  `<!DOCTYPE html>
<html lang="en" data-theme="light">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Approval chain</title>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/src/main.tsx"></script>
  </body>
</html>`,
)
add(
  `${S}/src/main.tsx`,
  `import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/inter/opsz.css' // Inter, served with the page (a published page cannot load fonts from elsewhere)
import './styles.scss'
import { App } from './App'

// Light or dark follows the viewer's preference. Harmonic's Dark view mode asks for dark this way (the frame's color scheme), so the same page
// can be reviewed in both themes without a switch of its own.
const dark = window.matchMedia('(prefers-color-scheme: dark)')
const follow = () => document.documentElement.setAttribute('data-theme', dark.matches ? 'dark' : 'light')
follow()
dark.addEventListener('change', follow)

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)`,
)
add(
  `${S}/src/styles.scss`,
  `// Carbon's components, then the Harmonic tokens (light, and dark under data-theme="dark"). Carbon's own web fonts are off: the page uses Inter,
// which main.tsx loads with the page.
@use '@carbon/react' with ($css--font-face: false);
@use './scss/theme';
@use './scss/theme-dark';

body {
  margin: 0;
  background: var(--cds-background);
  color: var(--cds-text-primary);
}`,
)
add(
  `${S}/src/App.module.scss`,
  `@use './scss/tokens' as tokens;

// Every size, color and type style is a token or a role: the design rules check this file too.
.page { display: flex; flex-direction: column; gap: var(--at-space-lg); max-inline-size: 64rem; margin: 0 auto; padding: var(--at-space-xl) var(--at-space-lg); }
.head { display: flex; flex-direction: column; gap: var(--at-space-xs); }
.eyebrow { @include tokens.role('eyebrow-sm'); margin: 0; color: var(--at-muted); }
.title { @include tokens.role('heading-1'); margin: 0; color: var(--at-ink); }
.lede { @include tokens.role('reading-md'); margin: 0; color: var(--at-body); }
.actions { display: flex; flex-wrap: wrap; gap: var(--at-space-sm); }`,
)
add(
  `${S}/src/App.tsx`,
  `import { Button, Table, TableBody, TableCell, TableContainer, TableHead, TableHeader, TableRow, Tag } from '@carbon/react'
import styles from './App.module.scss'

// A sample page to start from: replace it with the design. Sample content only (the made-up Anchor CX story), never real names or customers.
const STEPS = [
  { step: 'Design review', approver: 'Priya Natarajan', status: 'Approved' },
  { step: 'Accessibility', approver: 'Marcus Bell', status: 'Waiting' },
  { step: 'Legal', approver: 'Dana Okafor', status: 'Not started' },
] as const
const TAG = { Approved: 'green', Waiting: 'warm-gray', 'Not started': 'gray' } as const

export function App() {
  return (
    <main className={styles.page}>
      <header className={styles.head}>
        <p className={styles.eyebrow}>Anchor CX</p>
        <h1 className={styles.title}>Approval chain</h1>
        <p className={styles.lede}>Who signs off the health score launch, and where each step stands.</p>
      </header>
      <TableContainer>
        <Table size="md" aria-label="Approval steps">
          <TableHead>
            <TableRow>
              <TableHeader>Step</TableHeader>
              <TableHeader>Approver</TableHeader>
              <TableHeader>Status</TableHeader>
            </TableRow>
          </TableHead>
          <TableBody>
            {STEPS.map((s) => (
              <TableRow key={s.step}>
                <TableCell>{s.step}</TableCell>
                <TableCell>{s.approver}</TableCell>
                <TableCell><Tag type={TAG[s.status]} size="sm">{s.status}</Tag></TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableContainer>
      <div className={styles.actions}>
        <Button kind="primary">Send for approval</Button>
        <Button kind="tertiary">Save as draft</Button>
      </div>
    </main>
  )
}`,
)
add(`${S}/src/vite-env.d.ts`, `/// <reference types="vite/client" />\ndeclare module '*.module.scss' {\n  const classes: Record<string, string>\n  export default classes\n}`)
add(
  `${S}/CLAUDE.md`,
  `# Building a design on the Harmonic design system

This project turns a design (from Claude Design or a description) into a page on the Harmonic design system, checks it, and publishes it to Harmonic's Current work,
where the team reviews it. Read \`DESIGN-BRIEF.md\` first; every rule there is checked.

## How to work

1. \`npm install\` once.
2. Before building a page, ask the \`design-rules\` MCP server (\`.mcp.json\`): \`list_page_patterns\` and \`get_page_pattern\` for a whole page,
   \`list_slots\` and \`get_slot\` for the larger blocks, \`search_patterns\` for worked examples. Build from what they give: Carbon components only,
   tokens (\`var(--at-*)\`) and type roles (\`@include tokens.role('name')\` from \`src/scss/tokens.scss\`) only. Say what has no slot.
3. Replace \`src/App.tsx\` and \`src/App.module.scss\` with the design. Sample content only: made-up names, companies and numbers.
4. \`validate_page\` on each file, then \`npm run check\`, until both pass. \`npm run dev\` to look at it, in light and dark: \`src/main.tsx\` follows
   the viewer's light or dark preference (Harmonic's Dark view mode asks for dark the same way), so keep that and use tokens that work in both.
5. Publish: \`npm run publish:design -- --name "<design name>" --note "<what it is>"\`. For the next version of the same design, leave the name
   out: this folder remembers its design in \`harmonic-design.json\` (commit it). A name belongs to one design, so adding a version always stops
   first: ask the person the question it prints, in the conversation, and only when they say yes run it again with the \`--add-version <n>\` it gives.
   Never add \`--add-version\` without their answer. If they say it is a different design, publish with another \`--name\`.
   It needs \`HARMONIC_URL\` and \`HARMONIC_PUBLISH_TOKEN\` in \`.env.local\` (see \`.env.example\`); the token is the designer's own.
6. Report what the publish printed: the address, any personal-data warning (fix it with sample content and publish again), and the check's
   findings. Fix the errors before anyone moves the design to review.

## From a picture (and a prompt)

When the design comes as an image, plus perhaps a few words about it, work from the picture alone and check yourself against it:

1. Look at the picture closely: layout and regions, what each region holds, the order and grouping, colours, type sizes and spacing. Write down what is
   there before you build. Anything that has no slot or component is said, not invented.
2. Build the page as in "How to work": slots and Carbon components, tokens and type roles. Pick the nearest token for each colour, size and space in the
   picture; never copy a value out of it.
3. Run \`npm run dev\`, take a screenshot of the page at the picture's width (a PNG), and run
   \`npx design-rules compare <picture.png> <screenshot.png>\`. It says how close the render is and which regions are furthest from the picture.
4. Correct the furthest regions, screenshot and compare again. Stop at 90% or better, or when what remains is a token choice the design system will
   not bend on (say so); then look at both images yourself, because text, icons and fine spacing are for your eyes, not the comparison.
5. Publish with a note that says it was built from a picture and the prompt, if there was one: \`--note "From a picture: <the prompt>"\`. Never put a
   real person's or company's data from the picture into the page; replace it with sample content.

## Never

- Never write a hex value, an rgb value, a pixel size (other than 0 and 1px), a font name, an inline style or a raw HTML control.
- Never put real customer data, names, emails, phone numbers or keys in a page.
- Never edit \`vendor/design-rules\` or \`src/scss\`: they are written from the design system's sources.
- Never commit \`.env.local\` or print the publish token.`,
)
add(
  `${S}/README.md`,
  `# Harmonic starter

A page on the Harmonic design system (IBM's Carbon ${carbon} with the Harmonic tokens), checked against the design rules and published to Harmonic's Current work.
Written by a script from the design system's sources: do not edit it here; copy the folder and work in the copy.

\`\`\`sh
cp -r starter ~/my-design && cd ~/my-design
npm install
cp .env.example .env.local   # then fill in HARMONIC_URL and your own HARMONIC_PUBLISH_TOKEN
npm run dev                  # look at it
npm run check                # the design rules
npm run publish:design -- --name "Approval chain" --note "First pass"
\`\`\`

\`publish:design\` checks the source, builds the page into \`dist\` and publishes it as you. Harmonic scans it for real data and checks the page in its
browser; both warn and never block. The output prints the design's address in Harmonic. \`CLAUDE.md\` is the same workflow for Claude Code.`,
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
