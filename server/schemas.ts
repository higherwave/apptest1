import { z } from 'zod'
import { ApiError } from './errors.js'

// Request bodies. The OpenAPI spec describes the same shapes; the contract tests keep them in step.
export const TINTS = ['cream', 'mint', 'yellow', 'coral', 'lavender', 'sky', 'blue', 'rose', 'peach', 'sand'] as const

export const METHOD_OPTIONS = ['Contextual (walk-through)', 'User Discussions', 'Usability Test', 'Support or CSM channels', 'Survey'] as const

// Journey stages every new study starts with; they are editable per study later.
// The journey stages every new project starts with. Neutral on purpose: the Platform Insights journey folds stages with the same name together
// across projects, so shared, general names roll up well, and a project can rename them to fit its own story.
export const DEFAULT_STAGES = ['Discover', 'Explore', 'Decide', 'Deliver', 'Follow up'] as const

const text = (max: number) => z.string().trim().max(max)
const optionalText = (max: number) => text(max).transform((v) => (v === '' ? null : v)).nullish().transform((v) => v ?? null)

export const participantSchema = z.object({
  name: text(120).min(1, 'Enter a name.'),
  role: optionalText(160),
  email: z.string().trim().min(1, 'Enter an email address.').pipe(z.email('Enter a valid email address.')),
  phone: optionalText(40),
  /** The customer account or prospect the participant belongs to. Left out (undefined) keeps what is saved; an empty string clears it. */
  account: text(160).transform((v) => (v === '' ? null : v)).nullish(),
  sessionMinutes: z.union([z.literal(30), z.literal(45), z.literal(60)], 'Choose 30 minutes, 45 minutes or 1 hour.').nullish().transform((v) => v ?? null),
})

// The project description: a short, high-level orientation for the whole project. Specifics live in the Test Plan's What to ask or observe tab.
const projectDescription = optionalText(2000)

export const createProjectSchema = z.object({
  name: text(120).min(1, 'Enter a project name.'),
  templateKey: z.enum(['usability', 'discovery', 'concept', 'blank']).default('blank'),
  methods: z.array(z.enum(METHOD_OPTIONS)).default([]),
  description: projectDescription,
  teamId: z.string().uuid().optional(),
  // Participants are their own step: a project can be made first and its participants added after.
  participants: z.array(participantSchema).default([]),
})
export type CreateProjectInput = z.infer<typeof createProjectSchema>

// Turns a validation failure into the API's 422 envelope, naming the first failing field.
export function parseBody<T extends z.ZodType>(schema: T, body: unknown): z.output<T> {
  const result = schema.safeParse(body)
  if (result.success) return result.data
  const issue = result.error.issues[0]
  const field = issue.path.map(String).join('.')
  throw new ApiError(422, 'validation_failed', issue.message, field || undefined)
}

// Saving the test plan page: name, methods, description and participants in one save. An existing participant keeps its
// id, so transcript speakers matched to it stay matched. Tasks have their own save.
export const savePlanSchema = z.object({
  name: text(120).min(1, 'Enter a project name.'),
  methods: z.array(z.enum(METHOD_OPTIONS)).default([]),
  description: projectDescription,
  // Left out, the participants are untouched (the Test Plan tabs do not edit them); sent, they replace the list and there must be at least one.
  participants: z.array(participantSchema.extend({ id: z.uuid().nullish().transform((v) => v ?? null) })).min(1, 'Add at least one participant.').optional(),
})
export type SavePlanInput = z.infer<typeof savePlanSchema>

export const saveTasksSchema = z.object({
  tasks: z.array(z.object({ prompt: text(500).min(1, 'Enter the question.'), areaId: z.uuid().nullish().transform((v) => v ?? null), followUps: z.array(text(500)).default([]).transform((a) => a.filter(Boolean)) })).max(50),
})
export type SaveTasksInput = z.infer<typeof saveTasksSchema>

export const PLATFORMS = ['zoom', 'meet', 'teams'] as const
export const saveTranscriptsSchema = z.object({
  transcripts: z
    .array(
      z.object({
        id: z.uuid().nullish().transform((v) => v ?? null),
        name: text(200).min(1, 'Enter a name.'),
        platform: z.enum(PLATFORMS).nullish().transform((v) => v ?? null),
        source: z.enum(['customer', 'team']).nullish().transform((v) => v ?? 'customer'),
        rawText: z.string().min(1, 'Paste or upload the transcript text.').max(500_000, 'This transcript is too long (500,000 characters at most).'),
      }),
    )
    .max(20, 'A project can hold up to 20 transcripts.'),
})
export type SaveTranscriptsInput = z.infer<typeof saveTranscriptsSchema>

// Edits to one theme. A key left out is untouched; null clears that edit (back to the analysis's suggestion).
const level = z.enum(['low', 'medium', 'high'])
export const themePatchSchema = z
  .object({
    title: text(200).transform((v) => (v === '' ? null : v)).nullable().optional(),
    stagePosition: z.number().int().min(0, 'Choose a stage.').nullable().optional(),
    priority: level.nullable().optional(),
    effort: z.number().int().min(1).max(3).nullable().optional(),
  })
  .refine((v) => Object.keys(v).length > 0, 'Send at least one change.')
export type ThemePatchInput = z.infer<typeof themePatchSchema>
export const THEME_CATEGORIES = ['pain_point', 'need', 'expectation', 'delight'] as const

// Requirements documents -----------------------------------------------------------------------------------
export const createSpecSchema = z.object({ name: text(120).optional() })
export const standaloneSpecSchema = z.object({
  name: text(120).min(1, 'Enter a name for the document.'),
  what: text(1000).min(1, 'Describe what you are specifying.'),
})
export const boardSyncSchema = z.object({ apply: z.boolean().optional() })
export const includeThemeSchema = z.object({ included: z.boolean() })
export const reopenSchema = z.object({ reason: text(1000).min(3, 'Say why the requirements are being returned to draft.') })
export const setupSchema = z.object({ status: z.enum(['done', 'skipped']), acknowledged: z.array(z.boolean()).max(10).optional() })
// Pulse
export const pulsePreviewSchema = z.object({ enabled: z.boolean() })
// Harmonic
export const timbreItemSchema = z.object({ value: text(200).min(1, 'Enter a value.') })
export const timbreChangesSchema = z.object({ changes: z.record(z.string().regex(/^(dark:)?[a-z][a-z0-9-]{0,60}$/), text(200).min(1, 'Enter a value.')) })
export const timbreReleaseSchema = z.object({ note: optionalText(500) })
// A Storybook link a team connects (step 2b): saved so people can find it; Harmonic never fetches it.
export const timbreStorybookSchema = z.object({
  name: text(200).min(1, 'Enter a name.'),
  url: text(2000).regex(/^https:\/\/\S+$/i, 'Enter a link that starts with https://.'),
})
// An answer to one stage of a design system version's approval (slice A5): the reason is required except for Approve (the service checks it).
export const timbreRuleFlagSchema = z.object({ flag: z.enum(['warn', 'block']) })
export const timbreRepoSchema = z.object({ repo: z.string().trim().min(1, 'Name the repo.').max(201), system: z.enum(['carbon', 'shadcn']).nullish() })
export const workApprovalAnswerSchema = z.object({ outcome: z.enum(['approve', 'request_changes', 'reject']), reason: optionalText(1000) })
export const timbreAnswerSchema = z.object({ stage: z.enum(['design', 'engineering', 'accessibility']), outcome: z.enum(['approve', 'request_changes', 'reject']), reason: optionalText(1000) })
const tag = text(40).min(1)
export const timbreMonitorPageSchema = z.object({
  name: text(160).min(1, 'Give the page a name.'),
  url: text(2000).regex(/^https?:\/\/\S+$/i, 'Enter a link that starts with http:// or https://.'),
  width: z.union([z.literal(1280), z.literal(1024)]).default(1280),
})
// Current work, slice 3: a change names only what it changes. takeOwnership makes the caller the design's owner.
export const currentWorkDesignPatchSchema = z.object({
  name: text(160).min(1, 'Give the design a name.'),
  status: z.enum(['exploring', 'in_review', 'set_aside']),
  tags: z.array(text(40).min(1)).max(12, 'Up to twelve tags.'),
  takeOwnership: z.literal(true),
  confirmChecks: z.literal(true),
  slackChannel: z.union([text(81), z.null()]),
}).partial()
export const currentWorkPublishTokenSchema = z.object({ label: optionalText(80) })
export const designWorkSchema = z.object({ versionId: z.union([z.string().uuid('Choose a version.'), z.null()]) })
export const workSettingsSchema = z.object({ productionRequired: z.boolean() })
export const workHandoffReportSchema = z.object({ branch: text(200).min(1), pullRequest: z.string().trim().max(300).regex(/^https:\/\/\S+$/, 'That is not a web address.').nullish(), pushed: z.boolean().optional() })
export const workFigmaSchema = z.object({ url: z.string().trim().max(300).regex(/^https:\/\/([a-z0-9-]+\.)?figma\.com\/\S*$/i, 'That is not a Figma address.').nullish() })
export const mcpClientSchema = z.object({ label: text(80).nullish() })
export const mcpAuthorizeSchema = z.object({ clientId: text(100).min(1), redirectUri: text(500).min(1), codeChallenge: text(128), codeChallengeMethod: text(10).optional(), state: text(500).optional(), decision: z.enum(['allow', 'deny']) })
export const currentWorkLinkSchema = z.object({ kind: z.enum(['permanent', 'expiring']) })
export const timbrePrototypeSchema = z.object({
  title: text(160).min(1, 'Enter a title.'),
  url: text(2000).regex(/^https?:\/\/\S+$/i, 'Enter a link that starts with http:// or https://.'),
  product: optionalText(80),
  pattern: optionalText(120),
  usageNotes: optionalText(4000),
  // The detail page's three cards: why it is useful, the design principles it follows, ways to extend it (up to eight short points each).
  why: optionalText(1000),
  principles: z.array(text(200).min(1)).max(8, 'Up to eight principles.').optional(),
  waysToExtend: z.array(text(200).min(1)).max(8, 'Up to eight ways to extend it.').optional(),
  status: z.enum(['exploring', 'chosen', 'built', 'retired']).default('exploring'),
  tags: z.array(tag).max(12).default([]),
  ownerId: z.string().uuid().nullish().transform((v) => v ?? null),
})
// A change names only what it changes: no defaults here, or leaving out status or tags would reset them.
export const timbrePrototypePatchSchema = timbrePrototypeSchema.extend({ status: z.enum(['exploring', 'chosen', 'built', 'retired']), tags: z.array(tag).max(12) }).partial()
export const timbreRuleSchema = z.object({
  name: text(120).min(1, 'Give the rule a name.'),
  template: text(40).min(1, 'Choose a template.'),
  params: z.record(z.string(), z.union([z.number(), z.string(), z.array(z.string().max(80)).max(40)])).default({}),
  severity: z.enum(['error', 'warning']),
  product: optionalText(80),
  enabled: z.boolean().optional(),
})
export const timbreDryRunSchema = timbreRuleSchema.omit({ enabled: true, name: true }).extend({ name: text(120).optional() })
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a date like 2026-11-20.').refine((d) => !Number.isNaN(Date.parse(d)), 'That is not a date.')
const signalKind = z.enum(['complaint', 'request', 'praise', 'question', 'other'])
const channel = z.enum(['slack', 'call_notes', 'salesforce', 'support_tickets'])
export const addSignalSchema = z.object({
  body: z.string().trim().min(1, 'Write what was said.').max(4000, 'That is too long for one signal.'),
  kind: signalKind.optional(),
  channel: channel.optional(),
  sourceLabel: optionalText(200),
  sourceUrl: optionalText(1000).refine((u) => u === null || /^https?:\/\//i.test(u), 'A link must start with http:// or https://.'),
  saidBy: optionalText(200),
  account: optionalText(200),
  occurredOn: isoDate.nullish().transform((v) => v ?? null),
})
export const importNotesSchema = z.object({
  text: z.string().trim().min(1, 'Paste some notes first.').max(200_000, 'That is too much to import at once.'),
  channel: channel.optional(),
  sourceLabel: optionalText(200),
  sourceUrl: optionalText(1000).refine((u) => u === null || /^https?:\/\//i.test(u), 'A link must start with http:// or https://.'),
  saidBy: optionalText(200),
  account: optionalText(200),
  occurredOn: isoDate.nullish().transform((v) => v ?? null),
})
export const updateSignalSchema = z.object({ status: z.enum(['new', 'kept', 'dismissed']).optional(), kind: signalKind.optional(), channel: channel.optional() }).refine((v) => v.status !== undefined || v.kind !== undefined || v.channel !== undefined, 'Say what to change.')
const CHANNEL_KEYS = ['slack', 'call_notes', 'salesforce', 'support_tickets']
export const pulseWeightsSchema = z.object({
  weights: z
    .record(z.string(), z.number().min(0, 'A weight cannot be negative.').max(5, 'A weight is at most 5.'))
    .refine((w) => Object.keys(w).length > 0, 'Give at least one weight.')
    .refine((w) => Object.keys(w).every((k) => CHANNEL_KEYS.includes(k)), 'Weights are set per channel: slack, call_notes, salesforce or support_tickets.'),
})
export const pulseViewerSchema = z.object({ canView: z.boolean() })
export const newSourceSchema = z.object({ name: text(80).min(1, 'Enter a Slack channel name.'), channel: channel.optional(), mode: z.enum(['keep', 'review']).optional() })
export const newOpportunitySourceSchema = z.object({
  fields: z.array(z.string().trim().regex(/^[A-Za-z][A-Za-z0-9_]{0,60}$/, 'A field name is its API name, such as NextStep or Loss_Reason__c.')).min(1, 'Name at least one field.').max(5, 'Up to five fields.'),
  scope: z.enum(['open', 'lost', 'both']).default('both'),
  amountField: z.string().trim().regex(/^[A-Za-z][A-Za-z0-9_]{0,60}$/, 'The amount field is an API name, such as Amount.').default('Amount'),
  mode: z.enum(['keep', 'review']).optional(),
})
export const newTicketSourceSchema = z.object({
  categories: z.array(z.string().trim().min(1).max(100)).max(10, 'Up to ten categories.').default([]),
})
export const DISMISS_REASONS = ['addressed', 'not_relevant', 'duplicate', 'other'] as const
export const dismissTopicSchema = z
  .object({ reason: z.enum(DISMISS_REASONS), comment: optionalText(500) })
  .superRefine((v, ctx) => {
    if (v.reason === 'other' && !v.comment) ctx.addIssue({ code: 'custom', path: ['comment'], message: 'Say why, in a few words.' })
  })
export const connectSlackSchema = z.object({ token: z.string().trim().min(1, 'Paste the Slack bot token.').max(400, 'That is too long to be a Slack token.') })
export const connectJiraSchema = z.object({
  baseUrl: z.string().trim().min(1, 'Enter the Jira address.').max(200),
  email: z.string().trim().min(1, 'Enter the Jira account email.').max(200),
  token: z.string().trim().min(1, 'Paste the Jira API token.').max(400),
  projectKey: z.string().trim().min(1, 'Enter the Jira project key.').max(20),
})
export const connectConfluenceSchema = z.object({
  spaceKey: z.string().trim().min(1, 'Enter the Confluence space key.').max(255),
  parentPageId: z.string().trim().max(19).nullish(),
})
export const connectSalesforceSchema = z.object({
  instanceUrl: z.string().trim().min(1, 'Enter the Salesforce address.').max(200),
  clientId: z.string().trim().min(1, 'Paste the consumer key.').max(300),
  clientSecret: z.string().trim().min(1, 'Paste the consumer secret.').max(400),
  arrField: z.string().trim().min(1, 'Enter the ARR field.').max(80),
})
export const connectSnowflakeSchema = z.object({
  account: z.string().trim().min(1, 'Enter the account identifier.').max(200),
  user: z.string().trim().min(1, 'Enter the service user.').max(255),
  privateKey: z.string().trim().min(1, 'Paste the private key.').max(8000, 'That is too long to be a private key.'),
  role: z.string().trim().min(1, 'Enter the role.').max(255),
  warehouse: z.string().trim().min(1, 'Enter the warehouse.').max(255),
  view: z.string().trim().min(1, 'Enter the view.').max(770),
})
export const connectHubspotSchema = z.object({ token: z.string().trim().min(1, 'Paste the HubSpot service key.').max(400, 'That is too long to be a HubSpot service key.'), portalId: optionalText(20) })
export const updateSourceSchema = z
  .object({ channel: channel.optional(), mode: z.enum(['keep', 'review']).optional(), enabled: z.boolean().optional() })
  .refine((v) => v.channel !== undefined || v.mode !== undefined || v.enabled !== undefined, 'Say what to change.')
export const pulseQuestionsSchema = z.object({ topicIds: z.array(z.string().uuid()).min(1, 'Choose at least one topic.').max(10, 'Choose up to ten topics.'), method: z.enum(METHOD_OPTIONS).default('User Discussions') })
export const pulseProjectSchema = z.object({
  name: text(120).min(1, 'Enter a project name.'),
  description: projectDescription,
  methods: z.array(z.enum(METHOD_OPTIONS)).default([]),
  topicIds: z.array(z.string().uuid()).min(1, 'Choose at least one topic.').max(10, 'Choose up to ten topics.'),
  questions: z.array(z.object({ prompt: text(500).min(1, 'A question cannot be empty.'), topicId: z.string().uuid().nullish().transform((v) => v ?? null) })).max(50),
})
export const updateTopicsSchema = z.object({ mode: z.enum(['attach', 'regroup']).default('attach') })
export const renameTopicSchema = z.object({ title: z.string().trim().min(1, 'A topic needs a name.').max(200, 'That name is too long.') })
export const mergeTopicSchema = z.object({ intoId: z.string().uuid('Choose a topic to merge into.') })
export const splitTopicSchema = z.object({ signalIds: z.array(z.string().uuid()).min(1, 'Choose at least one signal.').max(500), title: z.string().trim().min(1, 'The new topic needs a name.').max(200, 'That name is too long.') })
export const holdSchema = z.object({ projectId: z.string().nullish(), reason: text(1000).min(3, 'Say why the hold is being placed.') })
export const redoSchema = z.object({ instructions: text(500).min(1, 'Tell the agent what to change.') })
export const editStepSchema = z.object({ text: z.string().trim().min(1, 'The text cannot be empty.').max(5000, 'The text is too long.') })

// The board -----------------------------------------------------------------------------------------------------
// Members: an owner invites an email with a role, changes a role, or removes someone.
export const inviteMemberSchema = z.object({
  email: z.string().trim().toLowerCase().email().max(254),
  role: z.enum(['owner', 'editor', 'viewer']),
  /** From outside the company (outside counsel, a partner): a viewer whose access is limited to the launches they are asked to review. */
  external: z.boolean().optional(),
  /** Team id -> the person's role in that team. Left out, they start in the default team. An external person joins none. */
  teams: z.record(z.uuid(), z.enum(['owner', 'editor', 'viewer'])).optional(),
})
export const watchRolloutSchema = z.object({ accounts: z.array(z.string().min(1).max(200)).max(500).nullable() })
export const watchRulesSchema = z.object({ reset: z.literal(true).optional(), MIN_DAYS: z.number().optional(), MIN_BASELINE_SIGNALS: z.number().optional(), MIN_BASELINE_ACCOUNTS: z.number().optional(), IMPROVING_RATIO: z.number().optional(), WORSE_RATIO: z.number().optional() })
export const notificationPrefsSchema = z.object({ digestEnabled: z.boolean().optional(), alertsEnabled: z.boolean().optional(), weeklyDigestEnabled: z.boolean().optional(), launchResultsEnabled: z.boolean().optional(), timeZone: z.string().min(1).max(64).optional() })
export const notificationsReadSchema = z.object({ all: z.boolean().optional(), ids: z.array(z.uuid()).max(100).optional() })
export const teamMemberRoleSchema = z.object({ role: z.enum(['owner', 'editor', 'viewer']) })
// A person as the People panel saves it: their workspace role and/or their places in teams (team id -> role there). Whether someone is external is set when they are invited and never changed.
export const changeRoleSchema = z
  .object({ role: z.enum(['owner', 'editor', 'viewer']).optional(), teams: z.record(z.uuid(), z.enum(['owner', 'editor', 'viewer'])).optional() })
  .refine((v) => v.role !== undefined || v.teams !== undefined, 'Choose a role or the teams.')

// A launch (one per project): its setup, a reviewer's answer to a step, and a link to evidence.
const LAUNCH_ANSWERS = ['ready', 'ready_with_conditions', 'changes_needed', 'not_applicable', 'go', 'go_with_conditions', 'no_go'] as const
const isoDay = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a date like 2026-12-01.').refine((v) => !Number.isNaN(Date.parse(`${v}T00:00:00Z`)), 'That is not a date.')
export const createLaunchSchema = z.object({
  name: z.string().trim().max(120).optional(),
  targetDate: isoDay.nullish().transform((v) => v ?? null),
  briefNotes: z.string().max(8000).optional(),
})
export const setUpLaunchSchema = z.object({
  name: z.string().trim().min(1, 'A launch needs a name.').max(120).optional(),
  targetDate: isoDay.nullable().optional(),
  briefNotes: z.string().max(8000).optional(),
})
export const launchAnswerSchema = z.object({ answer: z.enum(LAUNCH_ANSWERS), rationale: z.string().trim().max(4000).default('') })
export const topicLinkSchema = z.object({ topicId: z.string().uuid(), state: z.enum(['confirmed', 'removed']) })
export const launchLinkSchema = z.object({ title: z.string().trim().max(120).optional(), url: z.string().trim().min(1, 'Enter a link.').max(2000) })

// Launch approvers (Settings, Approvals): one step as the panel shows it. Approver and backup are people (user ids); each team uses the workspace's, its own, or not the step.
const teamApprovalSchema = z.object({ mode: z.enum(['default', 'custom', 'off']), approver: z.uuid().nullable().optional(), backup: z.uuid().nullable().optional() })
export const approvalStepSchema = z.object({
  approver: z.uuid().nullable(),
  backup: z.uuid().nullable(),
  teams: z.record(z.uuid(), teamApprovalSchema).default({}),
})
export const reviewerAwaySchema = z.object({ unavailable: z.boolean() })
// Shared approvals settings (slice A4): who reviews one stage at one scope (every team when teamId is null), and whether a team uses a stage.
export const stageReviewersSchema = z.object({ teamId: z.string().uuid().nullable(), approvers: z.array(z.string().uuid()).max(20), backups: z.array(z.string().uuid()).max(20) })
export const stageUsedSchema = z.object({ used: z.boolean() })
export const teamSlackSchema = z.object({ channel: z.string().max(80).nullable() })
// A team as its panel saves it: name, Slack channel, people (member id -> role there) and projects moved to other teams (project id -> team id).
const teamRoles = z.record(z.uuid(), z.enum(['owner', 'editor', 'viewer']))
export const createTeamSchema = z.object({ name: z.string().trim().min(1, 'Enter a team name.').max(60), slackChannel: z.string().max(80).nullable().optional(), members: teamRoles.optional() })
export const saveTeamSchema = z
  .object({ name: z.string().trim().min(1, 'Enter a team name.').max(60).optional(), slackChannel: z.string().max(80).nullable().optional(), members: teamRoles.optional(), moveProjects: z.record(z.uuid(), z.uuid()).optional() })
  .refine((v) => Object.values(v).some((x) => x !== undefined), 'Nothing to save.')

// A launch's list of measures, replaced as a whole. Each is the one-sentence measure; the requirement keys it covers are optional.
export const launchMeasuresSchema = z.object({
  measures: z
    .array(
      z.object({
        id: z.string().nullish().transform((v) => v ?? null),
        metricKind: z.enum(['tickets', 'adoption', 'engagement', 'time_to_value', 'retention', 'feedback', 'other']),
        detail: optionalText(300),
        comparison: z.enum(['change', 'below', 'above', 'between', 'reach']),
        valueA: optionalText(60),
        valueB: optionalText(60),
        unit: optionalText(40),
        requirementKeys: z.array(z.string().trim().min(1).max(20)).max(60).default([]),
      }),
    )
    .max(12, 'A launch can have up to 12 measures. A short list is easier to follow up.'),
})

// One reading of a launch's measure: what was read, as of when, and how it went.
export const launchReadingSchema = z.object({
  on: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use the format YYYY-MM-DD.'),
  value: text(2000),
  verdict: z.enum(['worked', 'needs_attention', 'on_target', 'too_early']),
  note: optionalText(1000),
})

// A file of readings (measure, date, value), as text. `keep` names the measures whose status should stay as it is.
export const readingsFileSchema = z.object({ csv: z.string().max(200_000, 'The file is too large. Keep it to 1,000 rows.') })
export const importReadingsSchema = readingsFileSchema.extend({ keep: z.array(z.uuid()).max(12).default([]) })
export const saveSnowflakeSchema = z.object({ stamp: z.string().length(64), keep: z.array(z.uuid()).max(12).default([]) })
export const autoReadSchema = z.object({ on: z.boolean() })
export const confirmReadingsSchema = z.object({ seen: z.array(z.string().max(300)).max(200), accept: z.array(z.string().max(300)).max(200) })
export const sourceNameSchema = z.object({ name: z.string().trim().max(100, 'Keep the name to 100 characters.').regex(/^[^\u0000-\u001f]*$/, 'A name is one line.').nullable() })

// A design row: where the prototype is, what it looks like, and the notes. The picture is a small downscaled image sent as base64
// (at most about 600 KB of it); leaving `image` out keeps the current one, null removes it.
const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const
// POST /stories/:id/design/capture. `replace` lets the capture overwrite a picture a person uploaded (the Capture button; the automatic
// capture after a link is saved never sets it).
export const captureSchema = z.object({ replace: z.boolean().optional() }).default({})
// Adding an experience category. `force` is for a name that only resembles an existing area, when the person meant it.
export const createAreaSchema = z.object({
  name: text(60).min(2, 'Give the category a name of at least 2 characters.'),
  definition: optionalText(300),
  aliases: z.array(text(60)).max(12, 'Keep to 12 alternative names.').default([]),
  force: z.boolean().default(false),
})
export const updateAreaSchema = createAreaSchema.omit({ force: true })
export const mergeAreaSchema = z.object({ intoId: z.uuid('Choose the category to merge into.') })

export const acceptProposalSchema = z.object({ key: text(60), name: optionalText(60) })
export const dismissProposalSchema = z.object({ key: text(60) })
export const themeAreaSchema = z.object({ areaId: z.uuid().nullable() })

// A workflow (the service blueprint): saved whole, each stage with what good looks like, the signal to watch, the handoff and its backstage.
const optionalId = z.uuid().nullish().transform((v) => v ?? null)
export const workflowSchema = z.object({
  name: text(80).min(2, 'Give the workflow a name of at least 2 characters.'),
  description: optionalText(400),
  stages: z
    .array(
      z.object({
        id: optionalId,
        name: text(80).min(1, 'Give every stage a name.'),
        good: optionalText(300),
        signal: optionalText(300),
        handoff: optionalText(300),
        backstage: z
          .array(z.object({ id: optionalId, kind: z.enum(['Team', 'System', 'Process']), name: text(100).min(1, 'Give every backstage entry a name.'), owner: optionalText(100) }))
          .max(12, 'Keep to 12 backstage entries a stage.')
          .default([]),
      }),
    )
    .min(1, 'A workflow needs at least one stage.')
    .max(12, 'Keep to 12 stages.'),
})
export const projectWorkflowSchema = z.object({ workflowId: z.uuid().nullable() })
export const mapStageSchema = z.object({ position: z.number().int().min(0).max(50), workflowStageId: z.uuid().nullable() })

// A simulated Jira ticket made from a requirement. Everything is what a person chose in the Create ticket dialog.
export const createTicketSchema = z.object({
  // Only the simulation uses `project` (a connected Jira has the one project from its settings).
  project: text(80).regex(/^[A-Z][A-Z0-9]{1,9} · .{1,60}$/, 'Choose a project.').optional(),
  issueType: text(60).min(1),
  summary: text(255).min(1, 'A summary is required.'),
  description: text(20000).default(''),
  priority: text(40).min(1),
  assignee: text(80).min(1).default('Unassigned'),
  assigneeId: optionalText(80),
  labels: text(200).default(''),
  points: optionalText(6), // no longer sent by the dialog; kept so an older client still works
})

export const designSchema = z.object({
  prototypeUrl: text(2000)
    .refine((v) => v === '' || /^https?:\/\/[^\s]+$/i.test(v), 'Enter a link that starts with http:// or https://.')
    .transform((v) => (v === '' ? null : v))
    .nullish()
    .transform((v) => v ?? null),
  notes: optionalText(4000),
  image: z
    .object({ type: z.enum(IMAGE_TYPES), data: z.string().max(820_000, 'The picture is too large.').regex(/^[A-Za-z0-9+/]+={0,2}$/, 'The picture is not valid.') })
    .nullable()
    .optional(),
})
