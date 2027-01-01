// The sample data every slot preview draws, in both design systems: the Anchor CX story (customer accounts, their health and renewals).
// Each set is checked against its slot's props contract (scripts/slot-previews.test.mjs), so a preview never shows something a real page could not.
import type { PatternNode, PropValue } from '@higherwave/design-rules'

const ACCOUNTS: Record<string, PropValue>[] = [
  { id: 'a1', account: 'Brightside Dental', owner: 'Sam Rivera', health: 82, renewal: '2027-01-15', status: 'Healthy', summary: 'Uses scheduling daily; asked for a second location in November.' },
  { id: 'a2', account: 'Cobalt Labs', owner: 'Alex Kim', health: 47, renewal: '2026-12-20', status: 'At risk', summary: 'Support tickets doubled after the November release; the champion left.' },
  { id: 'a3', account: 'Harbor Pediatrics', owner: 'Dana Ortiz', health: 91, renewal: '2027-03-02', status: 'Healthy', summary: 'Expanding to three clinics; wants the reporting add-on.' },
  { id: 'a4', account: 'Northwind Vision', owner: 'Sam Rivera', health: 63, renewal: '2027-02-08', status: 'Watch', summary: 'Usage dipped over the holidays; renewal call booked.' },
  { id: 'a5', account: 'Juniper Physio', owner: 'Priya Shah', health: 55, renewal: '2027-01-30', status: 'Watch', summary: 'Asked about pricing for fewer seats.' },
  { id: 'a6', account: 'Mesa Family Clinic', owner: 'Alex Kim', health: 38, renewal: '2026-12-28', status: 'At risk', summary: 'Two outages reported; waiting on a fix date.' },
]
const COLUMNS: Record<string, PropValue>[] = [
  { key: 'account', label: 'Account', sortable: true },
  { key: 'owner', label: 'Owner' },
  { key: 'health', label: 'Health', sortable: true, align: 'end' },
  { key: 'renewal', label: 'Renews', sortable: true },
]

export type Fixture = { props: Record<string, PropValue>; children?: PatternNode[] }

const hist = (...values: number[]) => values.map((value) => ({ value }))
const HEALTH_FIGURES: Record<string, PropValue>[] = [
  { label: 'Median health', value: '72', change: '4 more than last month', trend: 'up', history: hist(64, 66, 67, 68, 70, 72) },
  { label: 'Accounts at risk', value: '7', change: '2 fewer than last quarter', trend: 'down', history: hist(10, 9, 9, 8, 9, 7) },
  { label: 'Renewals this quarter', value: '11', change: 'The same as last quarter', trend: 'flat', history: hist(11, 10, 12, 11, 11, 11) },
  { label: 'Revenue at risk', value: '$184k', change: '$36k less than last quarter', trend: 'down', history: hist(240, 232, 226, 220, 214, 184) },
]
const TREND: Record<string, PropValue> = {
  title: 'Median account health by plan',
  summary: 'Every plan is up since July; Enterprise passed the target of 75 in November, while Starter is still at 63.',
  units: 'health score', x: 'month',
  series: [{ key: 'starter', name: 'Starter' }, { key: 'growth', name: 'Growth' }, { key: 'enterprise', name: 'Enterprise' }],
  rows: [
    { month: 'Jul', starter: 55, growth: 64, enterprise: 71 },
    { month: 'Aug', starter: 57, growth: 65, enterprise: 72 },
    { month: 'Sep', starter: 58, growth: 67, enterprise: 73 },
    { month: 'Oct', starter: 60, growth: 68, enterprise: 74 },
    { month: 'Nov', starter: 61, growth: 70, enterprise: 76 },
    { month: 'Dec', starter: 63, growth: 71, enterprise: 78 },
  ],
  target: 75, targetLabel: 'Target 75',
}
const COMPARE: Record<string, PropValue> = {
  title: 'Accounts at risk by owner',
  summary: 'Alex Kim holds the most accounts at risk, 3, one fewer than last quarter; 7 in all, down from 9.',
  units: 'accounts', category: 'owner',
  series: [{ key: 'last', name: 'Last quarter' }, { key: 'now', name: 'This quarter' }],
  rows: [
    { owner: 'Sam Rivera', last: 3, now: 2 },
    { owner: 'Dana Ortiz', last: 1, now: 0 },
    { owner: 'Alex Kim', last: 4, now: 3 },
    { owner: 'Priya Shah', last: 1, now: 2 },
  ],
}
const SPLIT: Record<string, PropValue> = {
  title: 'Accounts by health',
  summary: '29 of 48 accounts are healthy; 7 are at risk, down from 9 last quarter.',
  units: 'accounts', category: 'band', status: 'status',
  series: [{ key: 'accounts', name: 'Accounts' }],
  rows: [
    { band: 'Healthy', status: 'good', accounts: 29 },
    { band: 'Watch', status: 'warning', accounts: 12 },
    { band: 'At risk', status: 'bad', accounts: 7 },
  ],
}
const AS_OF = '2026-12-01'

export const FIXTURES: Record<string, Fixture> = {
  'page-title-region': {
    props: {
      title: 'Renewal requests', description: 'Accounts asking for a change before they renew.',
      tabs: [{ id: 'open', label: 'Open' }, { id: 'decided', label: 'Decided' }, { id: 'all', label: 'All' }], selectedTab: 'open', primaryAction: 'New request',
    },
  },
  'detail-panel': {
    props: { title: 'Cobalt Labs', open: true, closeLabel: 'Close details' },
    children: [{ slot: 'inline-notice', props: { kind: 'warning', message: 'The renewal is in 11 days and the champion has left.', fix: 'Name a new contact before the call.' } }],
  },
  'edit-bar': { props: { changes: 3, save: 'Save changes', cancel: 'Cancel', error: 'The connection dropped. Your changes are still here.' } },
  'page-banner': {
    props: { kind: 'warning', title: 'Three renewals are due this week', message: 'Review them before Friday so each owner hears back in time.', action: 'Review renewals', dismissible: true },
  },
  'inline-notice': { props: { kind: 'error', message: 'The renewal date is before the contract start.', fix: 'Pick a date after 1 March 2027.' } },
  'filter-rail': {
    props: {
      facets: [
        { id: 'status', label: 'Status', options: [{ value: 'at-risk', label: 'At risk', count: 2 }, { value: 'watch', label: 'Watch', count: 2 }, { value: 'healthy', label: 'Healthy', count: 2 }] },
        { id: 'owner', label: 'Owner', options: [{ value: 'sam', label: 'Sam Rivera', count: 2 }, { value: 'alex', label: 'Alex Kim', count: 2 }, { value: 'dana', label: 'Dana Ortiz', count: 1 }, { value: 'priya', label: 'Priya Shah', count: 1 }] },
      ],
      applied: [{ facet: 'status', value: 'at-risk' }, { facet: 'owner', value: 'alex' }],
      clear: 'Clear filters',
    },
  },
  'data-table': { props: { title: 'Accounts', columns: COLUMNS, rows: ACCOUNTS, open: 'Open account' } },
  'expandable-table': { props: { title: 'Accounts', columns: COLUMNS, rows: ACCOUNTS, detailKey: 'summary' } },
  'bulk-action-table': {
    props: {
      title: 'Renewal requests',
      columns: [{ key: 'account', label: 'Account' }, { key: 'owner', label: 'Owner' }, { key: 'status', label: 'Status' }, { key: 'renewal', label: 'Renews' }],
      rows: ACCOUNTS,
      bulkActions: [{ label: 'Approve', intent: 'primary' }, { label: 'Reject', intent: 'danger' }],
    },
  },
  'status-card-grid': {
    props: {
      cards: [
        { id: 'c1', title: 'Cobalt Labs', status: 'At risk', statusKind: 'error', meta: 'Renews 20 Dec · Alex Kim', description: 'Support tickets doubled after the November release.' },
        { id: 'c2', title: 'Northwind Vision', status: 'Watch', statusKind: 'warning', meta: 'Renews 8 Feb · Sam Rivera', description: 'Usage dipped over the holidays.' },
        { id: 'c3', title: 'Harbor Pediatrics', status: 'Healthy', statusKind: 'success', meta: 'Renews 2 Mar · Dana Ortiz', description: 'Expanding to three clinics.' },
        { id: 'c4', title: 'Juniper Physio', status: 'New owner', statusKind: 'info', meta: 'Renews 30 Jan · Priya Shah', description: 'Handed over from Sam this week.' },
      ],
      open: 'Open account',
    },
  },
  'step-card': {
    props: {
      number: 3,
      text: 'Cost center owner approves if the role is budgeted headcount. Contractors skip this step.',
      source: 'Condition on step 3 matches Employee only; no contractor history',
      status: 'Inferred',
      statusKind: 'neutral',
      needsAnswer: true,
      actions: [{ id: 'confirm', label: 'Confirm' }, { id: 'correct', label: 'Correct' }, { id: 'why', label: 'Add why' }],
    },
  },
  'side-nav': {
    props: {
      title: 'Intelligence',
      label: 'Sections',
      items: [
        { id: 'workspace', label: 'Change workspace' },
        { id: 'knowledge', label: 'Knowledge base', current: true },
        { id: 'graph', label: 'Integration graph' },
        { id: 'packets', label: 'Review packets (1)' },
      ],
      groups: [{ label: 'Domains', items: [{ id: 'marketing', label: 'Marketing' }, { id: 'sales', label: 'Sales' }, { id: 'hr', label: 'HR', current: true }, { id: 'finance', label: 'Finance' }] }],
    },
  },
  'key-figures': { props: { figures: HEALTH_FIGURES } },
  // Charts: the Anchor CX account-health story, the same numbers the Monitor performance page pattern will show.
  'trend-over-time': { props: { ...TREND, asOf: AS_OF } },
  'compare-categories': { props: { ...COMPARE, sort: 'value', asOf: AS_OF } },
  'part-of-whole': { props: { ...SPLIT, asOf: AS_OF } },
  'choice-cards': {
    props: {
      label: 'How should we follow up with Cobalt Labs?',
      options: [
        { id: 'call', title: 'Book a call', description: 'The owner calls this week and logs what they hear.' },
        { id: 'email', title: 'Send the renewal pack', description: 'An email with the plan options and a reply-by date.' },
        { id: 'wait', title: 'Wait for the fix', description: 'Hold until the outage fix ships, then follow up.' },
      ],
      selected: 'call',
    },
  },
  'confirm-dialog': {
    props: { title: 'Reject 3 requests?', message: 'Each owner is told at once, and a rejected request cannot be reopened.', confirm: 'Reject 3 requests', cancel: 'Keep them', danger: true, open: true },
  },
  'filter-bar': {
    props: {
      search: 'Search requests',
      filters: [
        { id: 'status', label: 'Status', options: [{ value: 'open', label: 'Open' }, { value: 'decided', label: 'Decided' }] },
        { id: 'owner', label: 'Owner', options: [{ value: 'sam', label: 'Sam Rivera' }, { value: 'alex', label: 'Alex Kim' }] },
      ],
    },
  },
  'collapsible-card': {
    props: { title: 'Renewal reminders', summary: 'Who is told, and how long before an account renews' },
    children: [{ slot: 'inline-notice', props: { kind: 'info', message: 'Owners are told 30 days before an account renews.' } }],
  },
  'form-dialog': {
    props: {
      title: 'Add a request',
      fields: [
        { name: 'account', label: 'Account', kind: 'text', required: true },
        { name: 'change', label: 'What they are asking for', kind: 'textarea', help: 'In their own words.' },
      ],
      submit: 'Add the request', cancel: 'Cancel', error: 'The connection dropped. What you typed is kept.', open: true,
    },
  },
  'setup-wizard': {
    props: {
      steps: [
        { id: 'connect', title: 'Connect your CRM', status: 'done' },
        { id: 'fields', title: 'Choose the health fields', status: 'current' },
        { id: 'owners', title: 'Match account owners', status: 'todo' },
        { id: 'review', title: 'Review and finish', status: 'todo' },
      ],
      next: 'Next', back: 'Back',
    },
    children: [{ slot: 'choice-cards', props: { label: 'Which field holds the health score?', options: [{ id: 'health', title: 'Health score', description: 'A number from 0 to 100.' }, { id: 'tier', title: 'Health tier', description: 'Green, yellow or red.' }], selected: 'health' } }],
  },
  'form-section': {
    props: {
      title: 'Account details', description: 'What the account team sees on every page about this account.',
      fields: [
        { name: 'name', label: 'Account name', kind: 'text', required: true, error: 'Enter the account’s name.' },
        { name: 'seats', label: 'Seats', kind: 'number', help: 'People who can sign in.' },
        { name: 'plan', label: 'Plan', kind: 'select' },
        { name: 'renews', label: 'Renews on', kind: 'date' },
        { name: 'notes', label: 'Notes', kind: 'textarea', help: 'Only the account team sees these.' },
        { name: 'notify', label: 'Tell the owner about changes', kind: 'checkbox' },
      ],
      submit: 'Save details',
    },
  },
  'empty-state': { props: { title: 'No renewal requests yet', message: 'Requests appear here when an account asks for a change before it renews.', action: 'Add a request' } },
  'loading-skeleton': { props: { shape: 'table', rows: 5 } },
}

/**
 * The data a page pattern binds to ({ $data: 'requests' }...), by pattern id: what a team's API would answer, in the same story. The pattern
 * is drawn exactly as the rules package ships it; only this data fills it (bindPattern), and the result is checked against every slot it uses.
 */
export const PAGE_DATA: Record<string, Record<string, unknown>> = {
  'review-a-list': {
    notice: { title: 'Two requests are past due', message: 'Cobalt Labs and Mesa Family Clinic renew this month. Decide on their requests today or hand them to someone who can.' },
    figures: [
      { label: 'Waiting for a decision', value: '6', change: '2 more than last week', trend: 'up' },
      { label: 'Past due', value: '2', change: 'The same as last week', trend: 'flat' },
      { label: 'Decided this month', value: '14', change: '3 more than last month', trend: 'up' },
    ],
    facets: [
      { id: 'status', label: 'Status', options: [{ value: 'past-due', label: 'Past due', count: 2 }, { value: 'waiting', label: 'Waiting', count: 4 }] },
      { id: 'owner', label: 'Owner', options: [{ value: 'sam', label: 'Sam Rivera', count: 2 }, { value: 'alex', label: 'Alex Kim', count: 2 }, { value: 'dana', label: 'Dana Ortiz', count: 1 }, { value: 'priya', label: 'Priya Shah', count: 1 }] },
    ],
    applied: [{ facet: 'status', value: 'past-due' }],
    requests: [
      { id: 'q1', title: 'Cobalt Labs: hold the price for a year', owner: 'Alex Kim', status: 'Past due', updated: '2026-12-02' },
      { id: 'q2', title: 'Mesa Family Clinic: credit for two outages', owner: 'Alex Kim', status: 'Past due', updated: '2026-12-01' },
      { id: 'q3', title: 'Juniper Physio: fewer seats at renewal', owner: 'Priya Shah', status: 'Waiting', updated: '2026-12-05' },
      { id: 'q4', title: 'Brightside Dental: add a second location', owner: 'Sam Rivera', status: 'Waiting', updated: '2026-12-06' },
      { id: 'q5', title: 'Northwind Vision: move the renewal call', owner: 'Sam Rivera', status: 'Waiting', updated: '2026-12-07' },
      { id: 'q6', title: 'Harbor Pediatrics: trial of the reporting add-on', owner: 'Dana Ortiz', status: 'Waiting', updated: '2026-12-08' },
    ],
    selected: { title: 'Cobalt Labs: hold the price for a year', open: true, note: 'Cobalt Labs renews on December 20; their champion left in November.' },
    confirm: { message: 'Rejected requests go back to their owners with your reason.', open: false },
  },
  'monitor-performance': {
    title: 'Account health',
    description: 'How customer accounts are doing, and which need attention first.',
    ranges: [{ id: '3m', label: 'Last 3 months' }, { id: '6m', label: 'Last 6 months' }, { id: '12m', label: 'Last 12 months' }],
    selectedRange: '6m',
    asOf: AS_OF,
    figures: HEALTH_FIGURES,
    trend: TREND,
    compare: COMPARE,
    split: SPLIT,
    table: {
      title: 'Accounts that need attention',
      columns: [
        { key: 'account', label: 'Account', sortable: true },
        { key: 'owner', label: 'Owner' },
        { key: 'history', label: 'Health, last 6 months', kind: 'trend' },
        { key: 'renewal', label: 'Renews', sortable: true },
      ],
      rows: [
        { id: 'a6', account: 'Mesa Family Clinic', owner: 'Alex Kim', history: [52, 50, 47, 44, 41, 38], renewal: '2026-12-28' },
        { id: 'a2', account: 'Cobalt Labs', owner: 'Alex Kim', history: [61, 60, 58, 55, 49, 47], renewal: '2026-12-20' },
        { id: 'a5', account: 'Juniper Physio', owner: 'Priya Shah', history: [58, 57, 57, 56, 55, 55], renewal: '2027-01-30' },
        { id: 'a4', account: 'Northwind Vision', owner: 'Sam Rivera', history: [70, 69, 68, 66, 64, 63], renewal: '2027-02-08' },
      ],
    },
  },
}
