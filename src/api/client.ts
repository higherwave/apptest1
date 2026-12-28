// Typed client for the API. Types come from openapi/openapi.yaml (npm run gen:api); every function here
// is one operation in that spec, and the MCP data-binding check will match hooks to these names.
import type { components, operations } from './schema'
import { getToken } from './token'
import { reportProblem } from '../shell/problems'

export type Project = components['schemas']['ProjectSummary']
export type ProjectTint = Project['color']
export type Me = components['schemas']['Me']

export class ApiRequestError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public field?: string,
    /** On a 409, the version the project is at now. */
    public current?: { version: number },
    /** Other fields of the error body: `existing` and `similar` on a duplicate area. */
    public extra: Record<string, any> = {},
  ) {
    super(message)
  }
}

type SendOptions = { method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'; body?: unknown; token?: string | null; version?: number }

// Every request carries the editing token when the tab has one. 204 responses have no body.
async function request<T>(path: string, { method = 'GET', body, token, version }: SendOptions = {}): Promise<T> {
  const bearer = token === undefined ? getToken() : token
  const res = await fetch(`/api/v1${path}`, {
    method,
    headers: {
      ...(bearer ? { authorization: `Bearer ${bearer}` } : {}),
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      ...(version !== undefined ? { 'if-match': String(version) } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  }).catch((e: unknown) => {
    reportProblem('request', `${method} ${path} could not reach the server`, String(e))
    throw e
  })
  const parsed = res.status === 204 ? null : await res.json().catch(() => null)
  if (res.status >= 500) reportProblem('request', `${method} ${path} answered ${res.status}${parsed?.error?.code ? ` (${parsed.error.code})` : ''}`, parsed?.error?.message ?? res.statusText)
  if (!res.ok) throw new ApiRequestError(res.status, parsed?.error?.code ?? 'unknown', parsed?.error?.message ?? res.statusText, parsed?.error?.field, parsed?.current, parsed ?? {})
  return parsed as T
}

// A file the server sends as a download (an export). Fetched with the same sign-in as every other request, so a refusal arrives as a plain error
// message, then handed to the browser to save. Resolves with the file's name.
export async function download(path: string): Promise<string> {
  const bearer = getToken()
  const res = await fetch(`/api/v1${path}`, { headers: bearer ? { authorization: `Bearer ${bearer}` } : {} }).catch((e: unknown) => {
    reportProblem('request', `GET ${path} could not reach the server`, String(e))
    throw e
  })
  if (!res.ok) {
    const parsed = await res.json().catch(() => null)
    if (res.status >= 500) reportProblem('request', `GET ${path} answered ${res.status}`, parsed?.error?.message ?? res.statusText)
    throw new ApiRequestError(res.status, parsed?.error?.code ?? 'unknown', parsed?.error?.message ?? res.statusText)
  }
  const blob = await res.blob()
  const name = /filename="([^"]+)"/.exec(res.headers.get('content-disposition') ?? '')?.[1] ?? 'download'
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = name
  document.body.append(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
  return name
}

export type Health = { status: 'ok'; time: string; version: string }
export type DatabaseHealth = { status: 'ok'; database: 'reachable'; migrations: number }

export const getHealth = () => request<Health>('/health')
export const getDatabaseHealth = () => request<DatabaseHealth>('/health/db')
export type AiStatus = components['schemas']['AiStatus']
export type Design = components['schemas']['Design']
export type DesignItem = components['schemas']['DesignItem']
export type DesignRequest = components['schemas']['DesignRequest']
export const getDesign = (projectId: string) => request<Design>(`/projects/${projectId}/design`)
// The row's version is 0 when nothing has been saved for the requirement yet.
export const saveDesignItem = (storyId: string, version: number, body: DesignRequest) => request<DesignItem>(`/stories/${storyId}/design`, { method: 'PUT', body, version })
// Takes the thumbnail from the saved prototype link, on the server. `replace` lets it overwrite a picture a person uploaded.
export const captureDesignImage = (storyId: string, replace = false) => request<DesignItem>(`/stories/${storyId}/design/capture`, { method: 'POST', body: replace ? { replace: true } : {} })
export const designImageUrl = (storyId: string, version: number) => `/api/v1/stories/${storyId}/design/image?v=${version}`

export type MeasureResults = components['schemas']['MeasureResults']
export const getMeasureResults = () => request<MeasureResults>('/measure/results')
// The row's version is 0 when nothing has been saved for the requirement yet.

export type NotificationPreferences = components['schemas']['NotificationPreferences']
export const getNotificationPreferences = () => request<NotificationPreferences>('/notifications/preferences')
export const saveNotificationPreferences = (body: { digestEnabled?: boolean; alertsEnabled?: boolean; weeklyDigestEnabled?: boolean; launchResultsEnabled?: boolean; timeZone?: string }) => request<null>('/notifications/preferences', { method: 'PUT', body })
export const sendReminderNow = () => request<{ outcome: 'sent' | 'nothing_left' | 'not_configured' | 'failed'; error?: string }>('/notifications/digest/test', { method: 'POST' })
export const sendTestAlert = () => request<{ outcome: 'sent' | 'no_topics' | 'not_configured' | 'held' | 'failed'; error?: string }>('/notifications/alerts/test', { method: 'POST' })
export const sendSampleDigest = () => request<{ outcome: 'sent' | 'no_topics' | 'not_configured' | 'held' | 'failed'; error?: string }>('/notifications/pulse-digest/test', { method: 'POST' })
export type Inbox = components['schemas']['Inbox']
export const listNotifications = () => request<Inbox>('/notifications')
export type MyNotifications = components['schemas']['MyNotifications']
export const getMyNotifications = (week: string | null) => request<MyNotifications>(`/notifications/weekly${week ? `?week=${encodeURIComponent(week)}` : ''}`)
export const markNotificationsRead = (body: { all?: boolean; ids?: string[] }) => request<null>('/notifications/read', { method: 'POST', body })
export const getAiStatus = () => request<AiStatus>('/ai/status')
export const getMe = (token?: string | null) => request<Me>('/me', { token })
export type SignInOption = components['schemas']['SignInOptionList']['data'][number]
export const getSignInOptions = () => request<components['schemas']['SignInOptionList']>('/sign-in-options')
export type UsageRow = components['schemas']['UsageRow']
export const listUsage = () => request<components['schemas']['UsageList']>('/usage').then((r) => r.data)
export type AuditEntry = components['schemas']['AuditEntry']
export type AuditGroup = AuditEntry['group']
export type AuditPage = components['schemas']['AuditPage']
// The admin audit log (owners only), a page at a time.
export const listAudit = (q: { group?: AuditGroup; teamId?: string; since?: string; cursor?: string }) => {
  const params = new URLSearchParams()
  if (q.group) params.set('group', q.group)
  if (q.teamId) params.set('teamId', q.teamId)
  if (q.since) params.set('since', q.since)
  if (q.cursor) params.set('cursor', q.cursor)
  const qs = params.toString()
  return request<AuditPage>(`/audit${qs ? `?${qs}` : ''}`)
}
export type Member = components['schemas']['Member']
export type MemberRole = Member['role']
// Experience categories: the shared list of what research is about.
export type Area = components['schemas']['Area']
export const listAreas = () => request<components['schemas']['AreaList']>('/areas')
export type AreaProposal = components['schemas']['AreaProposal']
export const listAreaProposals = () => request<components['schemas']['AreaProposalList']>('/areas/proposals').then((r) => r.data)
export const acceptAreaProposal = (key: string, name?: string) => request<components['schemas']['AcceptedAreaProposal']>('/areas/proposals/accept', { method: 'POST', body: { key, name: name ?? null } })
export const dismissAreaProposal = (key: string) => request<null>('/areas/proposals/dismiss', { method: 'POST', body: { key } })
export const createArea = (body: components['schemas']['CreateAreaRequest']) => request<Area>('/areas', { method: 'POST', body })
export const updateArea = (id: string, version: number, body: components['schemas']['UpdateAreaRequest']) => request<Area>(`/areas/${id}`, { method: 'PATCH', body, version })
export const mergeArea = (id: string, intoId: string) => request<Area>(`/areas/${id}/merge`, { method: 'POST', body: { intoId } })
export const retireArea = (id: string) => request<Area>(`/areas/${id}/retire`, { method: 'POST' })
export const listMembers = () => request<components['schemas']['MemberList']>('/members')
export const inviteMember = (input: components['schemas']['InviteMemberRequest']) => request<Member>('/members', { method: 'POST', body: input })
export type MemberChange = components['schemas']['ChangeMemberRequest']
export const changeMember = (id: string, body: MemberChange) => request<Member>(`/members/${id}`, { method: 'PATCH', body })
export const removeMember = (id: string) => request<null>(`/members/${id}`, { method: 'DELETE' })

// A launch: one per project, answered step by step by each step's reviewer.
export type LaunchDetail = components['schemas']['LaunchDetail']
export type LaunchStep = components['schemas']['LaunchStep']
export type LaunchAnswer = components['schemas']['LaunchAnswer']
export type LaunchListItem = components['schemas']['LaunchListItem']
export type ProjectLaunch = components['schemas']['ProjectLaunch']
export type LaunchAnswerInput = components['schemas']['LaunchAnswerRequest']
export type SetUpLaunchInput = components['schemas']['SetUpLaunchRequest']
export const getProjectLaunch = (projectId: string) => request<ProjectLaunch>(`/projects/${projectId}/launch`)
export const createLaunch = (projectId: string, body: components['schemas']['CreateLaunchRequest']) => request<LaunchDetail>(`/projects/${projectId}/launch`, { method: 'POST', body })
export const getLaunch = (id: string) => request<LaunchDetail>(`/launches/${id}`)
export const listLaunches = () => request<components['schemas']['LaunchList']>('/launches')
export const setUpLaunch = (id: string, body: SetUpLaunchInput) => request<LaunchDetail>(`/launches/${id}`, { method: 'PATCH', body })
export const answerLaunchStep = (id: string, step: string, body: LaunchAnswerInput) => request<LaunchDetail>(`/launches/${id}/steps/${step}`, { method: 'PUT', body })
export const addLaunchLink = (id: string, step: string, body: { title?: string; url: string }) => request<LaunchDetail>(`/launches/${id}/steps/${step}/links`, { method: 'POST', body })
export type LaunchRequestResult = components['schemas']['LaunchRequestResult']
export const requestLaunchAnswers = (id: string) => request<LaunchRequestResult>(`/launches/${id}/request`, { method: 'POST' })
export type LaunchSlackResult = components['schemas']['LaunchSlackResult']
export type Setup = components['schemas']['Setup']
export const getSetup = () => request<Setup>('/setup')
export const markSetup = (step: string, status: 'done' | 'skipped', acknowledged?: boolean[]) => request<Setup>(`/setup/${step}`, { method: 'PUT', body: { status, ...(acknowledged ? { acknowledged } : {}) } })
export type PulsePreview = components['schemas']['PulsePreview']
export type PulseSignal = components['schemas']['PulseSignal']
export type PulseSignalList = components['schemas']['PulseSignalList']
export type NewPulseSignal = components['schemas']['NewPulseSignal']
export type PulseStatus = PulseSignal['status']
export type PulseChannel = PulseSignal['channel']
export type PulseTopic = components['schemas']['PulseTopic']
export type PulseTopicList = components['schemas']['PulseTopicList']
export type PulseTopicDetail = components['schemas']['PulseTopicDetail']
export type PulseQuestion = components['schemas']['PulseQuestion']
export type PulseOrigin = components['schemas']['PulseOrigin']
export type PulseWeights = components['schemas']['PulseWeights']['weights']
export const getPulseDemo = () => request<PulsePreview>('/pulse/demo')
export const listAccounts = () => request<{ data: string[] }>('/accounts')
export type WatchRules = components['schemas']['WatchRules']
export const getWatchRules = () => request<WatchRules>('/launch-watch-rules')
export const saveWatchRules = (body: Record<string, number | boolean>) => request<WatchRules>('/launch-watch-rules', { method: 'PUT', body })
export const setPulseDemo = (enabled: boolean) => request<PulsePreview>('/pulse/demo', { method: 'PUT', body: { enabled } })
export const getPulsePreview = () => request<PulsePreview>('/pulse/preview')
export const setPulsePreview = (enabled: boolean) => request<PulsePreview>('/pulse/preview', { method: 'PUT', body: { enabled } })
// Harmonic: a team's design system and the prototype gallery.
export type TimbreDesignSystem = components['schemas']['TimbreDesignSystem']
export type TimbreItem = components['schemas']['TimbreItem']
export type TimbreContrast = components['schemas']['TimbreContrast']
export type TimbreVersion = components['schemas']['TimbreVersion']
export type TimbreChange = components['schemas']['TimbreChange']
export type TimbreCompare = components['schemas']['TimbreCompare']
export type TimbrePrototype = components['schemas']['TimbrePrototype']
export type TimbrePrototypeList = components['schemas']['TimbrePrototypeList']
export type TimbrePrototypeInput = components['schemas']['TimbrePrototypeInput']
export type TimbreSource = components['schemas']['TimbreSource']
export type TimbreSources = components['schemas']['TimbreSources']
export type TimbreImport = components['schemas']['TimbreImport']
export type TimbreImportSummary = components['schemas']['TimbreImportSummary']
export const listTimbreSources = () => request<TimbreSources>('/timbre/sources')
export const addTimbreStorybook = (body: { name: string; url: string }) => request<TimbreSource>('/timbre/sources', { method: 'POST', body })
export const removeTimbreSource = (id: string) => request<void>(`/timbre/sources/${id}`, { method: 'DELETE' })
/** Uploads the results file `design-rules import` wrote (parsed JSON); the server reads it strictly. */
export const uploadTimbreImport = (file: unknown) => request<TimbreImport>('/timbre/imports', { method: 'POST', body: file })
export const getTimbreImport = (id: string) => request<TimbreImport>(`/timbre/imports/${id}`)
export const submitTimbreImport = (id: string) => request<TimbreImport>(`/timbre/imports/${id}/submit`, { method: 'POST' })
export const getTimbreDemo = () => request<PulsePreview>('/timbre/demo')
export const setTimbreDemo = (enabled: boolean) => request<PulsePreview>('/timbre/demo', { method: 'PUT', body: { enabled } })
export const getTimbrePreview = () => request<PulsePreview>('/timbre/preview')
export const setTimbrePreview = (enabled: boolean) => request<PulsePreview>('/timbre/preview', { method: 'PUT', body: { enabled } })
export const checkTimbreChanges = (changes: Record<string, string>) => request<{ errors: Record<string, string> }>('/timbre/design-system/check', { method: 'POST', body: { changes } })
export const setTimbreItems = (changes: Record<string, string>) => request<TimbreDesignSystem>('/timbre/design-system/items', { method: 'PUT', body: { changes } })
export const getTimbreDesignSystem = () => request<TimbreDesignSystem>('/timbre/design-system')
export const setTimbreItem = (id: string, value: string) => request<TimbreDesignSystem>(`/timbre/design-system/items/${encodeURIComponent(id)}`, { method: 'PUT', body: { value } })
export const clearTimbreItem = (id: string) => request<TimbreDesignSystem>(`/timbre/design-system/items/${encodeURIComponent(id)}`, { method: 'DELETE' })
export const discardTimbreDraft = () => request<TimbreDesignSystem>('/timbre/design-system/discard', { method: 'POST' })
// Every release goes through approval (slice A5): asking returns the opened approval; the last approval writes the version.
export type TimbreApproval = components['schemas']['TimbreApproval']
export type TimbreWithApproval = components['schemas']['TimbreWithApproval']
export type TimbreAnswer = { stage: string; outcome: 'approve' | 'request_changes' | 'reject'; reason?: string | null }
export const releaseTimbre = (note: string | null) => request<TimbreWithApproval>('/timbre/design-system/release', { method: 'POST', body: { note } })
export const getTimbreApproval = () => request<{ approval: TimbreApproval | null }>('/timbre/approval')
export const answerTimbreApproval = (answer: TimbreAnswer) => request<TimbreWithApproval>('/timbre/approval/answers', { method: 'POST', body: answer })
export const withdrawTimbreApproval = () => request<TimbreWithApproval>('/timbre/approval/withdraw', { method: 'POST' })
export const listTimbreVersions = () => request<{ versions: TimbreVersion[] }>('/timbre/versions')
export const compareTimbreVersions = (from: number, to: number | 'draft') => request<TimbreCompare>(`/timbre/versions/compare?from=${from}&to=${to}`)
export const restoreTimbreVersion = (n: number) => request<TimbreWithApproval>(`/timbre/versions/${n}/restore`, { method: 'POST' })
export type SignalOrigin = 'auto' | 'manual'
const query = (params: Record<string, string | undefined>) => {
  const q = Object.entries(params).filter((e): e is [string, string] => !!e[1]).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&')
  return q ? `?${q}` : ''
}
export type TimbreHome = components['schemas']['TimbreHome']
export type TimbreSearchResult = components['schemas']['TimbreSearchResult']
export const getTimbreHome = () => request<TimbreHome>('/timbre/home')
export const searchTimbre = (q: string) => request<{ results: TimbreSearchResult[] }>(`/timbre/search${query({ q })}`)
export type TimbreFilter = { status?: string; owner?: string; product?: string; pattern?: string; tag?: string; q?: string }
export const listTimbrePrototypes = (f: TimbreFilter = {}) => request<TimbrePrototypeList>(`/timbre/prototypes${query(f)}`)
export const getTimbrePrototype = (id: string) => request<TimbrePrototype>(`/timbre/prototypes/${id}`)
export const createTimbrePrototype = (body: Partial<TimbrePrototypeInput>) => request<TimbrePrototype>('/timbre/prototypes', { method: 'POST', body })
export const updateTimbrePrototype = (id: string, body: Partial<TimbrePrototypeInput>) => request<TimbrePrototype>(`/timbre/prototypes/${id}`, { method: 'PATCH', body })
export const deleteTimbrePrototype = (id: string) => request<void>(`/timbre/prototypes/${id}`, { method: 'DELETE' })
export type TimbreCheck = components['schemas']['TimbreCheck']
export type TimbreFinding = components['schemas']['TimbreFinding']
export type TimbreRule = components['schemas']['TimbreRule']
export type TimbreRules = components['schemas']['TimbreRules']
export type TimbreCustomRule = components['schemas']['TimbreCustomRule']
export type TimbreRuleInput = components['schemas']['TimbreRuleInput']
export type TimbreTemplate = components['schemas']['TimbreTemplate']
export type TimbreDryRun = components['schemas']['TimbreDryRun']
export const getTimbreRules = () => request<TimbreRules>('/timbre/rules')
export type TimbreGaps = components['schemas']['TimbreGaps']
export type TimbreGap = TimbreGaps['gaps'][number]
export const getTimbreGaps = () => request<TimbreGaps>('/timbre/gaps')
export type RuleFlag = 'warn' | 'block'
export type RuleSetRow = TimbreRules['ruleSet'][number]
export const setTimbreRuleFlag = (rule: string, flag: RuleFlag) => request<TimbreRules & { result: 'set' | 'unchanged' }>(`/timbre/rules/flags/${rule}`, { method: 'PUT', body: { flag } })
export type TimbreRepoToken = components['schemas']['TimbreRepoToken']
export type TimbreCiRun = components['schemas']['TimbreCiRun']
export type TimbreRunDetail = TimbreCiRun & { truncated: boolean; rules: { rule: string; title: string; mode: 'warn' | 'enforce'; count: number; files: { file: string; lines: number[]; count: number }[] }[] }
export const listTimbreRepos = () => request<{ repos: TimbreRepoToken[] }>('/timbre/repos')
export const createTimbreRepoToken = (repo: string, system: 'carbon' | 'shadcn' | null) => request<TimbreRepoToken & { token: string }>('/timbre/repos', { method: 'POST', body: { repo, system } })
export const revokeTimbreRepoToken = (id: string) => request<void>(`/timbre/repos/${id}`, { method: 'DELETE' })
export const removeRevokedTimbreRepoToken = (id: string) => request<void>(`/timbre/repos/${id}/remove`, { method: 'POST' })
export const listTimbreRuns = () => request<{ runs: TimbreCiRun[] }>('/timbre/runs')
export const getTimbreRun = (id: string) => request<TimbreRunDetail>(`/timbre/runs/${id}`)
export const createTimbreRule = (body: TimbreRuleInput) => request<TimbreCustomRule>('/timbre/rules/custom', { method: 'POST', body })
export const updateTimbreRule = (id: string, body: TimbreRuleInput) => request<TimbreCustomRule>(`/timbre/rules/custom/${id}`, { method: 'PUT', body })
export const deleteTimbreRule = (id: string) => request<void>(`/timbre/rules/custom/${id}`, { method: 'DELETE' })
export const dryRunTimbreRule = (body: TimbreRuleInput) => request<TimbreDryRun>('/timbre/rules/dry-run', { method: 'POST', body })
export type MonitorPage = components['schemas']['MonitorPage']
export type MonitorTrendPoint = { at: string; pages: number; findings: number; cleanPages: number }
export type MonitorRun = { week: string; at: string; total: number; failed: number; findings: number; findingsBefore: number | null; slipped: MonitorRef[]; rulesChanged: MonitorRef[]; improved: MonitorRef[]; unreachable: MonitorRef[] }
export type MonitorRef = { id: string; name: string }
export type MonitorWeekly = { enabled: boolean; lastRun: MonitorRun | null }
export const setMonitorWeekly = (enabled: boolean) => request<{ enabled: boolean }>('/timbre/monitor/weekly', { method: 'PUT', body: { enabled } })
export const setMonitorDarkChecks = (enabled: boolean) => request<{ enabled: boolean }>('/timbre/monitor/dark-checks', { method: 'PUT', body: { enabled } })
export type MonitorPageDetail = components['schemas']['MonitorPageDetail']
export const getMonitorPage = (id: string) => request<MonitorPageDetail>(`/timbre/monitor/pages/${id}`)
export const listMonitorPages = () => request<{ pages: MonitorPage[]; trend: MonitorTrendPoint[]; weekly: MonitorWeekly; darkChecks: boolean }>('/timbre/monitor/pages')
export const addMonitorPage = (body: { name: string; url: string; width: 1280 | 1024 }) => request<MonitorPage>('/timbre/monitor/pages', { method: 'POST', body })
export const removeMonitorPage = (id: string) => request<void>(`/timbre/monitor/pages/${id}`, { method: 'DELETE' })
export const checkMonitorPage = (id: string) => request<MonitorPage>(`/timbre/monitor/pages/${id}/check`, { method: 'POST' })
// Harmonic Current work: designs uploaded as static folders, their versions, and expiring links that open a version on the preview host.
export type WorkDesign = components['schemas']['WorkDesign']
export type WorkVersion = WorkDesign['versions'][number]
export type WorkLink = { id: string; kind: 'permanent' | 'expiring'; url: string; expiresAt: string | null }
export const getWorkDesign = (id: string) => request<WorkDesign>(`/current-work/designs/${id}`)
export type WorkDesignList = operations['listWorkDesigns']['responses']['200']['content']['application/json']
export type WorkStatus = components['schemas']['WorkDesignStatus']
export type WorkFilter = { q?: string; status?: string; owner?: string; tag?: string }
export const listWorkDesigns = (f: WorkFilter) => {
  const q = new URLSearchParams(Object.entries(f).filter(([, v]) => !!v) as [string, string][]).toString()
  return request<WorkDesignList>(`/current-work/designs${q ? `?${q}` : ''}`)
}
export type WorkDesignChange = { name?: string; status?: WorkStatus; tags?: string[]; takeOwnership?: true; confirmChecks?: true; slackChannel?: string | null }
export const updateWorkDesign = (id: string, body: WorkDesignChange) => request<WorkDesign>(`/current-work/designs/${id}`, { method: 'PATCH', body })
export const createWorkLink = (versionId: string, kind: 'permanent' | 'expiring') => request<WorkLink>(`/current-work/versions/${versionId}/links`, { method: 'POST', body: { kind } })
export const downloadWorkVersion = (versionId: string) => download(`/current-work/versions/${versionId}/download`)
export type WorkCheckResult = components['schemas']['WorkVersionCheckResult']
export type WorkDataFlag = components['schemas']['WorkDataFlag']
// Slice 6: final versions, and a requirement's design chosen from them in the Design step.
export const markWorkFinal = (versionId: string) => request<WorkDesign>(`/current-work/versions/${versionId}/final`, { method: 'POST' })
export const unmarkWorkFinal = (versionId: string) => request<WorkDesign>(`/current-work/versions/${versionId}/final`, { method: 'DELETE' })
// Slice 8: the workspace's design storage, deleting a design (owners; to the Trash), and the log (owners).
export type WorkStorage = { usedBytes: number; limitBytes: number }
export const getWorkStorage = () => request<WorkStorage>('/current-work/storage')
export type WorkLogEntry = operations['getWorkLog']['responses']['200']['content']['application/json']['entries'][number]
export type WorkLogFilter = NonNullable<operations['getWorkLog']['parameters']['query']>
export const getWorkLog = (filter: WorkLogFilter = {}) => {
  const query = new URLSearchParams(Object.entries(filter).filter((e): e is [string, string] => !!e[1])).toString()
  return request<operations['getWorkLog']['responses']['200']['content']['application/json']>(`/current-work/audit${query ? `?${query}` : ''}`)
}
export const deleteWorkDesign = (id: string) => request<void>(`/current-work/designs/${id}`, { method: 'DELETE' })
// Slice 9b: handing a final version off to engineering (the command opens the pull request from the customer's machine) and the workspace's one setting.
export type WorkSettings = components['schemas']['WorkSettings']
export const getWorkSettings = () => request<WorkSettings>('/current-work/settings')
export const updateWorkSettings = (body: WorkSettings) => request<WorkSettings>('/current-work/settings', { method: 'PATCH', body })
// Slice 10: Figma as a one-way backup: a released version's tokens as a file, and a note that a final version was sent.
export const downloadFigmaTokens = (number: number) => download(`/timbre/versions/${number}/figma`)
export const recordWorkFigma = (versionId: string, url: string | null) => request<WorkDesign>(`/current-work/versions/${versionId}/figma`, { method: 'POST', body: { url } })
// Slice 12: the hosted MCP server for Claude on the web and in the desktop app: connectors owners make, and the consent page.
export type McpClient = components['schemas']['McpClient']
export const listMcpClients = () => request<{ clients: McpClient[] }>('/mcp/clients')
export const createMcpClient = (label: string | null) => request<McpClient & { clientSecret: string }>('/mcp/clients', { method: 'POST', body: { label } })
export const revokeMcpClient = (id: string) => request<void>(`/mcp/clients/${id}`, { method: 'DELETE' })
export type McpAuthorizeParams = { clientId: string; redirectUri: string; codeChallenge: string; codeChallengeMethod?: string; state?: string }
export const describeMcpAuthorization = (clientId: string, redirectUri: string) => request<{ connector: string; workspace: string; scope: string }>(`/mcp/authorize?client_id=${encodeURIComponent(clientId)}&redirect_uri=${encodeURIComponent(redirectUri)}`)
export const answerMcpAuthorization = (p: McpAuthorizeParams & { decision: 'allow' | 'deny' }) => request<{ redirectTo: string }>('/mcp/authorize', { method: 'POST', body: p })
// Slice 7: production and gallery approval of a final version, on the design's page.
export type WorkApprovalKind = 'production' | 'gallery'
export type WorkApproval = components['schemas']['WorkApproval']
export const askWorkApproval = (versionId: string, kind: WorkApprovalKind) => request<WorkDesign>(`/current-work/versions/${versionId}/approvals/${kind}`, { method: 'POST' })
export const answerWorkApproval = (versionId: string, kind: WorkApprovalKind, body: { outcome: 'approve' | 'request_changes' | 'reject'; reason?: string }) =>
  request<WorkDesign>(`/current-work/versions/${versionId}/approvals/${kind}/answers`, { method: 'POST', body })
export const withdrawWorkApproval = (versionId: string, kind: WorkApprovalKind) => request<WorkDesign>(`/current-work/versions/${versionId}/approvals/${kind}/withdraw`, { method: 'POST' })
export const getWorkVersion = (versionId: string) => request<{ designId: string; number: number }>(`/current-work/versions/${versionId}`)
export type WorkFinalDesign = operations['listWorkFinals']['responses']['200']['content']['application/json']['designs'][number]
export const listWorkFinals = () => request<{ designs: WorkFinalDesign[] }>('/current-work/finals')
export const chooseDesignWork = (storyId: string, versionId: string | null) => request<DesignItem>(`/stories/${storyId}/design/work`, { method: 'PUT', body: { versionId } })
export const checkWorkVersion = (versionId: string) => request<WorkCheckResult>(`/current-work/versions/${versionId}/check`, { method: 'POST' })
export type WorkPublishToken = components['schemas']['WorkPublishToken']
export const listWorkPublishTokens = () => request<{ tokens: WorkPublishToken[] }>('/current-work/publish-tokens')
export const createWorkPublishToken = (label: string | null) => request<WorkPublishToken & { token: string }>('/current-work/publish-tokens', { method: 'POST', body: { label } })
export const revokeWorkPublishToken = (id: string) => request<void>(`/current-work/publish-tokens/${id}`, { method: 'DELETE' })
export const checkTimbrePrototype = (id: string) => request<TimbreCheck>(`/timbre/prototypes/${id}/check`, { method: 'POST' })
export const listTimbreChecks = (id: string) => request<{ checks: TimbreCheck[] }>(`/timbre/prototypes/${id}/checks`)
/** A check's picture, fetched with the same sign-in as every other request (an img tag would send none in a tab that signs in with a token) and handed back as an address the page can show. */
export async function workVersionPicture(versionId: string): Promise<string> {
  const bearer = getToken()
  const res = await fetch(`/api/v1/current-work/versions/${versionId}/picture`, { headers: bearer ? { authorization: `Bearer ${bearer}` } : {} })
  if (!res.ok) throw new ApiRequestError(res.status, 'image_unavailable', 'The picture is not available.')
  return URL.createObjectURL(await res.blob())
}
export async function timbreCheckImage(id: string, checkId: string): Promise<string> {
  const bearer = getToken()
  const res = await fetch(`/api/v1/timbre/prototypes/${id}/checks/${checkId}/image`, { headers: bearer ? { authorization: `Bearer ${bearer}` } : {} })
  if (!res.ok) throw new ApiRequestError(res.status, 'image_unavailable', 'The picture is not available.')
  return URL.createObjectURL(await res.blob())
}
export const listPulseSignals = (status?: PulseStatus, origin?: SignalOrigin) => request<PulseSignalList>(`/pulse/signals${query({ status, origin })}`)
export const addPulseSignal = (body: NewPulseSignal) => request<PulseSignal>('/pulse/signals', { method: 'POST', body })
export const importPulseNotes = (body: { text: string; channel?: PulseChannel; sourceLabel?: string | null; sourceUrl?: string | null; saidBy?: string | null; account?: string | null; occurredOn?: string | null }) => request<{ created: number; skipped: number; duplicates: number }>('/pulse/signals/import', { method: 'POST', body })
export const listPulseTopics = (origin?: SignalOrigin) => request<PulseTopicList>(`/pulse/topics${query({ origin })}`)
export const updatePulseTopics = (mode: 'attach' | 'regroup' = 'attach') => request<PulseTopicList>('/pulse/topics/update', { method: 'POST', body: { mode } })
export const renamePulseTopic = (id: string, title: string) => request<PulseTopicList>(`/pulse/topics/${id}`, { method: 'PATCH', body: { title } })
export type DismissReason = 'addressed' | 'not_relevant' | 'duplicate' | 'other'
export const dismissPulseTopic = (id: string, body: { reason: DismissReason; comment?: string | null }) => request<PulseTopicList>(`/pulse/topics/${id}/dismiss`, { method: 'POST', body })
export const mergePulseTopic = (id: string, intoId: string) => request<PulseTopicList>(`/pulse/topics/${id}/merge`, { method: 'POST', body: { intoId } })
export const getPulseTopic = (id: string, origin?: SignalOrigin) => request<PulseTopicDetail>(`/pulse/topics/${id}${query({ origin })}`)
export const suggestPulseQuestions = (topicIds: string[], method: string) => request<{ questions: PulseQuestion[] }>('/pulse/questions', { method: 'POST', body: { topicIds, method } })
export const createPulseProject = (body: { name: string; description: string | null; methods: string[]; topicIds: string[]; questions: { prompt: string; topicId: string | null }[] }) => request<{ projectId: string }>('/pulse/projects', { method: 'POST', body })
export const getPulseOrigin = (projectId: string) => request<PulseOrigin>(`/pulse/origin/${projectId}`)
export const getPulseWeights = () => request<components['schemas']['PulseWeights']>('/pulse/weights')
export const setPulseWeights = (weights: Partial<PulseWeights>) => request<components['schemas']['PulseWeights']>('/pulse/weights', { method: 'PUT', body: { weights } })
export type PulseViewers = components['schemas']['PulseViewers']
export const listPulseViewers = () => request<PulseViewers>('/pulse/viewers')
export const setPulseViewer = (userId: string, canView: boolean) => request<PulseViewers>(`/pulse/viewers/${userId}`, { method: 'PUT', body: { canView } })
export type PulseSalesforce = components['schemas']['PulseSalesforce']
export const getPulseSalesforce = () => request<PulseSalesforce>('/pulse/salesforce')
export const syncPulseSalesforce = () => request<PulseSalesforce>('/pulse/salesforce/sync', { method: 'POST' })
export type PulseSource = components['schemas']['PulseSource']
export type PulseSourceList = components['schemas']['PulseSourceList']
export const listPulseSources = () => request<PulseSourceList>('/pulse/sources')
export const addPulseSource = (body: components['schemas']['NewPulseSource']) => request<PulseSource>('/pulse/sources', { method: 'POST', body })
export const addPulseOpportunitySource = (body: components['schemas']['NewPulseOpportunitySource']) => request<PulseSource>('/pulse/sources/opportunities', { method: 'POST', body })
export type PulseHubspot = components['schemas']['PulseHubspot']
export type Connections = components['schemas']['Connections']
export const getConnections = () => request<Connections>('/connections')
export const connectSlack = (body: components['schemas']['ConnectSlack']) => request<Connections>('/connections/slack', { method: 'PUT', body })
export const connectJira = (body: components['schemas']['ConnectJira']) => request<Connections>('/connections/jira', { method: 'PUT', body })
export const connectSalesforce = (body: components['schemas']['ConnectSalesforce']) => request<Connections>('/connections/salesforce', { method: 'PUT', body })
export const connectConfluence = (body: components['schemas']['ConnectConfluence']) => request<Connections>('/connections/confluence', { method: 'PUT', body })
export const connectSnowflake = (body: components['schemas']['ConnectSnowflake']) => request<Connections>('/connections/snowflake', { method: 'PUT', body })
export const checkSnowflake = () => request<{ ok: boolean; names: number; latest: string | null; error: string | null }>('/connections/snowflake/check', { method: 'POST' })
export const disconnectConnection = (kind: 'slack' | 'jira' | 'salesforce' | 'confluence' | 'snowflake') => request<Connections>(`/connections/${kind}`, { method: 'DELETE' })
export const getPulseHubspot = () => request<PulseHubspot>('/pulse/hubspot')
export const connectPulseHubspot = (body: components['schemas']['ConnectPulseHubspot']) => request<PulseHubspot>('/pulse/hubspot', { method: 'PUT', body })
export const disconnectPulseHubspot = () => request<PulseHubspot>('/pulse/hubspot', { method: 'DELETE' })
export const checkPulseHubspot = () => request<PulseHubspot>('/pulse/hubspot/check', { method: 'POST' })
export const addPulseTicketSource = (body: components['schemas']['NewPulseTicketSource']) => request<PulseSource>('/pulse/sources/tickets', { method: 'POST', body })
export const updatePulseSource = (id: string, body: components['schemas']['UpdatePulseSource']) => request<PulseSource>(`/pulse/sources/${id}`, { method: 'PATCH', body })
export const removePulseSource = (id: string) => request<null>(`/pulse/sources/${id}`, { method: 'DELETE' })
export const checkPulseSource = (id: string) => request<{ added: number; error: string | null; duplicates: number }>(`/pulse/sources/${id}/check`, { method: 'POST' })
export const updatePulseSignal = (id: string, body: { status?: PulseStatus; kind?: PulseSignal['kind']; channel?: PulseChannel }) => request<PulseSignal>(`/pulse/signals/${id}`, { method: 'PATCH', body })
export type LaunchSuccess = components['schemas']['LaunchSuccess']
export type TopicLinks = components['schemas']['TopicLinks']
export const getTopicLinks = (projectId: string) => request<TopicLinks>(`/projects/${projectId}/topic-links`)
export const setTopicLink = (projectId: string, body: components['schemas']['TopicLinkRequest']) => request<TopicLinks>(`/projects/${projectId}/topic-links`, { method: 'PUT', body })
export const getLaunchSuccess = (id: string) => request<LaunchSuccess>(`/launches/${id}/success`)
export type LaunchMeasure = components['schemas']['LaunchMeasure']
export type LaunchMeasuresRequest = components['schemas']['LaunchMeasuresRequest']
export type LaunchReadingRequest = components['schemas']['LaunchReadingRequest']
export const saveLaunchReading = (id: string, measureId: string, body: LaunchReadingRequest) => request<LaunchSuccess>(`/launches/${id}/measures/${measureId}/reading`, { method: 'PUT', body })
export type ReadingsPreview = components['schemas']['ReadingsPreview']
export const previewReadingsFile = (id: string, csv: string) => request<ReadingsPreview>(`/launches/${id}/readings/preview`, { method: 'POST', body: { csv } })
export const importReadingsFile = (id: string, csv: string, keep: string[]) => request<LaunchSuccess>(`/launches/${id}/readings/import`, { method: 'POST', body: { csv, keep } })
export type LaunchSnowflake = components['schemas']['LaunchSnowflake']
export type SnowflakePreview = components['schemas']['SnowflakePreview']
export type LaunchAutoRead = components['schemas']['LaunchAutoRead']
export const setLaunchAutoRead = (id: string, on: boolean) => request<LaunchAutoRead>(`/launches/${id}/snowflake/auto`, { method: 'PUT', body: { on } })
export const confirmScheduledReadings = (id: string, seen: string[], accept: string[]) => request<LaunchSuccess>(`/launches/${id}/snowflake/confirm`, { method: 'POST', body: { seen, accept } })
export const getLaunchSnowflake = (id: string) => request<LaunchSnowflake>(`/launches/${id}/snowflake`)
export const saveMeasureSourceName = (id: string, measureId: string, name: string | null) => request<LaunchSuccess>(`/launches/${id}/measures/${measureId}/source-name`, { method: 'PUT', body: { name } })
export const previewSnowflakeReadings = (id: string) => request<SnowflakePreview>(`/launches/${id}/snowflake/preview`, { method: 'POST' })
export const importSnowflakeReadings = (id: string, stamp: string, keep: string[]) => request<LaunchSuccess>(`/launches/${id}/snowflake/import`, { method: 'POST', body: { stamp, keep } })
export const setWatchRollout = (id: string, accounts: string[] | null) => request<LaunchSuccess>(`/launches/${id}/watch/rollout`, { method: 'PUT', body: { accounts } })
export const saveLaunchMeasures = (id: string, version: number, body: LaunchMeasuresRequest) => request<LaunchSuccess>(`/launches/${id}/measures`, { method: 'PUT', body, version })
export const startLaunchSlackThread = (id: string) => request<LaunchSlackResult>(`/launches/${id}/slack`, { method: 'POST' })
export type SlackConnection = components['schemas']['SlackConnection']
export type SlackConnectCode = components['schemas']['SlackConnectCode']
export const getMySlack = () => request<SlackConnection>('/me/slack')
export const createSlackConnectCode = () => request<SlackConnectCode>('/me/slack/code', { method: 'POST' })
export const disconnectMySlack = () => request<SlackConnection>('/me/slack', { method: 'DELETE' })
export const removeLaunchLink = (id: string, linkId: string) => request<LaunchDetail>(`/launches/${id}/links/${linkId}`, { method: 'DELETE' })

// Launch approvers: who approves each step, for the workspace and per team, and the away switch.
export type ApprovalsOverview = components['schemas']['ApprovalsOverview']
export type ApprovalStep = components['schemas']['ApprovalStep']
export type ApprovalPerson = components['schemas']['ApprovalPerson']
export type ApprovalTeamCell = components['schemas']['ApprovalTeamCell']
export type ApprovalStepInput = components['schemas']['ApprovalStepRequest']
export const getApprovals = () => request<ApprovalsOverview>('/approvals')
// The shared approvals service (slices A3a, A4): what waits on me across kinds of item, and who reviews each stage of a kind of item.
export type ApprovalWaitingItem = components['schemas']['ApprovalWaitingItem']
export type ApprovalSettings = components['schemas']['ApprovalSettings']
export const getApprovalsWaiting = () => request<{ data: ApprovalWaitingItem[] }>('/approvals/waiting')
export const getApprovalSettings = (type: string) => request<ApprovalSettings>(`/approval-workflows/${encodeURIComponent(type)}`)
export const setStageReviewers = (type: string, stage: string, body: { teamId: string | null; approvers: string[]; backups: string[] }) =>
  request<ApprovalSettings>(`/approval-workflows/${encodeURIComponent(type)}/stages/${encodeURIComponent(stage)}/reviewers`, { method: 'PUT', body })
export const saveApprovalStep = (step: string, input: ApprovalStepInput) => request<ApprovalsOverview>(`/approvals/steps/${step}`, { method: 'PUT', body: input })
export const setApproverAway = (userId: string, unavailable: boolean) => request<ApprovalsOverview>(`/approvals/people/${userId}`, { method: 'PUT', body: { unavailable } })
// Teams: leaders (workspace owners) manage them.
export type Team = components['schemas']['Team']
export const listTeams = () => request<components['schemas']['TeamList']>('/teams')
export type CreateTeamInput = components['schemas']['CreateTeamRequest']
export type SaveTeamInput = components['schemas']['SaveTeamRequest']
export const createTeam = (body: CreateTeamInput) => request<Team>('/teams', { method: 'POST', body })
export const saveTeam = (id: string, body: SaveTeamInput) => request<Team>(`/teams/${id}`, { method: 'PATCH', body })
export const deleteTeam = (id: string) => request<null>(`/teams/${id}`, { method: 'DELETE' })
export type Template = components['schemas']['Template']
export type CreateProjectRequest = components['schemas']['CreateProjectRequest']
export const listTemplates = () => request<components['schemas']['TemplateList']>('/templates')
export const createProject = (input: CreateProjectRequest) => request<Project>('/projects', { method: 'POST', body: input })
// Moves the project to the Trash (held 90 days); `permanent` (owners) deletes it for good.
export const deleteProject = (id: string, permanent = false) => request<null>(`/projects/${id}${permanent ? '?permanent=true' : ''}`, { method: 'DELETE' })

export type LegalHold = components['schemas']['LegalHold']
export type LegalHoldList = components['schemas']['LegalHoldList']
export const listHolds = () => request<LegalHoldList>('/holds')
export const placeHold = (body: { projectId?: string | null; reason: string }) => request<LegalHold>('/holds', { method: 'POST', body })
export const releaseHold = (id: string) => request<LegalHold>(`/holds/${id}/release`, { method: 'POST' })

export type TrashItem = components['schemas']['TrashItem']
export type TrashList = components['schemas']['TrashList']
export type Restored = components['schemas']['Restored']
export const listTrash = () => request<TrashList>('/trash')
export const restoreFromTrash = (id: string) => request<Restored>(`/trash/${id}/restore`, { method: 'POST' })
export const deleteFromTrash = (id: string) => request<null>(`/trash/${id}`, { method: 'DELETE' })
export type ProjectDetail = components['schemas']['ProjectDetail']
export type StageInfo = components['schemas']['StageInfo']
export type StepKey = keyof StageInfo['tabs']
export const getProject = (id: string) => request<ProjectDetail>(`/projects/${id}`)
export const getProjectStage = (id: string) => request<StageInfo>(`/projects/${id}/stage`)
// Saves send the version the person was looking at; a 409 means someone else saved first.
export const saveStudy = (id: string, version: number, body: components['schemas']['SavePlanRequest']) => request<ProjectDetail>(`/projects/${id}/study`, { method: 'PUT', body, version })
export const saveTasks = (id: string, version: number, body: components['schemas']['SaveTasksRequest']) => request<ProjectDetail>(`/projects/${id}/tasks`, { method: 'PUT', body, version })
export type TranscriptList = components['schemas']['TranscriptList']
export type AnalysisRunResult = components['schemas']['AnalysisRunResult']
export const getTranscripts = (id: string) => request<TranscriptList>(`/projects/${id}/transcripts`)
export const saveTranscripts = (id: string, version: number, body: components['schemas']['SaveTranscriptsRequest']) => request<TranscriptList>(`/projects/${id}/transcripts`, { method: 'PUT', body, version })
export const startAnalysis = (id: string, version: number) => request<AnalysisRunResult>(`/projects/${id}/analysis-runs`, { method: 'POST', body: {}, version })
export type Theme = components['schemas']['Theme']
export type ThemePatch = components['schemas']['ThemePatch']
export type ThemeList = components['schemas']['ThemeList']
export type ThemeCategory = Theme['category']
export const listThemes = (projectId: string) => request<ThemeList>(`/projects/${projectId}/themes?include=quotes`)
// An edit is checked against the version of that theme's edits, so edits to other themes never conflict.
// Files a theme under an experience category, or none.
export const setThemeArea = (themeId: string, areaId: string | null) => request<Theme>(`/themes/${themeId}/area`, { method: 'PUT', body: { areaId } })
export const updateTheme = (themeId: string, version: number, body: ThemePatch) => request<Theme>(`/themes/${themeId}`, { method: 'PATCH', body, version })
export const resetPriorityOverrides = (projectId: string) => request<{ data: Theme[] }>(`/projects/${projectId}/priority-overrides`, { method: 'DELETE' })
export type SpecDetail = components['schemas']['SpecDetail']
export type SpecSummary = components['schemas']['SpecSummary']
export type SpecStep = SpecDetail['steps'][number]
export type PublishResult = components['schemas']['PublishResult']
export const listSpecs = (filter: { projectId?: string; standalone?: boolean } = {}) =>
  request<{ data: SpecSummary[] }>(`/specs${filter.projectId ? `?projectId=${filter.projectId}` : filter.standalone ? '?standalone=true' : ''}`).then((r) => r.data)
export const getSpec = (id: string) => request<SpecDetail>(`/specs/${id}`)
export const createSpec = (projectId: string, name?: string) => request<SpecDetail>(`/projects/${projectId}/specs`, { method: 'POST', body: name ? { name } : {} })
export const setSpecTheme = (specId: string, themeId: string, version: number, included: boolean) => request<SpecDetail>(`/specs/${specId}/themes/${themeId}`, { method: 'PUT', body: { included }, version })
// Step actions carry the step's own version, so two people reviewing the same step cannot both succeed.
// Approving makes only the approval; the next step is then started with draftWaitingStep, so the page can show each in turn.
export const approveStep = (stepId: string, version: number) => request<SpecDetail>(`/agent-steps/${stepId}/approve?draftNext=false`, { method: 'POST', version })
export const draftWaitingStep = (stepId: string, version: number) => request<SpecDetail>(`/agent-steps/${stepId}/draft`, { method: 'POST', version })
export const redoStep = (stepId: string, version: number, instructions: string) => request<SpecDetail>(`/agent-steps/${stepId}/redo`, { method: 'POST', body: { instructions }, version })
export const editStep = (stepId: string, version: number, text: string) => request<SpecDetail>(`/agent-steps/${stepId}`, { method: 'PATCH', body: { text }, version })
export type ProjectLock = components['schemas']['ProjectLock']
export const getProjectLock = (projectId: string) => request<ProjectLock>(`/projects/${projectId}/lock`)
export const reopenSpec = (specId: string, reason: string) => request<SpecDetail>(`/specs/${specId}/reopen`, { method: 'POST', body: { reason } })
export const publishSpec = (specId: string, version: number) => request<PublishResult>(`/specs/${specId}/publish`, { method: 'POST', version })
export type BoardSyncPlan = components['schemas']['BoardSyncPlan']
export const syncBoard = (specId: string, apply: boolean) => request<BoardSyncPlan>(`/specs/${specId}/board-sync`, { method: 'POST', body: { apply } })
export type ConfluenceState = components['schemas']['ConfluenceState']
export type ConfluenceSent = components['schemas']['ConfluenceSent']
export const getConfluence = (specId: string) => request<ConfluenceState>(`/specs/${specId}/confluence`)
export const sendToConfluence = (specId: string) => request<ConfluenceSent>(`/specs/${specId}/confluence`, { method: 'POST' })
export const deleteSpec = (specId: string) => request<null>(`/specs/${specId}`, { method: 'DELETE' })
export const listProjects = () => request<components['schemas']['ProjectList']>('/projects').then((r) => r.data)

// What to tell a person for each error code the API can return.
export function friendlyMessage(err: unknown): string {
  if (err instanceof ApiRequestError) {
    if (err.code === 'db_unavailable') return 'The demo database is paused. It wakes on the next request, or when the monthly limit resets.'
    if (err.code === 'auth_not_configured') return 'Sign-in is not set up yet, so data routes are closed on this deployment.'
    if (err.code === 'unauthorized') return 'The access token was missing or not accepted.'
    if (err.code === 'forbidden') return 'Your role cannot make changes.'
    if (err.code === 'version_conflict') return 'Someone else changed this since you opened it. It has been reloaded.'
    if (err.code === 'not_found') return 'That project no longer exists.'
    if (err.code === 'no_transcripts') return 'Add at least one transcript before analyzing.'
    if (err.code === 'no_analysis') return 'Analyze the transcripts first: a document is built from the themes.'
    if (err.code === 'spec_published') return 'This document is already published. Use Update board to bring the board in line with it.'
    if (err.code === 'not_published') return 'Publish the document first: the board is made from it.'
    if (err.code === 'step_not_ready') return 'That step is not ready for this action yet.'
    if (err.code === 'steps_not_approved') return 'Every step must be approved before publishing.'
    if (err.code === 'not_connected') return 'Confluence is not connected for this workspace.'
    if (err.code === 'confluence_refused') return 'Confluence did not accept the sign-in. Check the Jira token in Admin, Apps.'
    if (err.code === 'confluence_forbidden') return 'The Jira account is not allowed to write to that Confluence space.'
    if (err.code === 'confluence_no_space') return 'That Confluence space was not found. Check the space key in Admin, Apps.'
    if (err.code === 'confluence_unreachable') return 'Confluence could not be reached. Try again in a moment.'
    if (err.code === 'no_board') return 'Publish a requirements document to put its stories on the board.'
    if (err.code === 'nothing_to_undo') return 'There is no move of yours to undo.'
    if (err.code === 'cannot_undo') return 'That card has moved again since, so the move cannot be undone.'
    if (err.code === 'theme_superseded') return 'These themes are from an earlier analysis. They have been reloaded.'
    if (err.code === 'workspace_not_found') return 'The demo data is not loaded yet.'
    return err.message
  }
  return 'The API did not respond.'
}

// The Stories board ---------------------------------------------------------------------------------
export type Board = components['schemas']['Board']
export type BoardStory = components['schemas']['BoardStory']
export type StoryDetail = components['schemas']['StoryDetail']
export type ChecklistItem = components['schemas']['ChecklistItem']
export type StoryStatus = BoardStory['status']
export const getBoard = (projectId: string) => request<Board>(`/projects/${projectId}/board`)
export type Ticket = components['schemas']['Ticket']
export type CreateTicketInput = components['schemas']['CreateTicketRequest']
export const listTickets = (projectId: string) => request<components['schemas']['TicketList']>(`/projects/${projectId}/tickets`)
export type JiraStatus = components['schemas']['JiraStatus']
export const getJiraStatus = () => request<JiraStatus>('/integrations/jira')
export const createTicket = (storyId: string, input: CreateTicketInput) => request<Ticket>(`/stories/${storyId}/tickets`, { method: 'POST', body: input })
export const getStory = (id: string) => request<StoryDetail>(`/stories/${id}`)

// Platform Insights -----------------------------------------------------------------------------------
export type InsightsThemes = components['schemas']['InsightsThemes']
export type PlatformThemeRow = InsightsThemes['themes'][number]
export type MergeRecord = components['schemas']['MergeRecord']
export type InsightRecommendation = InsightsThemes['recommendations'][number]
export type PlatformThemeDetail = components['schemas']['PlatformThemeDetail']
export type CaseStudy = components['schemas']['CaseStudy']
export type Customers = components['schemas']['Customers']
export const getCustomers = () => request<Customers>('/insights/customers')
export type PlatformJourney = components['schemas']['PlatformJourney']
export const getPlatformJourney = (workflowId?: string) => request<PlatformJourney>(`/insights/journey${workflowId ? `?workflow=${workflowId}` : ''}`)
// Workflows: the service blueprint. A workflow is saved whole, against its version.
export type Workflow = components['schemas']['Workflow']
export type WorkflowStage = components['schemas']['WorkflowStage']
export type WorkflowBackstage = components['schemas']['WorkflowBackstage']
export type WorkflowRequest = components['schemas']['WorkflowRequest']
export type ProjectBlueprint = components['schemas']['ProjectBlueprint']
export type WorkflowList = components['schemas']['WorkflowList']
export const listWorkflows = () => request<WorkflowList>('/workflows')
export const addSampleWorkflows = () => request<WorkflowList>('/workflows/sample', { method: 'POST' })
export const createWorkflow = (body: WorkflowRequest) => request<Workflow>('/workflows', { method: 'POST', body })
export const saveWorkflow = (id: string, version: number, body: WorkflowRequest) => request<Workflow>(`/workflows/${id}`, { method: 'PUT', body, version })
export const deleteWorkflow = (id: string) => request<null>(`/workflows/${id}`, { method: 'DELETE' })
export const getProjectBlueprint = (projectId: string) => request<ProjectBlueprint>(`/projects/${projectId}/blueprint`)
export const setProjectWorkflow = (projectId: string, workflowId: string | null) => request<ProjectBlueprint>(`/projects/${projectId}/workflow`, { method: 'PUT', body: { workflowId } })
export const mapProjectStage = (projectId: string, position: number, workflowStageId: string | null) => request<ProjectBlueprint>(`/projects/${projectId}/stage-map`, { method: 'PUT', body: { position, workflowStageId } })
export type CaseBrief = components['schemas']['CaseBrief']
export const listCaseBriefs = () => request<{ data: CaseBrief[] }>('/insights/case-briefs').then((r) => r.data)
export type Storyboard = components['schemas']['Storyboard']
export const getStoryboard = (projectId: string) => request<Storyboard>(`/projects/${projectId}/storyboard`)
export const generateStoryboard = (projectId: string) => request<Storyboard>(`/projects/${projectId}/storyboard/generate`, { method: 'POST' })
export const getCaseBrief = (projectId: string) => request<CaseBrief>(`/projects/${projectId}/case-study-brief`)
export const getInsightsThemes = () => request<InsightsThemes>('/insights/themes')
export const renamePlatformTheme = (id: string, title: string) => request<components['schemas']['PlatformThemeRef']>(`/insights/themes/${id}`, { method: 'PATCH', body: { title } })
export const mergePlatformTheme = (id: string, intoId: string) => request<components['schemas']['PlatformThemeRef']>(`/insights/themes/${id}/merge`, { method: 'POST', body: { intoId } })
export const findMergeSuggestions = () => request<{ added: number; fallback?: 'budget' | 'credit' }>('/insights/merge-suggestions/run', { method: 'POST' })
export const acceptMergeSuggestion = (id: string) => request<components['schemas']['PlatformThemeRef']>(`/insights/merge-suggestions/${id}/accept`, { method: 'POST' })
export const dismissMergeSuggestion = (id: string) => request<null>(`/insights/merge-suggestions/${id}/dismiss`, { method: 'POST' })
export const assignPlatformThemeArea = (id: string, areaId: string) => request<{ filed: number }>(`/insights/themes/${id}/area`, { method: 'PUT', body: { areaId } })
export const clearPlatformThemeArea = (id: string) => request<{ cleared: number }>(`/insights/themes/${id}/area`, { method: 'DELETE' })
export const listMerges = () => request<components['schemas']['MergeList']>('/insights/merges').then((r) => r.data)
export const undoMerge = (id: string) => request<components['schemas']['PlatformThemeRef']>(`/insights/merges/${id}/undo`, { method: 'POST' })
export const writeRankRationales = () => request<{ written: number; fallback?: 'budget' | 'credit' }>('/insights/roadmap/rationale', { method: 'POST' })
export const markThemeReviewed = (id: string) => request<null>(`/insights/themes/${id}/reviewed`, { method: 'POST' })
export const getPlatformTheme = (id: string) => request<PlatformThemeDetail>(`/insights/themes/${id}`)
export const listCaseStudies = () => request<{ data: CaseStudy[] }>('/insights/case-studies').then((r) => r.data)
