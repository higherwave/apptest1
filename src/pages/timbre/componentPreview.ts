// Component previews: one component at a time, drawn with the draft's values in an isolated frame, wide enough to show it properly.
// A frame may run its own small script (a sortable header, a selectable row) because it has no access to Timbre: it is sandboxed without same-origin, and every value in it is cleaned or fixed sample text.
import { themeCss } from './previewDocument'

// What each component reads from the design system, shown beside its preview so a change to one of these is understood.
export const COMPONENT_TOKENS: Record<string, string[]> = {
  table: ['border', 'muted', 'muted-foreground', 'accent', 'accent-foreground', 'primary', 'ring', 'spacing-base', 'density', 'font-size-base'],
  button: ['primary', 'primary-foreground', 'secondary', 'secondary-foreground', 'destructive', 'destructive-foreground', 'ring', 'radius', 'density'],
  input: ['input-border', 'background', 'foreground', 'ring', 'radius', 'density'],
  card: ['border', 'radius', 'spacing-base', 'density'],
  tabs: ['border', 'primary', 'muted-foreground', 'density'],
  toast: ['foreground', 'background', 'radius'],
}

const ACCOUNTS = [
  { name: 'Acme Dental', score: 82, arr: 48000, owner: 'Sam', renews: '2027-02-14', note: 'Expanded to a second clinic in November. Champion: office manager.' },
  { name: 'Brightside Pediatric Dental and Orthodontics Group of Northern Oregon', score: 47, arr: 126000, owner: 'Alex', renews: '2027-01-09', note: 'Scheduling complaints doubled this month. Renewal call booked for Dec 14.' },
  { name: 'Cedar Family Clinic', score: 91, arr: 33000, owner: 'Sam', renews: '2027-03-22', note: 'Asked about the reminders feature twice. Good reference candidate.' },
  { name: 'Delta Eye Care', score: 64, arr: 72000, owner: 'Priya', renews: '2027-01-30', note: 'Usage steady. Waiting on a new practice manager to start.' },
  { name: 'Eastside Physical Therapy', score: 38, arr: 54000, owner: 'Alex', renews: '2026-12-28', note: 'Two support tickets about billing exports are still open.' },
  { name: 'Fairview Women’s Health', score: 76, arr: 98000, owner: 'Priya', renews: '2027-02-02', note: 'Interested in the patient portal add-on.' },
]

export type TableVariant = 'flat' | 'expandable' | 'checkbox'
export const TABLE_VARIANTS: { id: TableVariant; label: string; note: string }[] = [
  { id: 'flat', label: 'Flat', note: 'Rows of data, sortable by column. A row can be selected for a detail view.' },
  { id: 'expandable', label: 'Expandable', note: 'Each row opens to show more about it without leaving the page. The toggle is a button with an expanded state that is announced.' },
  { id: 'checkbox', label: 'Checkbox column', note: 'A checkbox on each row and a select-all in the header (mixed when only some are chosen). Choosing rows shows a bar of actions for the whole selection.' },
]
export const COMPONENT_VARIANTS: Record<string, { id: string; label: string; note: string }[]> = { table: TABLE_VARIANTS }

const tableBody = (variant: string) => `
<section id="bar-wrap">
  <div class="toolbar row" role="group" aria-label="Show a state">
    <button class="btn outline" data-mode="data" aria-pressed="true">With data</button>
    <button class="btn outline" data-mode="loading" aria-pressed="false">Loading</button>
    <button class="btn outline" data-mode="empty" aria-pressed="false">Empty</button>
  </div>
</section>
${variant === 'checkbox' ? `<section id="selbar" class="selbar" hidden><span id="selcount" aria-live="polite"></span><button class="btn secondary" data-act="export">Export</button><button class="btn outline" data-act="clear">Clear selection</button></section>` : ''}
<section>
  <table id="t" aria-label="Accounts renewing this quarter">
    <caption>Accounts renewing this quarter</caption>
    <thead><tr>
      ${variant === 'checkbox' ? '<th scope="col" class="lead"><input type="checkbox" id="all" aria-label="Select all accounts"></th>' : ''}${variant === 'expandable' ? '<th scope="col" class="lead"><span class="vh">Details</span></th>' : ''}
      <th scope="col" aria-sort="none"><button class="sort" data-key="name">Account</button></th>
      <th scope="col" aria-sort="none"><button class="sort" data-key="score">Health score</button></th>
      <th scope="col" aria-sort="none"><button class="sort" data-key="arr">ARR</button></th>
      <th scope="col" aria-sort="none"><button class="sort" data-key="owner">Owner</button></th>
      <th scope="col" aria-sort="none"><button class="sort" data-key="renews">Renews</button></th>
    </tr></thead>
    <tbody id="b"></tbody>
  </table>
  <p id="note" class="muted"></p>
</section>`

const TABLE_CSS = `
caption{text-align:start;font-weight:600;padding-block-end:var(--cap,8px)}
.toolbar .btn[aria-pressed=true]{background:var(--accent);color:var(--accent-foreground);border-color:var(--primary)}
button.sort{all:unset;cursor:pointer;font-weight:600;color:var(--muted-foreground)}
button.sort:focus-visible,.btn:focus-visible,tr:focus-visible,button.tog:focus-visible,input[type=checkbox]:focus-visible{outline:2px solid var(--ring);outline-offset:2px}
th[aria-sort=ascending] button.sort::after{content:" ▲";font-size:.75em}
th[aria-sort=descending] button.sort::after{content:" ▼";font-size:.75em}
th[aria-sort=ascending] button.sort,th[aria-sort=descending] button.sort{color:var(--foreground)}
tbody tr.main:hover td{background:var(--muted)}
tbody tr[aria-selected=true] td{background:var(--accent);color:var(--accent-foreground)}
td.num,th.num{text-align:end;font-variant-numeric:tabular-nums}
th.lead,td.lead{inline-size:1%;white-space:nowrap}
input[type=checkbox]{accent-color:var(--primary);inline-size:1.1em;block-size:1.1em;margin:0}
button.tog{all:unset;cursor:pointer;display:inline-block;inline-size:1.5em;text-align:center;color:var(--muted-foreground);transition:transform .12s}
button.tog[aria-expanded=true]{transform:rotate(90deg);color:var(--foreground)}
tr.detail td{background:var(--muted);color:var(--foreground);border-bottom:1px solid var(--border)}
.selbar{display:flex;align-items:center;gap:12px;background:var(--accent);color:var(--accent-foreground);border-radius:8px;padding:8px 14px}
.selbar[hidden]{display:none}
.vh{position:absolute;inline-size:1px;block-size:1px;overflow:hidden;clip:rect(0 0 0 0)}
.bar{display:block;height:.9em;border-radius:4px;background:var(--muted)}
.state{padding:24px;text-align:center;border:1px dashed var(--border);border-radius:8px;color:var(--muted-foreground)}
`

const tableScript = (variant: string) => `
const variant = ${JSON.stringify(variant)};
const rows = ${JSON.stringify(ACCOUNTS)};
const body = document.getElementById('b'), note = document.getElementById('note');
const heads = [...document.querySelectorAll('thead th[aria-sort]')];
const cols = 5 + (variant === 'flat' ? 0 : 1);
let sort = { key: null, dir: 1 }, mode = 'data', selected = new Set(), open = new Set();
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const money = (n) => '$' + n.toLocaleString('en-US');
const ids = new Map(rows.map((r, i) => [r.name, 'r' + i]));
function lead(r) {
  if (variant === 'checkbox') return '<td class="lead"><input type="checkbox" data-pick="' + esc(r.name) + '" aria-label="Select ' + esc(r.name) + '"' + (selected.has(r.name) ? ' checked' : '') + '></td>';
  if (variant === 'expandable') return '<td class="lead"><button class="tog" data-tog="' + esc(r.name) + '" aria-expanded="' + open.has(r.name) + '" aria-controls="' + ids.get(r.name) + '" aria-label="Details for ' + esc(r.name) + '">▶</button></td>';
  return '';
}
function draw() {
  heads.forEach((h) => { const k = h.querySelector('button').dataset.key; h.setAttribute('aria-sort', sort.key === k ? (sort.dir === 1 ? 'ascending' : 'descending') : 'none'); if (k === 'score' || k === 'arr') h.classList.add('num'); });
  const all = document.getElementById('all'), bar = document.getElementById('selbar');
  if (all) { all.checked = mode === 'data' && selected.size === rows.length; all.indeterminate = selected.size > 0 && selected.size < rows.length; all.disabled = mode !== 'data'; }
  if (bar) { bar.hidden = selected.size === 0 || mode !== 'data'; document.getElementById('selcount').textContent = selected.size + ' selected'; }
  if (mode === 'loading') { body.innerHTML = [0,1,2,3].map(() => '<tr>' + (variant === 'flat' ? '' : '<td class="lead"></td>') + [60,20,30,25,30].map((w) => '<td><span class="bar" style="width:' + w + '%"></span></td>').join('') + '</tr>').join(''); note.textContent = 'Loading accounts…'; return; }
  if (mode === 'empty') { body.innerHTML = '<tr><td colspan="' + cols + '"><div class="state">No accounts renew this quarter.</div></td></tr>'; note.textContent = ''; return; }
  const list = [...rows]; if (sort.key) list.sort((a, b) => (a[sort.key] > b[sort.key] ? 1 : a[sort.key] < b[sort.key] ? -1 : 0) * sort.dir);
  body.innerHTML = list.map((r) => '<tr class="main"' + (variant === 'flat' ? ' tabindex="0"' : '') + ' data-n="' + esc(r.name) + '" aria-selected="' + selected.has(r.name) + '">' + lead(r) + '<td>' + esc(r.name) + '</td><td class="num">' + r.score + '</td><td class="num">' + money(r.arr) + '</td><td>' + esc(r.owner) + '</td><td>' + r.renews + '</td></tr>'
    + (variant === 'expandable' && open.has(r.name) ? '<tr class="detail" id="' + ids.get(r.name) + '"><td></td><td colspan="5"><strong>Notes.</strong> ' + esc(r.note) + '</td></tr>' : '')).join('');
  note.textContent = variant === 'flat' ? (selected.size ? selected.size + ' selected' : 'Select a row with a click or Enter.') : '';
}
const toggleSel = (n) => { selected.has(n) ? selected.delete(n) : selected.add(n); };
document.addEventListener('click', (e) => {
  const s = e.target.closest('button.sort'); if (s) { const k = s.dataset.key; sort = { key: k, dir: sort.key === k ? -sort.dir : 1 }; draw(); return; }
  const m = e.target.closest('[data-mode]'); if (m) { mode = m.dataset.mode; document.querySelectorAll('[data-mode]').forEach((b) => b.setAttribute('aria-pressed', String(b === m))); draw(); return; }
  const t = e.target.closest('[data-tog]'); if (t) { const n = t.dataset.tog; open.has(n) ? open.delete(n) : open.add(n); draw(); const again = document.querySelector('[data-tog="' + n.replace(/"/g, '\\\\"') + '"]'); again && again.focus(); return; }
  const a = e.target.closest('[data-act]'); if (a) { if (a.dataset.act === 'clear') { selected.clear(); draw(); } return; }
  if (variant === 'flat') { const r = e.target.closest('tbody tr[data-n]'); if (r) { toggleSel(r.dataset.n); draw(); } }
});
document.addEventListener('change', (e) => {
  if (e.target.id === 'all') { e.target.checked ? rows.forEach((r) => selected.add(r.name)) : selected.clear(); draw(); return; }
  const p = e.target.closest('[data-pick]'); if (p) { toggleSel(p.dataset.pick); draw(); const again = [...document.querySelectorAll('[data-pick]')].find((x) => x.dataset.pick === p.dataset.pick); again && again.focus(); }
});
document.addEventListener('keydown', (e) => { if (variant !== 'flat') return; const r = e.target.closest && e.target.closest('tbody tr[data-n]'); if (r && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); const n = r.dataset.n; toggleSel(n); draw(); const again = [...body.querySelectorAll('tr[data-n]')].find((x) => x.dataset.n === n); again && again.focus(); } });
draw();
`

const BODIES: Record<string, string> = {
  button: `<section class="row"><button class="btn primary">Save</button><button class="btn secondary">Cancel</button><button class="btn outline">Export</button><button class="btn destructive">Delete</button><button class="btn primary focus">Focused</button></section>`,
  input: `<section><label for="n">Account name</label><input id="n" class="field" value="Anchor Health"><p class="muted">The name customers see.</p></section>`,
  card: `<section class="card"><h3>Renewal workspace</h3><p class="muted">Eleven accounts renew this quarter.</p><div class="accent">Selected: Acme Dental</div></section>`,
  tabs: `<section><div class="tabs"><span class="tab on">Overview</span><span class="tab">Activity</span><span class="tab">Contacts</span></div></section>`,
  toast: `<section><div class="toast">Changes saved</div></section>`,
}

/** Whether a component has a drawn preview yet. */
export const hasComponentPreview = (id: string) => id in BODIES || id === 'table'

const SIZER = `const post=()=>parent.postMessage({timbre:'height',h:document.documentElement.scrollHeight},'*');new ResizeObserver(post).observe(document.body);addEventListener('load',post);post();`

export function componentDocument(id: string, values: Record<string, string>, variant = 'flat'): string {
  const extra = id === 'table' ? TABLE_CSS : ''
  const script = (id === 'table' ? tableScript(variant) : '') + SIZER
  const body = id === 'table' ? tableBody(variant) : (BODIES[id] ?? '')
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Preview</title><style>${themeCss(values)}${extra}</style></head><body><main>${body}</main><script>${script}</script></body></html>`
}
