// Harmonic's core design system, release 1.0: the tokens and components every team starts from, and the three tiers that say how far a team may change each one.
//
// This is the contract, not a library: names that mean something (primary, destructive, radius), each with a tier.
//   free     a team changes it as it likes (brand color, fonts, corner radius, density)
//   bounded  a team may change it only within a range we set (the scales); a release that changes one needs the larger approval, which arrives with slice 3
//   locked   ours alone (a component's structure, its keyboard and focus behavior, its accessibility attributes); never overridden
// A team's design system is this release plus an override layer stored as the difference. Everything here is pure, so tests drive it with no database.

export const CORE_RELEASE = '1.0'
export type Tier = 'free' | 'bounded' | 'locked'
export type ValueType = 'color' | 'font' | 'length' | 'number' | 'enum'

export type CoreItem = {
  id: string
  kind: 'token' | 'component'
  category: string
  name: string
  tier: Tier
  description: string
  /** Tokens only. */
  type?: ValueType
  default?: string
  /** Bounded numbers, and the range a length may take. */
  min?: number
  max?: number
  unit?: string
  options?: string[]
  /** Components only: what a component always has, so the lock has something to say. */
  locks?: string
  /** Colour tokens of the page only: Harmonic's value in the dark theme. A team's own dark value is stored as an override named `dark:<id>`. */
  darkDefault?: string
}

const color = (id: string, name: string, def: string, description: string): CoreItem => ({ id, kind: 'token', category: 'Color', name, tier: 'free', type: 'color', default: def, description })
export const DATA_VIZ = 'Data visualization'
const chart = (id: string, name: string, def: string, description: string): CoreItem => ({ ...color(id, name, def, description), category: DATA_VIZ })

export const CORE_ITEMS: CoreItem[] = [
  color('background', 'Background', '#ffffff', 'The page behind everything.'),
  color('foreground', 'Foreground', '#0f172a', 'Body text on the background.'),
  color('primary', 'Primary', '#2563eb', 'The main action color.'),
  color('primary-foreground', 'Primary foreground', '#ffffff', 'Text and icons on the primary color.'),
  color('secondary', 'Secondary', '#f1f5f9', 'Quieter surfaces and secondary actions.'),
  color('secondary-foreground', 'Secondary foreground', '#0f172a', 'Text on secondary surfaces.'),
  color('muted', 'Muted', '#f1f5f9', 'Subtle areas such as table stripes.'),
  color('muted-foreground', 'Muted foreground', '#475569', 'Supporting text on the background.'),
  color('accent', 'Accent', '#f1f5f9', 'Hover and selected states.'),
  color('accent-foreground', 'Accent foreground', '#0f172a', 'Text on hover and selected states.'),
  color('destructive', 'Destructive', '#dc2626', 'Delete and error actions.'),
  color('destructive-foreground', 'Destructive foreground', '#ffffff', 'Text on destructive actions.'),
  color('border', 'Border', '#e2e8f0', 'Dividers and outlines.'),
  color('input-border', 'Input border', '#7d8ba0', 'The outline of a field, checkbox, radio or switch track: it must show against the page.'),
  color('ring', 'Focus ring', '#2563eb', 'The visible focus outline.'),
  color('link', 'Link', '#2563eb', 'Text links. Link text is read at 4.5 to 1 against the background; a filled button only needs 3 to 1. A design system with no link color is read with its Primary here.'),
  // Data visualization: series in order, two scales and status. Checked together by checkChartColours (@higherwave/design-rules); the defaults are Carbon's.
  chart('chart-1', 'Series 1', '#6929c4', 'The first series in every chart. Series take chart-1 to chart-8 in order, never cycled.'),
  chart('chart-2', 'Series 2', '#1192e8', 'The second series.'),
  chart('chart-3', 'Series 3', '#005d5d', 'The third series.'),
  chart('chart-4', 'Series 4', '#9f1853', 'The fourth series.'),
  chart('chart-5', 'Series 5', '#fa4d56', 'The fifth series.'),
  chart('chart-6', 'Series 6', '#570408', 'The sixth series.'),
  chart('chart-7', 'Series 7', '#198038', 'The seventh series.'),
  chart('chart-8', 'Series 8', '#002d9c', 'The eighth series; more series fold into "Other".'),
  chart('chart-sequential-low', 'Sequential low', '#d0e2ff', 'The low end of a magnitude scale, such as a heatmap.'),
  chart('chart-sequential-high', 'Sequential high', '#002d9c', 'The high end of a magnitude scale.'),
  chart('chart-diverging-negative', 'Diverging negative', '#da1e28', 'Below the baseline in a diverging scale.'),
  chart('chart-diverging-neutral', 'Diverging midpoint', '#e0e0e0', 'The grey middle of a diverging scale.'),
  chart('chart-diverging-positive', 'Diverging positive', '#0072c3', 'Above the baseline in a diverging scale.'),
  chart('status-good', 'Status good', '#198038', 'Good status, always with an icon and a label.'),
  chart('status-warning', 'Status warning', '#f1c21b', 'Warning status, always with an icon and a label.'),
  chart('status-bad', 'Status bad', '#da1e28', 'Bad or critical status, always with an icon and a label.'),
  { id: 'font-sans', kind: 'token', category: 'Type', name: 'Font family', tier: 'free', type: 'font', default: 'Inter, system-ui, sans-serif', description: 'The typeface for all text.' },
  { id: 'radius', kind: 'token', category: 'Shape', name: 'Corner radius', tier: 'free', type: 'length', default: '8px', min: 0, max: 16, unit: 'px', description: 'How rounded buttons, fields and cards are.' },
  { id: 'density', kind: 'token', category: 'Spacing', name: 'Density', tier: 'free', type: 'enum', default: 'comfortable', options: ['compact', 'comfortable', 'spacious'], description: 'How much room components take.' },
  { id: 'font-size-base', kind: 'token', category: 'Type', name: 'Base text size', tier: 'bounded', type: 'number', default: '16', min: 14, max: 18, unit: 'px', description: 'The size every other text size is built from.' },
  { id: 'type-scale', kind: 'token', category: 'Type', name: 'Type scale ratio', tier: 'bounded', type: 'number', default: '1.2', min: 1.1, max: 1.333, description: 'How much larger each heading level is than the one below.' },
  { id: 'spacing-base', kind: 'token', category: 'Spacing', name: 'Spacing unit', tier: 'bounded', type: 'number', default: '4', min: 3, max: 6, unit: 'px', description: 'The unit all spacing is a multiple of.' },
]

// The dark theme (2026-12-24). Each page colour has a dark value beside its light one; the chart and status colours have none yet (one set serves both). A team's own dark value is stored as an
// override named `dark:<id>`, so drafts, versions, diffs and approvals carry it with no new storage. Every pair in CONTRAST_PAIRS is checked in both themes.
const DARK_DEFAULTS: Record<string, string> = {
  background: '#0f172a', foreground: '#f8fafc', primary: '#60a5fa', 'primary-foreground': '#0f172a', secondary: '#1e293b', 'secondary-foreground': '#f8fafc',
  muted: '#1e293b', 'muted-foreground': '#94a3b8', accent: '#1e293b', 'accent-foreground': '#f8fafc', destructive: '#f87171', 'destructive-foreground': '#0f172a',
  border: '#334155', 'input-border': '#64748b', ring: '#60a5fa', link: '#93c5fd',
}
for (const i of CORE_ITEMS) if (DARK_DEFAULTS[i.id]) i.darkDefault = DARK_DEFAULTS[i.id]
export const DARK_PREFIX = 'dark:'
export const darkId = (id: string) => DARK_PREFIX + id
export const isDarkId = (id: string) => id.startsWith(DARK_PREFIX)
export const DARK_ITEMS: CoreItem[] = CORE_ITEMS.filter((i) => i.darkDefault !== undefined)
/** The item an override key is about: `dark:primary` is Primary's dark value. */
export const baseItemOf = (id: string): CoreItem | undefined => itemById(isDarkId(id) ? id.slice(DARK_PREFIX.length) : id)
/** What an override key goes back to when cleared: the core value (light) or Harmonic's dark value. */
export const defaultOf = (id: string): string | undefined => (isDarkId(id) ? baseItemOf(id)?.darkDefault : itemById(id)?.default)

const component = (id: string, name: string, description: string, locks: string): CoreItem => ({ id, kind: 'component', category: 'Components', name, tier: 'locked', description, locks })
export const CORE_COMPONENTS: CoreItem[] = [
  component('button', 'Button', 'Starts an action.', 'Keyboard activation with Enter and Space, a visible focus ring, and a disabled state that is announced.'),
  component('input', 'Input', 'A single-line text field.', 'A label that is always associated, an error message tied to the field, and a visible focus ring.'),
  component('select', 'Select', 'Chooses one option from a list.', 'Arrow-key navigation, type-ahead, and the selected option announced.'),
  component('checkbox', 'Checkbox', 'Turns one option on or off.', 'Space toggles it, with a label and a checked, unchecked and mixed state that is announced.'),
  component('radio', 'Radio group', 'Chooses one of a few options.', 'Arrow keys move and select, and the group has a label.'),
  component('switch', 'Switch', 'Turns a setting on or off at once.', 'Space toggles it, the state is announced, and it has a label.'),
  component('dialog', 'Dialog', 'Asks for attention before the page continues.', 'Focus moves in and is trapped, Escape closes it, and focus returns to what opened it.'),
  component('tabs', 'Tabs', 'Switches between related panels.', 'Arrow keys move between tabs, and each panel is tied to its tab.'),
  component('table', 'Table', 'Rows and columns of data.', 'Real header cells, a caption or label, and sortable columns announced.'),
  component('title-region', 'Title region', 'The band at the top of a page: its title, a line about it, and optionally the tabs that split the page.', 'One page heading per page, tabs that follow the tab keyboard pattern, and a title that is the first thing a screen reader reaches.'),
  component('banner', 'Banner', 'A message that stays on the page until it is dealt with, for the whole page or for one item.', 'Announced when it appears, a dismiss control only when dismissing is safe, and meaning never carried by color alone.'),
  component('highlight-panel', 'Highlight panel', 'A summary that brings the numbers and the one thing to do next to the top of a page.', 'A heading, figures that name what they measure, and an action that reads on its own.'),
  component('card', 'Card', 'A contained group of related content.', 'A heading inside it, and any whole-card link has one clear name.'),
  component('toast', 'Toast', 'A short message that disappears.', 'Announced politely, never the only way to learn something, and long enough to read.'),
  component('tooltip', 'Tooltip', 'A short hint on hover or focus.', 'Opens on focus as well as hover, closes with Escape, and holds nothing a person must have.'),
]

export const ALL_ITEMS: CoreItem[] = [...CORE_ITEMS, ...CORE_COMPONENTS]
export const itemById = (id: string): CoreItem | undefined => ALL_ITEMS.find((i) => i.id === id)

/** The color pairs that must be readable together, and the contrast each needs (WCAG AA for text: 4.5 to 1). */
export const CONTRAST_PAIRS: { text: string; on: string; label: string; needs: number }[] = [
  { text: 'foreground', on: 'background', label: 'Body text on the background', needs: 4.5 },
  { text: 'muted-foreground', on: 'background', label: 'Supporting text on the background', needs: 4.5 },
  { text: 'primary-foreground', on: 'primary', label: 'Text on a primary button', needs: 4.5 },
  { text: 'secondary-foreground', on: 'secondary', label: 'Text on a secondary surface', needs: 4.5 },
  { text: 'accent-foreground', on: 'accent', label: 'Text on a hover or selected state', needs: 4.5 },
  { text: 'destructive-foreground', on: 'destructive', label: 'Text on a destructive button', needs: 4.5 },
  { text: 'muted-foreground', on: 'muted', label: 'Supporting text on a muted area', needs: 4.5 },
  { text: 'destructive', on: 'background', label: 'Error text on the background', needs: 4.5 },
  { text: 'link', on: 'background', label: 'Link text on the background', needs: 4.5 },
  // Non-text parts that must still be seen (WCAG 1.4.11: 3 to 1), each against the colour next to it: the page. A field's border is what shows where
  // the field is (fields are drawn on the page, so the page is the colour beside the border), the primary colour fills a checked box, radio or switch,
  // and the focus ring shows where the keyboard is.
  { text: 'input-border', on: 'background', label: 'A field\'s border against the page', needs: 3 },
  { text: 'primary', on: 'background', label: 'A checked box, radio or switch against the page', needs: 3 },
  { text: 'ring', on: 'background', label: 'The focus ring against the page', needs: 3 },
]

export type Overrides = Record<string, string>

const HEX = /^#([0-9a-f]{6})$/i
const FONT = /^[A-Za-z0-9 ,'"\-._]{1,120}$/

export type OverrideCheck = { ok: true; value: string } | { ok: false; reason: string }

/** Whether this is an allowed value for the item, with the value tidied (colors lowercase). Tier decides first: a locked item has no value to set. */
export function checkOverride(id: string, raw: string): OverrideCheck {
  if (isDarkId(id)) {
    const base = baseItemOf(id)
    if (!base?.darkDefault) return { ok: false, reason: 'That item has no dark value.' }
    return HEX.test(raw.trim()) ? { ok: true, value: raw.trim().toLowerCase() } : { ok: false, reason: 'Enter a color as six hexadecimal digits, like #60a5fa.' }
  }
  const item = itemById(id)
  if (!item) return { ok: false, reason: 'That is not an item in the design system.' }
  if (item.tier === 'locked' || item.kind === 'component') return { ok: false, reason: `${item.name} is locked: its structure and behavior are controlled by Harmonic.` }
  const v = raw.trim()
  switch (item.type) {
    case 'color':
      return HEX.test(v) ? { ok: true, value: v.toLowerCase() } : { ok: false, reason: 'Enter a color as six hexadecimal digits, like #2563eb.' }
    case 'font':
      return FONT.test(v) ? { ok: true, value: v } : { ok: false, reason: 'Enter a font family name, like Inter or Georgia, serif.' }
    case 'enum':
      return item.options?.includes(v) ? { ok: true, value: v } : { ok: false, reason: `Choose one of: ${item.options?.join(', ')}.` }
    case 'length':
    case 'number': {
      const n = Number(v.replace(/px$/i, ''))
      if (!Number.isFinite(n)) return { ok: false, reason: 'Enter a number.' }
      if (item.min !== undefined && n < item.min) return { ok: false, reason: `${item.name} cannot be below ${item.min}${item.unit ?? ''}.` }
      if (item.max !== undefined && n > item.max) return { ok: false, reason: `${item.name} cannot be above ${item.max}${item.unit ?? ''}.` }
      return { ok: true, value: item.type === 'length' ? `${n}px` : String(n) }
    }
  }
  return { ok: false, reason: 'Not a value Harmonic can set.' }
}

/** The values in force: the core defaults with a team's overrides laid over them. Unknown or locked entries in `overrides` are ignored. */
export function resolve(overrides: Overrides): Record<string, string> {
  const out: Record<string, string> = {}
  for (const i of CORE_ITEMS) if (i.default !== undefined) out[i.id] = i.default
  for (const [id, value] of Object.entries(overrides)) {
    const item = itemById(id)
    if (item && item.kind === 'token' && item.tier !== 'locked') out[id] = value
  }
  return out
}

/** The colours in force in the dark theme: Harmonic's dark values with a team's `dark:` overrides laid over them. */
export function resolveDark(overrides: Overrides): Record<string, string> {
  const out: Record<string, string> = {}
  for (const i of DARK_ITEMS) out[i.id] = overrides[darkId(i.id)] ?? i.darkDefault!
  return out
}

const channel = (c: number) => {
  const s = c / 255
  return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
}
const luminance = (hex: string) => {
  const m = HEX.exec(hex)
  if (!m) return 0
  const n = parseInt(m[1], 16)
  return 0.2126 * channel((n >> 16) & 255) + 0.7152 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255)
}
/** WCAG contrast ratio between two colors, 1 to 21. */
export function contrastRatio(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

export type ContrastResult = { text: string; on: string; label: string; needs: number; ratio: number; pass: boolean; mode: 'light' | 'dark' }
export function contrastReport(values: Record<string, string>, mode: 'light' | 'dark' = 'light'): ContrastResult[] {
  return CONTRAST_PAIRS.map((p) => {
    const ratio = Math.round(contrastRatio(values[p.text], values[p.on]) * 100) / 100
    return { ...p, label: mode === 'dark' ? `${p.label} (dark theme)` : p.label, ratio, pass: ratio >= p.needs, mode }
  })
}
/** Every pair, in the light theme and then in the dark one. */
export const contrastReportBoth = (overrides: Overrides): ContrastResult[] => [...contrastReport(resolve(overrides)), ...contrastReport(resolveDark(overrides), 'dark')]

export type Change = { id: string; name: string; tier: Tier; from: string; to: string }
/** What differs between two override layers, as the values in force (so a removed override shows as going back to the core default). */
export function diffOverrides(a: Overrides, b: Overrides): Change[] {
  const [ra, rb] = [resolve(a), resolve(b)]
  const out: Change[] = []
  for (const i of CORE_ITEMS) if (ra[i.id] !== rb[i.id]) out.push({ id: i.id, name: i.name, tier: i.tier, from: ra[i.id], to: rb[i.id] })
  const [da, db] = [resolveDark(a), resolveDark(b)]
  for (const i of DARK_ITEMS) if (da[i.id] !== db[i.id]) out.push({ id: darkId(i.id), name: `${i.name} (dark theme)`, tier: i.tier, from: da[i.id], to: db[i.id] })
  return out
}

/** Items in this layer that are not free: a release that holds one needs the larger approval (slice 3), so slice 1 does not release it. */
export const needsApproval = (overrides: Overrides): CoreItem[] => Object.keys(overrides).map(itemById).filter((i): i is CoreItem => !!i && i.tier !== 'free')
