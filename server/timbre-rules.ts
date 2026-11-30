// Timbre's core rules, pack 1.0: what a rendered prototype is checked against. A rule is a pure function of a "snapshot" (facts a browser read off the page: colors, sizes, names,
// never the words on it), so the same rule gives the same answer in a test, in a check and, in slice 2b, in a dry run over every prototype already checked.
//
// These are the rules every workspace gets and none can switch off (owners add their own, slice 2b). Each carries its reason and its fix, because a rule people cannot understand gets
// worked around. They help find problems that matter for accessibility; passing them is evidence, never a claim that a page is "compliant".
import { contrastRatio } from './timbre-core.js'

export const RULE_PACK = '1.0'
export type Severity = 'error' | 'warning'

export type TextFact = { sel: string; fg: string; bg: string | null; size: number; bold: boolean; family: string }
export type ControlFact = { sel: string; tag: string; kind: 'link' | 'button' | 'field'; named: boolean; w: number; h: number; inline: boolean }
export type Snapshot = {
  page: { lang: boolean; title: boolean; main: boolean; h1: number }
  /** Text on the page with the colors it is drawn in. `bg` is null where the background is a picture or gradient, which cannot be measured. */
  texts: TextFact[]
  /** Every color the page paints with (text, background, border) and how many times. */
  colors: { value: string; uses: number }[]
  /** The first font family of each piece of text and how many times. */
  fonts: { family: string; uses: number }[]
  inlineStyles: number
  images: { total: number; missingAlt: string[] }
  controls: ControlFact[]
  headings: number[]
  /** Things made to act like controls without being one (a div with a click handler or a button role). */
  fakeControls: string[]
  /** True when the page had more than the snapshot keeps, so the counts are a floor. */
  truncated: boolean
}

export type RuleDef = { id: string; title: string; severity: Severity; reason: string; fix: string; appliesTo: string }
export const CORE_RULES: RuleDef[] = [
  { id: 'text-contrast', title: 'Text is readable against its background', severity: 'error', reason: 'Low-contrast text is hard or impossible to read for many people, in bright light, and on poor screens. WCAG asks for 4.5 to 1 (3 to 1 for large text).', fix: 'Use a text and background pair from the design system, which are checked at release.', appliesTo: 'Every piece of text on a plain background' },
  { id: 'image-alt', title: 'Images have a text alternative', severity: 'error', reason: 'A screen reader announces an image with no alternative as its file name, or skips it. An empty alt marks a purely decorative image and is fine.', fix: 'Add alt text that says what the image shows, or alt="" when it is only decoration.', appliesTo: 'Every image' },
  { id: 'control-name', title: 'Links, buttons and fields have a name', severity: 'error', reason: 'A control with no name is announced as just "button" or "edit text", so a person using a screen reader or voice control cannot tell what it does.', fix: 'Give it visible text, a label, or an aria-label that says what it does.', appliesTo: 'Every link, button and field' },
  { id: 'page-language', title: 'The page says what language it is in', severity: 'error', reason: 'Screen readers choose a voice and pronunciation from the page language.', fix: 'Set the lang attribute on the html element, like lang="en".', appliesTo: 'The page' },
  { id: 'off-palette-color', title: 'Colors come from the design system', severity: 'warning', reason: 'A color that is not a design-system color will not follow a brand change, a dark theme or a contrast fix, and it multiplies over time.', fix: 'Use a design-system color token instead of a one-off value.', appliesTo: 'Every color the page paints with' },
  { id: 'off-palette-font', title: 'Text uses the design-system typeface', severity: 'warning', reason: 'A different typeface looks like a different product and will not follow a change to the system font.', fix: 'Use the design-system font family.', appliesTo: 'Every piece of text' },
  { id: 'inline-style', title: 'Styles are not written inline', severity: 'warning', reason: 'A style written on the element bypasses the design system, cannot be themed, and is easy to copy into the next page.', fix: 'Move the style into a class that uses the design-system tokens.', appliesTo: 'Every element' },
  { id: 'real-controls', title: 'Controls are real buttons and links', severity: 'warning', reason: 'A clickable div has no keyboard support, no focus behavior and no role unless each is rebuilt by hand, which is where accessibility is usually lost.', fix: 'Use a button for an action and a link for a destination.', appliesTo: 'Anything clickable' },
  { id: 'target-size', title: 'Controls are large enough to hit', severity: 'warning', reason: 'A small target is hard to tap or click for people with limited dexterity, on touch screens and with a tremor. WCAG 2.2 asks for at least 24 by 24 pixels.', fix: 'Make the control at least 24 by 24 pixels, or leave space around it.', appliesTo: 'Every control that is not a link inside a line of text' },
  { id: 'heading-order', title: 'Headings go in order', severity: 'warning', reason: 'People who move by headings rely on the levels to understand the page. A jump from a heading 2 to a heading 4 hides a level.', fix: 'Do not skip heading levels, and start the page with a heading 1.', appliesTo: 'Every heading' },
  { id: 'page-structure', title: 'The page has a title and a main area', severity: 'warning', reason: 'A title names the page in a tab and to a screen reader; a main landmark lets people skip straight to the content.', fix: 'Add a title element and wrap the page content in a main element.', appliesTo: 'The page' },
]

export type Finding = { rule: string; severity: Severity; count: number; examples: string[] }
export type CheckResult = { findings: Finding[]; errors: number; warnings: number; score: number }

const MAX_EXAMPLES = 5
const LARGE_PX = 24
const LARGE_BOLD_PX = 18.66

const finding = (rule: string, severity: Severity, hits: string[]): Finding | null => (hits.length ? { rule, severity, count: hits.length, examples: [...new Set(hits)].slice(0, MAX_EXAMPLES) } : null)
const firstFamily = (f: string) => f.split(',')[0].trim().replace(/^["']|["']$/g, '').toLowerCase()
const GENERIC_FONT = /^(serif|sans-serif|monospace|cursive|fantasy|system-ui|ui-[a-z-]+|inherit|initial|unset|-apple-system|blinkmacsystemfont)$/

/**
 * Runs the core rules over a snapshot. `palette` is the colors of the workspace's design system (lowercase #rrggbb) and `fontFamily` its typeface; the score is 100 less
 * what each failing rule costs: an error costs 15 and a warning 5, plus a point (two for an error) for each further instance, up to five. It is a way to compare and to watch a page
 * improve, not a grade: the findings are the point.
 */
export function evaluate(snap: Snapshot, palette: string[], fontFamily: string): CheckResult {
  const found: (Finding | null)[] = []
  const allowed = new Set(palette.map((c) => c.toLowerCase()))

  const contrast = snap.texts.flatMap((t) => {
    if (t.bg === null) return []
    const large = t.size >= LARGE_PX || (t.bold && t.size >= LARGE_BOLD_PX)
    const needs = large ? 3 : 4.5
    const ratio = contrastRatio(t.fg, t.bg)
    return ratio < needs ? [`${t.sel}: ${Math.round(ratio * 10) / 10} to 1, needs ${needs}`] : []
  })
  found.push(finding('text-contrast', 'error', contrast))
  found.push(finding('image-alt', 'error', snap.images.missingAlt))
  found.push(finding('control-name', 'error', snap.controls.filter((c) => !c.named).map((c) => c.sel)))
  found.push(snap.page.lang ? null : { rule: 'page-language', severity: 'error', count: 1, examples: ['html'] })

  const offColors = snap.colors.filter((c) => !allowed.has(c.value.toLowerCase()))
  found.push(offColors.length ? { rule: 'off-palette-color', severity: 'warning', count: offColors.length, examples: [...offColors].sort((a, b) => b.uses - a.uses).slice(0, MAX_EXAMPLES).map((c) => `${c.value} (${c.uses} uses)`) } : null)
  const wanted = firstFamily(fontFamily)
  const offFonts = snap.fonts.filter((f) => f.family !== wanted && !GENERIC_FONT.test(f.family))
  found.push(offFonts.length ? { rule: 'off-palette-font', severity: 'warning', count: offFonts.length, examples: offFonts.slice(0, MAX_EXAMPLES).map((f) => `${f.family} (${f.uses} uses)`) } : null)
  found.push(snap.inlineStyles ? { rule: 'inline-style', severity: 'warning', count: snap.inlineStyles, examples: [`${snap.inlineStyles} elements have a style attribute`] } : null)
  found.push(finding('real-controls', 'warning', snap.fakeControls))
  found.push(finding('target-size', 'warning', snap.controls.filter((c) => !c.inline && (c.w < 24 || c.h < 24)).map((c) => `${c.sel}: ${Math.round(c.w)} by ${Math.round(c.h)}`)))

  const jumps: string[] = []
  let prev = 0
  for (const level of snap.headings) {
    if (level > prev + 1) jumps.push(prev === 0 ? `starts at heading ${level}` : `heading ${prev} to heading ${level}`)
    prev = level
  }
  found.push(finding('heading-order', 'warning', jumps))
  const structure = [...(snap.page.title ? [] : ['no title']), ...(snap.page.main ? [] : ['no main area']), ...(snap.page.h1 === 0 ? ['no heading 1'] : [])]
  found.push(finding('page-structure', 'warning', structure))

  const findings = found.filter((f): f is Finding => !!f)
  const cost = findings.reduce((n, f) => n + (f.severity === 'error' ? 15 + Math.min(f.count - 1, 5) * 2 : 5 + Math.min(f.count - 1, 5)), 0)
  return {
    findings,
    errors: findings.filter((f) => f.severity === 'error').length,
    warnings: findings.filter((f) => f.severity === 'warning').length,
    score: Math.max(0, 100 - cost),
  }
}
