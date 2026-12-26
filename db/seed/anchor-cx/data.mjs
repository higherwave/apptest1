// The Anchor CX demo story, as data. Anchor CX is a fictional customer-success and support-operations platform for B2B software
// companies; its product team uses Signal Flow for three research rounds. Everything here is invented (see README.md in this folder).
//
// Study 1 (Health score trust) goes all the way: requirements, a published document, a board, designs and measured results.
// Studies 2 and 3 are analysed (themes, quotes, journey) so Platform Insights can roll them up across three projects.
// Quotes are named by where they are said: [participant index in the project, line number in that participant's transcript].

export const STAGES = ['Prepare for a customer', 'Judge account health', 'Spot risk early', 'Hand off to the right team', 'Renew and report'];

// The platform themes, and the theme definitions each project's analysis draws on. One shared set, since the same problems ran through all three studies.
export const THEMES = {
  T1: { title: 'The health score can’t be explained, so it isn’t trusted', cat: 'Pain point', stage: 1, sev: -0.9, eff: 2, effNote: 'The score model has to expose its factors for each account.',
    opp: 'Show why the score changed, in plain language, next to the score' },
  T2: { title: 'Support and success lose context at the handoff', cat: 'Pain point', stage: 3, sev: -0.8, eff: 2, effNote: 'Crosses the support and success systems; needs one shared account record.',
    opp: 'Give support and success one shared handoff, with the full ticket history' },
  T3: { title: 'Preparing a renewal means jumping between tabs and tools', cat: 'Pain point', stage: 0, sev: -0.7, eff: 2, effNote: 'Pulls usage, tickets, the contract and notes from four systems onto one page.',
    opp: 'Bring a renewal’s usage, tickets, contract and notes into one workspace' },
  T4: { title: 'Alerts are noisy and early warning comes late', cat: 'Pain point', stage: 2, sev: -0.7, eff: 2, effNote: 'A digest is a new view over existing events; alert rules need a preview mode.',
    opp: 'Replace noisy alerts with a weekly digest and early-warning rules' },
  T5: { title: 'Reporting to leadership is manual and out of date', cat: 'Pain point', stage: 4, sev: -0.6, eff: 3, effNote: 'Needs a portfolio data model, drill-down and an export format.',
    opp: 'Generate the portfolio report and a board-ready export automatically' },
  T6: { title: 'Playbooks should adapt to the customer segment', cat: 'Expectation', stage: 4, sev: -0.3, eff: 2, effNote: 'Playbook steps become optional by segment; one playbook replaces many clones.',
    opp: 'Make playbook steps optional by customer segment' },
  T7: { title: 'The customer timeline saves real time', cat: 'Delight', stage: 0, sev: 0.8, eff: 1, effNote: 'Already built; the work is keeping it central.',
    opp: 'Keep the customer timeline at the center of every account view' },  // Two that came up unprompted in the later studies and that no requirement answers yet, so they are open opportunities on Platform Insights > Journeys.
  T8: { title: 'Account contacts and owners are out of date, so check-ins start with the wrong people', cat: 'Pain point', stage: 0, sev: -0.6, eff: 1, effNote: 'Syncs contacts and owners from the CRM and shows when each was last confirmed.',
    opp: 'Show who owns each account and who the real contacts are, with the date each was last confirmed' },
  T9: { title: 'Nobody owns a risk alert once it fires', cat: 'Pain point', stage: 2, sev: -0.6, eff: 2, effNote: 'Needs an owner, a due time and a picked-up status on every alert, in the alert and case systems.',
    opp: 'Give every risk alert an owner and a due time, and show when it was picked up' },
};

export const RECOMMENDATIONS = [
  { title: 'Show why the health score changed, next to the score', priority: 'high', themes: ['T1'],
    why: 'Trust is the root problem. All twelve participants discounted the score because nobody could see what moved it, and the person who built the model needs an hour of SQL to explain one.' },
  { title: 'Give support and success one shared handoff', priority: 'high', themes: ['T2', 'T7'],
    why: 'Customers notice when context is lost between teams, and a dropped escalation has cost renewals. The shared timeline is the one thing every group already loves, so build the handoff on it.' },
  { title: 'Bring a renewal’s usage, tickets, contract and notes into one workspace', priority: 'medium', themes: ['T3', 'T6'],
    why: 'Preparing a renewal means five tabs and forty minutes. A segment-aware playbook in the same place removes the rest of the cloning and copying.' },
  { title: 'Replace noisy alerts with a weekly digest and early-warning rules', priority: 'high', themes: ['T4'],
    why: 'About two in twenty alerts matter, so people mute them and risk reaches leaders late. Executives asked for a weekly digest instead.' },
  { title: 'Generate the portfolio report and a board-ready export', priority: 'medium', themes: ['T5'],
    why: 'CS operations spends about two days a quarter building the review by hand, and the numbers are old by the time leaders see them.' },
  { title: 'Keep owners and contacts visible on every account and every alert', priority: 'medium', themes: ['T8', 'T9'],
    why: 'Both came up unprompted in the later studies: the contacts and owners on an account are out of date, and an alert with nobody’s name on it sits for a day. Neither is in the first release.' },
];

const TASKS_DISCOVERY = [
  { q: 'Tell me about the last time you got ready for a customer check-in.', fups: ['What did you look at first?', 'What was missing?'] },
  { q: 'How do you hear about an account at risk?', fups: ['How early is that?'] },
  { q: 'Walk me through handing a hard case to another team.', fups: ['What gets lost?'] },
  { q: 'How do you report on the portfolio today?', fups: ['How long does that take?'] },
];
const TASKS_USABILITY = [
  { q: 'Prepare for the renewal of the account in front of you, as you normally would.', fups: ['What are you looking for?'] },
  { q: 'Find out why this account’s health score is amber.', fups: ['Do you trust the answer?'] },
  { q: 'Hand the escalated ticket to the success manager.', fups: ['What would you expect them to see?'] },
  { q: 'Adapt the renewal playbook for a mid-size customer.', fups: [] },
];
const TASKS_CONCEPT = [
  { q: 'Here is a concept for an executive report. How would you use it?', fups: ['What would you act on?'] },
  { q: 'Find out why an account is red.', fups: [] },
  { q: 'Prepare what you would take to the board.', fups: ['What is missing?'] },
  { q: 'Would you turn this weekly digest on in place of alerts?', fups: ['What would make you trust it?'] },
];

// Participants come from participants.csv, in the same order as the transcripts: CSM, support lead, CS operations manager, executive.
export const PROJECTS = [
  {
    key: 'a1', name: 'Health score trust', color: 'sky', tpl: 'discovery', methods: ['Contextual (walk-through)'], minutes: [60, 45, 60, 45],
    what: 'How people judge account health today, how they find out about risk, and where context is lost between teams',
    outcomes: ['Where trust in the health score breaks', 'How risk is found today', 'Where context is lost'],
    jtbd: ['an account’s health score changes', 'see what moved it', 'decide what to do before the renewal is at risk'],
    tasks: TASKS_DISCOVERY,
    files: ['s1-csm-priya-raman.vtt', 's1-support-marcus-bell.txt', 's1-csops-elena-voss.vtt', 's1-exec-tom-okafor.vtt'],
    themes: {
      T1: { desc: 'Nobody can see what moved an account’s health score, so CSMs, support leads and executives all discount it. Even the person who built the model needs an hour to explain one score.',
        quotes: [[0, 3], [0, 12], [1, 5], [1, 6], [2, 3], [2, 5], [3, 3]] },
      T2: { desc: 'Support flags risk in chat with a two-line summary, so the CSM never sees the full ticket and customers are asked to repeat themselves. A dropped escalation has cost a renewal.',
        quotes: [[0, 9], [1, 3], [1, 9], [3, 9]] },
      T3: { desc: 'Getting ready for a renewal means a usage report, the contract, the open tickets and last quarter’s notes, each in a different place.',
        quotes: [[0, 5], [0, 13]] },
      T4: { desc: 'About two in twenty alerts matter, so people ignore them and learn about risk late, from the customer or in a weekly meeting.',
        quotes: [[0, 11], [1, 10], [2, 11], [3, 5]] },
      T5: { desc: 'Leadership reporting is built by hand from several systems and is out of date by the time anyone reads it.',
        quotes: [[1, 11], [2, 9], [2, 10], [3, 6]] },
      T6: { desc: 'One playbook cannot serve an enterprise and a small-business renewal, so operations clones and maintains a dozen versions by hand.',
        quotes: [[2, 7]] },
      T7: { desc: 'The customer timeline, every email, ticket and call in order, is the one part of the product people love. It saves CSMs about an hour a day.',
        quotes: [[0, 6], [1, 8], [3, 11]] },
    },
  },
  {
    key: 'a2', name: 'Renewal workspace', color: 'lavender', tpl: 'usability', methods: ['Usability Test'], minutes: [45, 45, 60, 45],
    what: 'Whether the renewal workspace prototype lets a CSM prepare a renewal without leaving the page, and whether showing risk factors earns trust in the score',
    outcomes: ['A renewal prepared without leaving the page', 'More trust in the score with risk factors shown'],
    jtbd: ['I am preparing a renewal', 'see usage, tickets, the contract and notes in one place', 'walk into the call prepared'],
    tasks: TASKS_USABILITY,
    files: ['s2-csm-jordan-alvarez.vtt', 's2-support-hannah-cho.vtt', 's2-csops-ben-nakamura.txt', 's2-exec-grace-lindqvist.vtt'],
    themes: {
      T1: { desc: 'The Risk factors panel beside the score began to earn trust, but support and operations still asked how tickets and escalations count and wanted a plain reason on every account.',
        quotes: [[0, 2], [0, 3], [1, 5], [1, 6], [2, 5], [2, 6], [3, 2], [3, 3]] },
      T2: { desc: 'The Share with CSM button was welcomed, but participants wanted the whole ticket history to travel with it and a way to tag the other team, not just a comment box.',
        quotes: [[0, 8], [1, 2], [1, 3], [1, 11], [3, 10]] },
      T3: { desc: 'The renewal checklist helped, but ticket history was only a count, so the CSM still left the page to read it.',
        quotes: [[0, 5], [0, 6]] },
      T4: { desc: 'Alerts were better grouped, but still without a priority. Operations wanted to test a rule against last month’s data before turning it on.',
        quotes: [[0, 12], [1, 10], [2, 11], [3, 9]] },
      T5: { desc: 'Operations still builds the quarterly review by hand, and executives want a summary they can share without screenshots.',
        quotes: [[2, 9], [2, 10], [3, 5], [3, 6]] },
      T6: { desc: 'Marking playbook steps optional by segment was exactly what operations needed; a CSM still found the enterprise playbook too rigid for a mid-size customer.',
        quotes: [[0, 9], [2, 2]] },
      T7: { desc: 'The timeline on the right was singled out again as what people use to remember what happened.',
        quotes: [[0, 10], [1, 7]] },
      T8: { desc: 'The contacts and the account owner on the page were out of date: a champion had left, and a ticket still named the old success manager. People wanted to see when each was last confirmed.',
        quotes: [[0, 14], [1, 15], [3, 12]] },
      T9: { desc: 'An alert with nobody’s name on it gets assumed to be someone else’s and sits. Support, operations and executives all asked for an owner and a due time on every alert.',
        quotes: [[1, 13], [2, 13], [3, 14]] },
    },
  },
  {
    key: 'a3', name: 'Portfolio reporting', color: 'sand', tpl: 'concept', methods: ['User Discussions'], minutes: [30, 30, 45, 30],
    what: 'Whether a weekly digest, a drill-down portfolio dashboard and a board-ready export replace manual reporting, and what leaders would act on',
    outcomes: ['Replaces manual reporting', 'What leaders would act on'],
    jtbd: ['leadership asks how the portfolio is doing', 'answer without building a deck', 'spend the time on customers'],
    tasks: TASKS_CONCEPT,
    files: ['s3-csm-samir-qureshi.txt', 's3-support-lucia-ferreira.vtt', 's3-csops-derek-hollis.vtt', 's3-exec-naomi-adeyemi.vtt'],
    themes: {
      T1: { desc: 'Every concept that showed a score was judged on whether it gave a reason. A reason for each red account was “key” for operations and executives.',
        quotes: [[0, 3], [1, 5], [2, 3], [3, 3]] },
      T2: { desc: 'Leaders and support want open handoffs and a risk flag visible on the account, so a dropped escalation can’t go unseen.',
        quotes: [[0, 6], [1, 2], [1, 6], [3, 7]] },
      T3: { desc: 'A CSM wants everything for the renewal, usage, tickets, contract and notes, in the one view.',
        quotes: [[0, 5]] },
      T4: { desc: 'A Monday summary of what changed beat a flood of alerts for CSMs and executives alike; operations wanted to preview how noisy a rule is first.',
        quotes: [[0, 8], [1, 7], [2, 10], [3, 6]] },
      T5: { desc: 'The digest, the drill-down and the board-ready export all aim at the same manual work: leaders want to find the answer themselves.',
        quotes: [[1, 9], [2, 2], [2, 6], [2, 7], [3, 5]] },
      T6: { desc: 'Operations wants one playbook with optional steps, not separate ones for enterprise and small business.',
        quotes: [[2, 9]] },
      T7: { desc: 'The timeline came up unprompted again, and leaders asked that it stay central.',
        quotes: [[0, 10], [1, 3], [3, 9]] },
      T8: { desc: 'Stale contacts and owners undermine a digest or a board view: a CSM saw months-old contacts, and an executive finds out in the meeting that the owner is wrong.',
        quotes: [[0, 12], [3, 12]] },
      T9: { desc: 'The early-warning flag only helps if someone owns it. Support and operations want an owner and a due time on every flag, so the speed of pick-up can be reported.',
        quotes: [[1, 11], [2, 12]] },
    },
  },
];

// The published requirements document for study 1 -------------------------------------------------

export const STEPS = [
  { key: 'frame_problem', title: 'Frame the problem', themes: ['T1', 'T4', 'T2'],
    reasoning: 'All four interviewees said they do not trust the health score because they cannot see why it moves, and three of four described risk reaching them late through noisy alerts or a dropped handoff.',
    alts: [{ title: 'Frame it as a data-quality problem', reason: 'Stale data came up, but trust was lost even when the data was fresh: nobody could read why a score moved.' }],
    out: ['Problem', 'Customer success teams can’t see why an account’s health score changed, so they don’t trust it, and risk reaches them late through noisy alerts and dropped handoffs.'] },
  { key: 'users_jobs', title: 'Identify users and jobs', themes: [],
    reasoning: 'Four roles use the same product for different jobs: the CSM prepares and defends renewals, the support lead hands hard cases over, operations owns the score and the playbooks, and the executive asks which renewals are at risk and why.',
    alts: [{ title: 'Design for CSMs only', reason: 'The handoff and the reporting problems sit with support, operations and leaders, and CSMs depend on them.' }],
    out: ['Users', 'Customer Success Managers, support leads, CS operations managers and executives. When an account’s health score changes, they want to see what moved it, so they can decide what to do before the renewal is at risk.'] },
  { key: 'goals_metrics', title: 'Define goals and success metrics', themes: ['T1', 'T2', 'T4'],
    reasoning: 'Each goal has a number a team can already count: tickets asking why a score changed, escalations the CSM missed, and alerts people ignore or mute.',
    alts: [{ title: 'Track health score accuracy', reason: 'Accuracy was not the complaint. Explainability was.' }],
    out: ['Goals', '', ['Every account shows why its score changed', 'Support tickets asking why a score changed fall from 48 to 15 a month', 'Escalations missed by the CSM fall from 9 to 2 a quarter', 'Alerts ignored or muted fall from 70% to 30%']] },
  { key: 'scope', title: 'Set scope', themes: ['T1', 'T2', 'T3', 'T4', 'T6', 'T7'],
    reasoning: 'The first release takes the themes that are low or medium effort and the shared handoff. Reporting to leadership is real, but it needs a portfolio data model, so it is held for the next round.',
    alts: [{ title: 'Include portfolio reporting now', reason: 'It would take over the release, and the concept has not been tested yet.' }],
    out: ['Scope', 'In scope: the score explanation, a shared handoff, one renewal workspace, a weekly digest, segment playbooks and the customer timeline. Out of scope for now: portfolio reporting and the board export.'] },
  { key: 'requirements', title: 'Draft requirements', themes: ['T1', 'T2', 'T3', 'T4', 'T6', 'T7'],
    reasoning: 'Each in-scope theme becomes a testable requirement, ordered by priority and by how many participants it affects.',
    alts: [{ title: 'One requirement per quote', reason: 'The quotes overlap and would produce duplicates.' }],
    out: null },
  { key: 'risks_dependencies', title: 'Assess risks and dependencies', themes: ['T2', 'T3'],
    reasoning: 'The handoff and the renewal workspace both depend on data outside this team: the ticketing system, billing and the contract store. Usage already lags by about two days, which hurts trust whatever else we do.',
    alts: [],
    out: ['Risks and dependencies', 'Dependencies: ticket history from the support system, contract and billing data for the workspace, and fresher usage data. Risk: a better explanation of a stale score is still a stale score.'] },
  { key: 'rollout', title: 'Plan the rollout', themes: [],
    reasoning: 'Release behind a flag to a pilot group, then confirm with a second round using the same tasks, and test the reporting concept before building it.',
    alts: [{ title: 'Launch to everyone at once', reason: 'There is no safe way to compare against the baseline.' }],
    out: ['Rollout', 'Stage 1: internal group behind a flag. Stage 2: a pilot with ten customers and a usability round on the renewal workspace. Stage 3: general availability when the goals in step 3 are met.'] },
  { key: 'open_questions', title: 'List open questions', themes: ['T1', 'T2'],
    reasoning: 'Reporting is held out of the first release, so it becomes an open question for the board. Two more decisions need an owner before build: how tickets weigh in the score, and who owns a risk after a handoff.',
    alts: [],
    out: ['Open questions', '', ['Should “Reporting to leadership is manual and out of date” move into scope?', 'How should tickets and escalations count in the health score?', 'Who owns a risk after a handoff?']] },
];

// Stories, in the order they appear on the board. theme: which platform theme key a requirement answers.
export const STORIES = [
  { key: 'R1', theme: 'T1', title: 'Explain every health score change in plain language, beside the score', status: 'done', priority: 'high', owner: 'Health score team',
    short: 'Every account shows what moved its score, for example usage down thirty percent, two escalations and a changed champion.',
    why: 'Trust is the root problem: all twelve participants discounted the score because they could not see what moved it.',
    next: 'Watch the tickets asking why a score changed, and the share of accounts with an explanation.',
    criteria: [['criterion', 'A plain-language reason is shown next to the score on every account', true], ['criterion', 'The reason names the factors that moved the score and by how much', true], ['criterion', 'A CSM can open the reason without leaving the account page', true], ['task', 'Expose score factors per account', true], ['task', 'Write the reason templates', true]],
    design: 'Explored a tooltip, a side panel and a sentence under the score. A tooltip hid the answer, so we chose an always-visible Risk factors panel beside the score. Priya and Jordan both asked for the explanation “next to” the score. The study 2 prototype showed it earning trust.', },
  { key: 'R2', theme: 'T2', title: 'Hand a case from support to the CSM in one click, with the full ticket history', status: 'done', priority: 'high', owner: 'Support platform team',
    short: 'A Share with CSM button on the ticket creates a card on the account with the whole history, so nobody retypes context.',
    why: 'Context is lost at the handoff and customers notice. A dropped escalation has cost a renewal.',
    next: 'Track escalations the CSM missed each quarter.',
    criteria: [['criterion', 'A support lead can share a ticket with the CSM in one click', true], ['criterion', 'The CSM sees the full ticket history, not a summary', true], ['criterion', 'A risk flagged once shows on the account for both teams', true], ['task', 'Add Share with CSM to the ticket view', true], ['task', 'Carry the ticket history onto the account card', true]],
    design: 'A comment box with an @-mention was the first idea. Hannah wanted the full history to travel with the card, so the button creates an account card that includes the ticket thread. The risk flag is the same control on both sides.', },
  { key: 'R3', theme: 'T3', title: 'Show a renewal’s usage, tickets, contract and notes in one workspace', status: 'in_progress', priority: 'high', owner: 'Renewals team',
    short: 'Open an account and see everything for the renewal on one page, with ticket history readable in place.',
    why: 'Preparing a renewal means five tabs and forty minutes.',
    next: 'Make ticket history readable on the page, not just a count.',
    criteria: [['criterion', 'Usage, tickets, contract and notes appear on one page', true], ['criterion', 'Ticket history can be read without leaving the page', false], ['criterion', 'A renewal checklist shows what is left to prepare', true], ['task', 'Add ticket thread to the workspace', false], ['task', 'Contract summary panel', true]],
    design: 'The study 2 prototype put the renewal checklist beside the account. It helped, but tickets showed only as a count, so the CSM still left the page. The next version shows the thread in place.', },
  { key: 'R4', theme: 'T4', title: 'Replace alerts with a weekly digest of what changed in each account', status: 'done', priority: 'high', owner: 'Alerts and notifications team',
    short: 'A Monday summary of what changed in each account, with anything urgent still reaching the person directly.',
    why: 'About two in twenty alerts matter, so people mute them and learn about risk late.',
    next: 'Add a preview so operations can test a rule against last month’s data.',
    criteria: [['criterion', 'A weekly digest lists what changed in each account', true], ['criterion', 'Urgent items still reach the owner directly', true], ['criterion', 'Operations can preview how noisy a rule is before turning it on', false], ['task', 'Build the digest', true], ['task', 'Rule preview', false]],
    design: 'A daily email and an in-app inbox were both too close to the alerts people mute. A weekly digest, grouped by account and ordered by what matters, was what executives asked for in their own words.', },
  { key: 'R5', theme: 'T6', title: 'Let playbook steps be optional by customer segment', status: 'in_review', priority: 'medium', owner: 'Playbooks team',
    short: 'One playbook with steps marked optional by segment replaces a dozen cloned copies.',
    why: 'Enterprise and small-business renewals need different steps; operations clones and maintains the copies by hand.',
    next: 'Review with operations, then show which playbooks perform.',
    criteria: [['criterion', 'A step can be marked optional for a segment', true], ['criterion', 'One playbook serves every segment', true], ['criterion', 'Operations can see which playbooks lead to renewals', false], ['task', 'Optional-by-segment control', true], ['task', 'Playbook performance view', false]],
    design: 'Ben found “mark steps as optional by segment” exactly what he needed; Jordan still found the enterprise playbook rigid for a mid-size customer, so the segment is chosen per account, not per template.', },
  { key: 'R6', theme: 'T7', title: 'Keep the customer timeline at the center of the account view', status: 'todo', priority: 'medium', owner: 'Customer 360 team',
    short: 'The timeline stays the middle of the account page as new panels are added around it.',
    why: 'It is the one thing every group loves; the new panels must not push it aside.',
    next: 'Agree the account page layout with design.',
    criteria: [['criterion', 'The timeline stays in the center of the account page', false], ['criterion', 'New panels sit beside it, not above it', false], ['task', 'Account page layout review', false]],
    design: 'Jordan: “I’d keep that in the middle of everything.” The risk factors and the renewal checklist sit on either side.', },
  // An open question for every theme held out of scope (the board's own rule), so the board matches the document.
  { key: 'Q1', theme: 'T5', title: 'Should “Reporting to leadership is manual and out of date” move into scope?', status: 'todo', priority: 'medium', owner: 'Reporting', open: true,
    short: 'Reporting is held out of the first release: it needs a portfolio data model and a drill-down. Study 3 tested the concept.',
    why: 'Raised by CS operations and executives in all three studies, and nobody has written a requirement for it yet.',
    next: 'Decide after the portfolio reporting concept test, and agree who owns the board export.', criteria: [] },
];

// The launch of study 1, "Health score trust": some steps answered, one asking for changes, two still waiting, so the page shows the whole range.
// An answer is given by that step's primary reviewer when the workspace has one; a step with no reviewer is left unanswered and shows "Approver missing".
export const LAUNCH = {
  name: 'Health score explanations: general availability',
  targetDate: '2027-01-28',
  notes:
    'General availability of the health score explanation: why a score changed, in plain words, for every account.\n\n' +
    'Customers asked why a score changed about 48 times a month; the explanation view answers it in two clicks (requirement R1). The weekly digest is still a beta and is not part of this launch.\n\n' +
    'What reviewers should know: the score uses a 90-day window, and the first version explains the three biggest movers only.',
  answers: [
    {
      step: 'product_leadership', answer: 'ready_with_conditions', daysAgo: 76,
      rationale: 'Ship once every contributing factor is explained in plain words. The trust interviews were clear that a number with no reason loses confidence.',
      links: [{ title: 'Health score trust: themes and quotes', url: 'https://example.com/anchor-cx/research/health-score-trust' }],
    },
    { step: 'legal', answer: 'ready', daysAgo: 74, rationale: '', links: [{ title: 'Reviewed wording on how account data is used', url: 'https://example.com/anchor-cx/legal/health-score-data-use' }] },
    {
      step: 'documentation', answer: 'changes_needed', daysAgo: 72,
      rationale: 'The help article does not mention the 90-day window the score uses. Customer success will be asked about it on day one.',
      links: [{ title: 'Draft help article: how the health score is explained', url: 'https://example.com/anchor-cx/docs/health-score-explained' }],
    },
  ],
  // The final decision: a go with conditions, given while Documentation still asked for changes and Sales and Marketing had not answered, so the record shows it went past them.
  // It was given daysAgo days before the seed is loaded, and the 30 and 60 day review points have passed since.
  final: {
    step: 'final_decision', answer: 'go_with_conditions', daysAgo: 66,
    rationale: 'Ship now. The explanation is what customers asked for, and the help article gets its 90-day note before the first customer call.',
    links: [],
    open: [
      { step: 'documentation', state: 'changes_needed', rationale: 'The help article does not mention the 90-day window the score uses. Customer success will be asked about it on day one.' },
      { step: 'sales', state: 'waiting', rationale: null },
      { step: 'marketing', state: 'waiting', rationale: null },
    ],
  },
  // How the release is judged: a short list for the whole launch, each in the one-sentence format, with what the first two review points showed (readings are daysAgo days
  // before the seed is loaded). `covers` names the requirements a measure is about; none means the release as a whole. All of this is simulated until a data source is connected.
  measures: [
    { metricKind: 'adoption', detail: 'accounts that open the explanation on a renewal', comparison: 'reach', valueA: '60', valueB: null, unit: '% within 60 days', covers: ['R1', 'R2'],
      readings: [{ daysAgo: 6, value: '64', verdict: 'on_target', note: 'Most CSMs open it while preparing a renewal.' }] },
    { metricKind: 'tickets', detail: 'asking why a score changed', comparison: 'change', valueA: '48', valueB: '15', unit: 'a month', covers: ['R1'],
      readings: [{ daysAgo: 36, value: '29', verdict: 'too_early', note: 'First month: still falling.' }, { daysAgo: 6, value: '11', verdict: 'on_target', note: 'Below the goal across all accounts.' }] },
    { metricKind: 'engagement', detail: 'alerts ignored or muted', comparison: 'change', valueA: '70%', valueB: '30%', unit: '', covers: ['R4'],
      readings: [{ daysAgo: 6, value: '52%', verdict: 'too_early', note: 'Live for four weeks and falling.' }] },
    { metricKind: 'other', detail: 'escalations missed by the CSM', comparison: 'change', valueA: '9', valueB: '2', unit: 'a quarter', covers: ['R2'],
      readings: [{ daysAgo: 6, value: '2', verdict: 'on_target', note: 'No escalation was dropped last month.' }] },
    { metricKind: 'time_to_value', detail: 'to prepare a renewal', comparison: 'change', valueA: '40', valueB: '10', unit: 'minutes', covers: ['R3'], readings: [] },
  ],
};
