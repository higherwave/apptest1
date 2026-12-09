// Component previews: one component at a time, drawn with the draft's values in an isolated frame, wide enough to show it properly.
// A frame may run its own small script (a sortable header, a selectable row) because it has no access to Harmonic: it is sandboxed without same-origin, and every value in it is cleaned or fixed sample text.
import { metrics, themeCss } from './previewDocument'

// What each component reads from the design system, shown beside its preview so a change to one of these is understood.
export const COMPONENT_TOKENS: Record<string, string[]> = {
  table: ['border', 'muted', 'muted-foreground', 'accent', 'accent-foreground', 'primary', 'ring', 'spacing-base', 'density', 'font-size-base'],
  button: ['primary', 'primary-foreground', 'secondary', 'secondary-foreground', 'destructive', 'destructive-foreground', 'ring', 'radius', 'density'],
  input: ['input-border', 'background', 'foreground', 'ring', 'radius', 'density'],
  card: ['border', 'radius', 'spacing-base', 'density'],
  tabs: ['border', 'primary', 'muted-foreground', 'density'],
  toast: ['foreground', 'background', 'radius'],
  'title-region': ['primary', 'primary-foreground', 'border', 'muted-foreground', 'font-size-base', 'type-scale', 'spacing-base', 'density'],
  banner: ['accent', 'accent-foreground', 'primary', 'destructive', 'destructive-foreground', 'border', 'radius', 'density'],
  'highlight-panel': ['accent', 'accent-foreground', 'primary', 'muted-foreground', 'border', 'radius', 'type-scale', 'density'],
  select: ['background', 'input-border', 'ring', 'accent', 'accent-foreground', 'radius', 'density'],
  checkbox: ['primary', 'primary-foreground', 'input-border', 'ring', 'radius'],
  radio: ['primary', 'input-border', 'ring', 'spacing-base'],
  switch: ['primary', 'muted', 'border', 'ring'],
  dialog: ['background', 'foreground', 'muted', 'border', 'radius', 'primary', 'destructive', 'spacing-base'],
  tooltip: ['foreground', 'background', 'ring', 'radius', 'font-size-base'],
}

// States a component is shown in, chosen above its preview (the first is shown at first).
export const COMPONENT_STATES: Record<string, { id: string; label: string }[]> = {
  table: [{ id: 'data', label: 'With data' }, { id: 'loading', label: 'Loading' }, { id: 'empty', label: 'Empty' }],
  button: [{ id: 'default', label: 'Default' }, { id: 'focused', label: 'Focused' }, { id: 'disabled', label: 'Disabled' }],
  input: [{ id: 'default', label: 'Default' }, { id: 'focused', label: 'Focused' }, { id: 'error', label: 'Error' }],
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
export const COMPONENT_VARIANTS: Record<string, { id: string; label: string; note: string }[]> = {
  table: TABLE_VARIANTS,
  'title-region': [
    { id: 'plain', label: 'Without tabs', note: 'The title and one line about the page. Used when the page is a single view.' },
    { id: 'tabs', label: 'With tabs', note: 'The tabs sit in the region, under the title, and split the page into views. Arrow keys move between them.' },
  ],
  card: [
    { id: 'plain', label: 'Plain', note: 'A contained group of related content with a heading.' },
    { id: 'link', label: 'Whole-card link', note: 'The whole card opens something, and it has one clear name. Hover and keyboard focus both show it.' },
    { id: 'status', label: 'With status', note: 'A tag says where the item stands. The tag always carries words, never color alone.' },
    { id: 'action', label: 'With actions', note: 'A footer holds the actions that apply to this card only; the primary one is first.' },
    { id: 'choice', label: 'Choice (recommendation)', note: 'Cards a person picks from: default, hover and selected look different, and choosing again returns to default.' },
  ],
  banner: [
    { id: 'static', label: 'Static', note: 'Spans the page and says something about the whole page. It stays until it is dealt with.' },
    { id: 'contextual', label: 'Contextual', note: 'Sits inside the item it is about, next to what it describes, with the action that fixes it.' },
  ],
  button: [
    { id: 'primary', label: 'Primary', note: 'The main action on a view. One per view.' },
    { id: 'secondary', label: 'Secondary', note: 'Supporting actions next to a primary button.' },
    { id: 'destructive', label: 'Destructive', note: 'Actions that delete data or cannot be undone.' },
  ],
  dialog: [
    { id: 'confirm', label: 'Confirm', note: 'Asks the person to confirm an action.' },
    { id: 'destructive', label: 'Destructive', note: 'Confirms an action that deletes data.' },
  ],
  toast: [
    { id: 'neutral', label: 'Neutral', note: 'Confirms an action finished.' },
    { id: 'destructive', label: 'Destructive', note: 'Reports that an action failed.' },
  ],
  'highlight-panel': [
    { id: 'figures', label: 'Figures', note: 'The numbers that matter first, each named so it reads without the chart.' },
    { id: 'next', label: 'With the next step', note: 'The same figures with the one thing to do next, as a single clear action.' },
  ],
}

const tableBody = (variant: string) => `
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
  <p id="note" class="muted" aria-live="polite"></p>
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

const tableScript = (variant: string, state: string) => `
const variant = ${JSON.stringify(variant)};
const rows = ${JSON.stringify(ACCOUNTS)};
const body = document.getElementById('b'), note = document.getElementById('note');
const heads = [...document.querySelectorAll('thead th[aria-sort]')];
const cols = 5 + (variant === 'flat' ? 0 : 1);
let sort = { key: null, dir: 1 }, mode = ${JSON.stringify(state)}, selected = new Set(), open = new Set();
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

const tag = (t: string, cls = '') => `<span class="tag ${cls}">${t}</span>`
const cardsBody = (v: string) => {
  if (v === 'link') return `<section class="cards"><a class="card link" href="#a"><h3>Renewal workspace</h3><p class="muted">Eleven accounts renew this quarter.</p></a><a class="card link" href="#b"><h3>Onboarding</h3><p class="muted">Four clinics are mid-setup.</p></a></section>`
  if (v === 'status') return `<section class="cards"><div class="card"><div class="row between"><h3>Acme Dental</h3>${tag('On track', 'ok')}</div><p class="muted">Score 82. Renews Feb 14.</p></div><div class="card"><div class="row between"><h3>Eastside Physical Therapy</h3>${tag('At risk', 'risk')}</div><p class="muted">Score 38. Renews Dec 28.</p></div></section>`
  if (v === 'action') return `<section class="cards"><div class="card"><h3>Brightside Pediatric Dental</h3><p class="muted">Scheduling complaints doubled this month.</p><div class="row foot"><button class="btn primary">Open the account</button><button class="btn outline">Snooze</button></div></div></section>`
  if (v === 'choice') return `<section class="cards three" id="choices"><button class="card choice" aria-pressed="false" data-select><strong>Fix scheduling conflicts</strong><span class="muted">Raised by 14 customers</span></button><button class="card choice" aria-pressed="true" data-select><strong>Add reminder emails</strong><span class="muted">Raised by 9 customers</span></button><button class="card choice" aria-pressed="false" data-select><strong>Export to PDF</strong><span class="muted">Raised by 5 customers</span></button></section><p class="muted">Choose a card to select it; choose it again to go back.</p>`
  return `<section class="cards"><div class="card"><h3>Renewal workspace</h3><p class="muted">Eleven accounts renew this quarter.</p><div class="accent">Selected: Acme Dental</div></div></section>`
}
const regionBody = (v: string) => `<section class="region"><div class="regionTop"><h1>Account health</h1><p>Every customer, scored from what they do.</p></div>${v === 'tabs' ? `<div class="regionTabs" role="tablist"><button class="rtab on" role="tab" aria-selected="true" data-tab>Overview</button><button class="rtab" role="tab" aria-selected="false" data-tab>Activity</button><button class="rtab" role="tab" aria-selected="false" data-tab>Contacts</button></div>` : ''}</section><section><p class="muted">The page content starts below the region.</p></section>`
const bannerBody = (v: string) => v === 'contextual'
  ? `<section class="card" id="ctxcard"><h3>Eastside Physical Therapy</h3><div class="banner inline risk" role="alert"><div><strong>Billing export is failing.</strong> Two tickets are open about it.</div><div class="row"><button class="btn secondary sm">View tickets</button><button class="btn outline sm" data-dismiss aria-label="Dismiss this message">Dismiss</button></div></div><p class="muted">Score 38. Renews Dec 28.</p></section><section><button class="btn outline sm" data-reset>Show the banner again</button></section>`
  : `<section id="banners"><div class="banner info" role="status"><div><strong>New:</strong> reminders now go out on weekdays only.</div><button class="btn outline sm" data-dismiss aria-label="Dismiss this message">Dismiss</button></div><div class="banner emphasis" role="status"><div><strong>Scheduled maintenance</strong> on Saturday from 9 to 10 pm.</div></div><div class="banner risk" role="alert"><div><strong>Salesforce is not connected.</strong> Account figures may be out of date.</div><button class="btn secondary sm">Reconnect</button></div></section><section><button class="btn outline sm" data-reset>Show the banners again</button></section>`
const highlightBody = (v: string) => `<section class="panel"><div class="row between"><h2>Platform highlights</h2><span class="muted">Last 30 days</span></div><div class="figs"><div class="fig"><span class="n">47</span><span class="muted">customer topics</span></div><div class="fig"><span class="n">$1.2M</span><span class="muted">ARR behind them</span></div><div class="fig"><span class="n">9</span><span class="muted">launches in progress</span></div></div>${v === 'next' ? `<div class="next"><p><strong>Next:</strong> scheduling conflicts are raised by 14 customers and $380K of ARR, and nothing is planned for them yet.</p><button class="btn primary">Start a project</button></div>` : ''}</section>`

const BUTTONS: Record<string, [string, string]> = { primary: ['primary', 'Publish changes'], secondary: ['secondary', 'Preview'], destructive: ['destructive', 'Delete token'] }
const buttonBody = (v: string, s: string) => {
  const [cls, label] = BUTTONS[v] ?? BUTTONS.primary
  return `<section class="row"><button class="btn ${cls}${s === 'focused' ? ' focus' : ''}${s === 'disabled' ? ' off' : ''}"${s === 'disabled' ? ' aria-disabled="true"' : ''}>${label}</button></section>`
}
const inputBody = (_v: string, s: string) => s === 'error'
  ? `<section><label for="n">Work email</label><input id="n" class="field invalid" value="maya.northwind.com" aria-invalid="true" aria-describedby="m" autocomplete="email"><p id="m" class="err">Enter an email address with an @.</p></section>`
  : `<section><label for="n">Work email</label><input id="n" class="field${s === 'focused' ? ' ringed' : ''}" value="maya@northwind.com" aria-describedby="m" autocomplete="email"><p id="m" class="muted">We send the invite to this address.</p></section>`
const selectBody = () => `<section class="narrow"><label id="sl">Density</label><div class="field ringed between row" role="combobox" aria-expanded="true" aria-labelledby="sl" aria-controls="lb" tabindex="0"><span>Comfortable</span><span aria-hidden="true">▾</span></div><ul class="listbox" id="lb" role="listbox" aria-labelledby="sl"><li class="opt" role="option" aria-selected="false">Compact</li><li class="opt" role="option" aria-selected="true">Comfortable</li><li class="opt" role="option" aria-selected="false">Spacious</li></ul></section>`
const checkboxBody = () => `<fieldset><legend>Notifications</legend><label class="check"><input type="checkbox" checked> Email me weekly summaries</label><label class="check"><input type="checkbox" checked> Tell me when a change is asked for</label><label class="check"><input type="checkbox"> Include archived components</label></fieldset>`
const radioBody = () => `<fieldset><legend>Who can publish changes</legend><label class="check"><input type="radio" name="r" checked> Design owners only</label><label class="check"><input type="radio" name="r"> Owners and maintainers</label><label class="check"><input type="radio" name="r"> Anyone in the workspace</label></fieldset>`
const switchBody = () => `<section class="narrow">${[['Run validation on save', true], ['Block commits with errors', false]].map(([l, on], i) => `<div class="row between swrow"><span id="sw${i}">${l}</span><button class="sw" role="switch" aria-checked="${on}" aria-labelledby="sw${i}" data-switch></button></div>`).join('')}</section>`
const dialogBody = (v: string) => {
  const d = v === 'destructive'
  return `<section class="overlay"><div class="dialog" role="dialog" aria-modal="true" aria-labelledby="dt"><h3 id="dt">${d ? 'Delete the Ops Console theme?' : 'Publish Button 2.4?'}</h3><p class="muted">${d ? 'Seven apps use this theme. They fall back to the default theme.' : 'Teams on 2.3 get the update the next time they install.'}</p><div class="row end"><button class="btn secondary">Cancel</button><button class="btn ${d ? 'destructive' : 'primary'}">${d ? 'Delete theme' : 'Publish'}</button></div></div></section>`
}
const toastBody = (v: string) => v === 'destructive'
  ? `<section><div class="toast risk" role="alert"><span>Could not publish. Check your connection.</span><strong>Retry</strong></div></section>`
  : `<section><div class="toast" role="status"><span>Changes saved</span><strong>Undo</strong></div></section>`
const tooltipBody = () => `<section class="tipwrap"><div class="tip" role="tooltip" id="tt">Copy the install command</div><button class="btn secondary focus" aria-describedby="tt">Copy</button></section>`

const BODIES: Record<string, (variant: string, state: string) => string> = {
  button: buttonBody,
  input: inputBody,
  select: selectBody,
  checkbox: checkboxBody,
  radio: radioBody,
  switch: switchBody,
  dialog: dialogBody,
  tooltip: tooltipBody,
  card: cardsBody,
  tabs: () => `<section><div class="tabs"><span class="tab on">Overview</span><span class="tab">Activity</span><span class="tab">Contacts</span></div></section>`,
  toast: toastBody,
  'title-region': regionBody,
  banner: bannerBody,
  'highlight-panel': highlightBody,
}

const extraCss = (values: Record<string, string>) => {
  const { space, radius, pad, d, px } = metrics(values)
  return `
.row.between{justify-content:space-between}.row.foot{margin-block-start:${px(space * 2)}}
.cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(16rem,1fr));gap:${px(space * 4)}}.cards.three{grid-template-columns:repeat(3,minmax(0,1fr))}
a.card.link{color:inherit;text-decoration:none;cursor:pointer}a.card.link:hover,a.card.link:focus-visible{background:var(--accent);color:var(--accent-foreground);border-color:var(--primary)}
a.card.link:focus-visible,button.card:focus-visible,.rtab:focus-visible,.btn:focus-visible{outline:2px solid var(--ring);outline-offset:2px}
.tag{display:inline-block;font-size:.8em;font-weight:600;border-radius:${px(radius)};padding:${px(space / 2)} ${px(space * 2)};border:1px solid var(--border)}
.tag.ok{background:var(--accent);color:var(--accent-foreground)}.tag.risk{background:var(--destructive);color:var(--destructive-foreground);border-color:transparent}
button.card.choice{font:inherit;color:var(--foreground);background:var(--background);text-align:start;cursor:pointer}
button.card.choice:hover{background:var(--muted)}
button.card.choice[aria-pressed=true]{background:var(--accent);color:var(--accent-foreground);border-color:var(--primary);box-shadow:inset 0 0 0 1px var(--primary)}
button.card.choice[aria-pressed=true] .muted{color:var(--accent-foreground)}
.region{border-radius:${px(radius * 1.5)};overflow:hidden;border:1px solid var(--border)}
.regionTop{background:var(--primary);color:var(--primary-foreground);padding:${px(space * 6 * d)} ${px(space * 6)}}.regionTop p{opacity:.92}
.regionTabs{display:flex;gap:${px(space)};padding:0 ${px(space * 4)};background:var(--background);border-block-start:1px solid var(--border)}
.rtab{font:inherit;color:var(--muted-foreground);background:none;border:0;border-bottom:2px solid transparent;padding:${px(pad)} ${px(pad * 1.5)};cursor:pointer}
.rtab.on{color:var(--foreground);border-bottom-color:var(--primary);font-weight:600}
.banner{display:flex;align-items:center;justify-content:space-between;gap:${px(space * 4)};border-radius:${px(radius)};padding:${px(pad * 1.25)} ${px(pad * 2)};margin-block-end:${px(space * 2)}}
.banner.info{background:var(--accent);color:var(--accent-foreground)}.banner.emphasis{background:var(--primary);color:var(--primary-foreground)}.banner.risk{background:var(--destructive);color:var(--destructive-foreground)}
.banner.inline{border:1px solid var(--destructive);background:var(--background);color:var(--foreground);border-inline-start-width:${px(space)}}
.btn.sm{padding:${px(pad / 2)} ${px(pad)}}
.panel{background:var(--accent);color:var(--accent-foreground);border-radius:${px(radius * 1.5)};padding:${px(space * 6 * d)};display:flex;flex-direction:column;gap:${px(space * 4)}}
.panel .muted{color:var(--accent-foreground);opacity:.85}
.figs{display:flex;flex-wrap:wrap;gap:${px(space * 8)}}.fig{display:flex;flex-direction:column}.fig .n{font-size:2em;font-weight:700;line-height:1.1}
.btn.off{opacity:.45;cursor:not-allowed}
.field.ringed{border-color:var(--ring);box-shadow:0 0 0 2px var(--ring)}.field.invalid{border-color:var(--destructive)}
.err{color:var(--destructive);margin-block-start:${px(space)}}
.narrow{max-width:20rem;display:flex;flex-direction:column;gap:${px(space * 2)}}.row.end{justify-content:flex-end}
.listbox{list-style:none;margin:0;padding:${px(space)};border:1px solid var(--input-border);border-radius:${px(radius)};box-shadow:0 6px 16px rgba(15,23,42,.08)}
.opt{padding:${px(pad)} ${px(pad * 1.5)};border-radius:${px(radius)}}.opt[aria-selected=true]{background:var(--accent);color:var(--accent-foreground);font-weight:600}
fieldset{border:0;margin:0;padding:0;display:flex;flex-direction:column;gap:${px(space * 2)}}legend{font-weight:600;margin-bottom:${px(space * 2)}}
label.check{display:flex;align-items:center;gap:${px(space * 2)};font-weight:400;margin:0}
input[type=checkbox],input[type=radio]{accent-color:var(--primary);inline-size:1.1em;block-size:1.1em;margin:0}
input:focus-visible,.sw:focus-visible,[role=combobox]:focus-visible{outline:2px solid var(--ring);outline-offset:2px}
.swrow{padding:${px(space * 3)} 0;border-bottom:1px solid var(--border)}
.sw{all:unset;cursor:pointer;position:relative;inline-size:2.25em;block-size:1.25em;border-radius:9999px;background:var(--muted);box-shadow:inset 0 0 0 1px var(--border)}
.sw::after{content:"";position:absolute;inset-block-start:.125em;inset-inline-start:.125em;inline-size:1em;block-size:1em;border-radius:9999px;background:#fff;box-shadow:0 1px 2px rgba(0,0,0,.2);transition:transform .12s}
.sw[aria-checked=true]{background:var(--primary)}.sw[aria-checked=true]::after{transform:translateX(1em)}
.overlay{background:var(--muted);padding:${px(space * 6)};border-radius:${px(radius)};display:flex;justify-content:center}
.dialog{width:100%;max-width:26rem;background:var(--background);border:1px solid var(--border);border-radius:${px(radius)};padding:${px(space * 6)};display:flex;flex-direction:column;gap:${px(space * 4)};box-shadow:0 8px 24px rgba(15,23,42,.12)}
.toast{justify-content:space-between;min-width:18rem}.toast.risk{background:var(--destructive);color:var(--destructive-foreground)}
.tipwrap{display:flex;flex-direction:column;align-items:flex-start;gap:${px(space * 1.5)}}
.tip{padding:${px(space * 1.5)} ${px(space * 2.5)};border-radius:${px(radius)};background:var(--foreground);color:var(--background);font-size:.875em}
.next{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:${px(space * 4)};border-block-start:1px solid var(--border);padding-block-start:${px(space * 4)}}
`
}

const MINI_SCRIPT = `
document.addEventListener('click', (e) => {
  const d = e.target.closest('[data-dismiss]'); if (d) { d.closest('.banner').remove(); return; }
  const r = e.target.closest('[data-reset]'); if (r) { document.querySelector('main').innerHTML = window.__main; return; }
  const sel = e.target.closest('[data-select]'); if (sel) { sel.setAttribute('aria-pressed', String(sel.getAttribute('aria-pressed') !== 'true')); return; }
  const w = e.target.closest('[data-switch]'); if (w) { w.setAttribute('aria-checked', String(w.getAttribute('aria-checked') !== 'true')); return; }
  const t = e.target.closest('[data-tab]'); if (t) { document.querySelectorAll('[data-tab]').forEach((x) => { const on = x === t; x.classList.toggle('on', on); x.setAttribute('aria-selected', String(on)); }); }
});
document.addEventListener('keydown', (e) => { const t = e.target.closest && e.target.closest('[data-tab]'); if (!t || (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft')) return; const all = [...document.querySelectorAll('[data-tab]')]; const n = all[(all.indexOf(t) + (e.key === 'ArrowRight' ? 1 : all.length - 1)) % all.length]; n.focus(); n.click(); });
window.__main = document.querySelector('main').innerHTML;
`

/** Whether a component has a drawn preview yet. */
export const hasComponentPreview = (id: string) => id in BODIES || id === 'table'

const SIZER = `const post=()=>parent.postMessage({timbre:'height',h:Math.ceil(document.body.getBoundingClientRect().height)},'*');new ResizeObserver(post).observe(document.body);addEventListener('load',post);post();`

export function componentDocument(id: string, values: Record<string, string>, variant?: string, state?: string): string {
  const v = variant ?? COMPONENT_VARIANTS[id]?.[0]?.id ?? ''
  const st = state ?? COMPONENT_STATES[id]?.[0]?.id ?? ''
  const isTable = id === 'table'
  const extra = isTable ? TABLE_CSS : extraCss(values)
  const script = (isTable ? tableScript(v, st || 'data') : MINI_SCRIPT) + SIZER
  const body = isTable ? tableBody(v) : (BODIES[id]?.(v, st) ?? '')
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Preview</title><style>${themeCss(values)}${extra}</style></head><body><main>${body}</main><script>${script}</script></body></html>`
}
