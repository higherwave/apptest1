// The live preview: a small document of sample components drawn with a team's draft values, shown in an isolated frame (srcdoc), so changing a token never restyles Harmonic itself.
// The values come from the server, which has already checked them (a hex color, a font name, a number in range); they are still cleaned here, because this string becomes a page.
const UNIT = 'px'
const px = (n: number) => `${Math.round(n * 100) / 100}${UNIT}`
const clean = (v: string | undefined, fallback: string) => (v && /^[A-Za-z0-9 #,'"._-]{1,120}$/.test(v) ? v : fallback)
const num = (v: string | undefined, fallback: number) => {
  const n = Number(String(v ?? '').replace(UNIT, ''))
  return Number.isFinite(n) ? n : fallback
}
const DENSITY: Record<string, number> = { compact: 0.75, comfortable: 1, spacious: 1.3 }

/** The sizes a theme's values come to, for components drawn beside the shared sample CSS. */
export function metrics(values: Record<string, string>) {
  const base = num(values['font-size-base'], 16)
  const space = num(values['spacing-base'], 4)
  const d = DENSITY[values.density] ?? 1
  return { base, space, radius: num(values.radius, 8), pad: space * 2 * d, d, px }
}

/** The theme's CSS for a frame: the draft's values as variables, and the sample components drawn from them. Shared by the token preview and the component previews. */
export function themeCss(values: Record<string, string>): string {
  const v = (k: string) => clean(values[k], 'inherit')
  const base = num(values['font-size-base'], 16)
  const ratio = num(values['type-scale'], 1.2)
  const space = num(values['spacing-base'], 4)
  const radius = num(values.radius, 8)
  const d = DENSITY[values.density] ?? 1
  const pad = space * 2 * d
  const colors = ['background', 'foreground', 'primary', 'primary-foreground', 'secondary', 'secondary-foreground', 'muted', 'muted-foreground', 'accent', 'accent-foreground', 'destructive', 'destructive-foreground', 'border', 'input-border', 'ring']
  const vars = colors.map((c) => `--${c}:${v(c)};`).join('')
  return `
:root{${vars}}
*{box-sizing:border-box}
body{margin:0;background:var(--background);color:var(--foreground);font-family:${clean(values['font-sans'], 'sans-serif')};font-size:${px(base)};line-height:1.5}
main{display:flex;flex-direction:column;gap:${px(space * 5)};padding:${px(space * 5)}}
h1,h2,h3,p{margin:0}
h1{font-size:${px(base * ratio ** 3)};line-height:1.2}
h2{font-size:${px(base * ratio ** 2)};line-height:1.25}
h3{font-size:${px(base * ratio)};line-height:1.3}
.muted{color:var(--muted-foreground)}
.row{display:flex;flex-wrap:wrap;align-items:center;gap:${px(space * 3)}}
.btn{font:inherit;font-weight:600;border:1px solid transparent;border-radius:${px(radius)};padding:${px(pad)} ${px(pad * 2)};cursor:default}
.primary{background:var(--primary);color:var(--primary-foreground)}
.secondary{background:var(--secondary);color:var(--secondary-foreground)}
.destructive{background:var(--destructive);color:var(--destructive-foreground)}
.outline{background:var(--background);color:var(--foreground);border-color:var(--input-border)}
.focus{outline:2px solid var(--ring);outline-offset:2px}
label{display:block;font-weight:600;margin-bottom:${px(space)}}
.field{width:100%;max-width:20rem;font:inherit;color:var(--foreground);background:var(--background);border:1px solid var(--input-border);border-radius:${px(radius)};padding:${px(pad)} ${px(pad * 1.5)}}
.card{border:1px solid var(--border);border-radius:${px(radius * 1.5)};padding:${px(space * 5 * d)};display:flex;flex-direction:column;gap:${px(space * 2)}}
.tabs{display:flex;gap:${px(space)};border-bottom:1px solid var(--border)}
.tab{padding:${px(pad)} ${px(pad * 1.5)};color:var(--muted-foreground)}
.tab.on{color:var(--foreground);border-bottom:2px solid var(--primary);font-weight:600}
table{border-collapse:collapse;width:100%}
th,td{text-align:start;padding:${px(pad)} ${px(pad * 1.5)};border-bottom:1px solid var(--border)}
th{color:var(--muted-foreground);font-weight:600}
tr.stripe td{background:var(--muted)}
.accent{background:var(--accent);color:var(--accent-foreground);border-radius:${px(radius)};padding:${px(pad)} ${px(pad * 1.5)}}
.toast{display:flex;align-items:center;gap:${px(space * 3)};background:var(--foreground);color:var(--background);border-radius:${px(radius)};padding:${px(pad * 1.25)} ${px(pad * 2)};width:fit-content}
`
}

export function previewDocument(values: Record<string, string>): string {
  const css = themeCss(values)
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Preview</title><style>${css}</style></head><body><main>
<section><h1>Account health</h1><p class="muted">Every customer, scored from what they do.</p></section>
<section><h2>Next steps</h2><h3>Review the accounts that dropped this week</h3><p>Body text sits on the page background at the base size.</p><p class="muted">Supporting text is quieter but stays readable.</p></section>
<section class="row"><button class="btn primary">Save</button><button class="btn secondary">Cancel</button><button class="btn outline">Export</button><button class="btn destructive">Delete</button><button class="btn primary focus">Focused</button></section>
<section><label for="n">Account name</label><input id="n" class="field" value="Anchor Health" readonly><p class="muted">The name customers see.</p></section>
<section class="card"><h3>Renewal workspace</h3><p class="muted">Eleven accounts renew this quarter.</p><div class="accent">Selected: Acme Dental</div></section>
<section><div class="tabs"><span class="tab on">Overview</span><span class="tab">Activity</span><span class="tab">Contacts</span></div></section>
<section><table><thead><tr><th>Account</th><th>Score</th><th>Owner</th></tr></thead><tbody><tr><td>Acme Dental</td><td>82</td><td>Sam</td></tr><tr class="stripe"><td>Brightside</td><td>47</td><td>Alex</td></tr><tr><td>Cobalt Labs</td><td>91</td><td>Dana</td></tr></tbody></table></section>
<section><div class="toast">Changes saved</div></section>
</main></body></html>`
}
