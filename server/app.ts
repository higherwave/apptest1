import { Hono, type Context, type MiddlewareHandler } from 'hono'
import { designColors, withColorValues } from './design-colors.js'
import { assertNotHeld, listHolds, placeHold, releaseHold, runRetention } from './retention.js'
import { listTrash, purgeFromTrash, restoreFromTrash } from './trash.js'
import { exportWorkspace, auditCsv, aiUsageCsv } from './export.js'
import { AsyncLocalStorage } from 'node:async_hooks'
import { z } from 'zod'
import { ApiError, envelope } from './errors.js'
import { lazyPgDb, lazyPool, type Db, type Env } from './db.js'
import { authConfigured, makeBetterAuth, type AuthService } from './auth.js'
import { signInOptions, ssoPolicy } from './sso.js'
import { AlreadyMember, ExternalNeedsViewer, ExternalNoTeams, inviteMember, LastOwner, listMembers, MemberNotFound, removeMember, TeamsManagedBySso, UnknownTeam, updateMember } from './members.js'
import { noticeAnswered, noticeVerdict, requestAnswers, sweepLaunch, sweepLaunches, tellAlternatesCover } from './launch-notices.js'
import { addLink, answerStep, BadAnswer, RequirementsNotPublished, BadLink, createLaunch, getLaunch, getProjectLaunch, LaunchExists, LaunchNotFound, LinkNotFound, listLaunches, NeedsRationale, NoThemes, NotTheReviewer, removeLink, setUpLaunch, StepNotUsed } from './launches.js'
import { approvalsOverview, BackupNeedsApprover, BadStep, ExternalAllTeams, NoAlternate, SamePerson, saveApprovalStep, setReviewerUnavailable, teamGaps } from './reviewers.js'
import {
  approvalKinds,
  approvalSettings,
  approvalsWaitingOn,
  CannotDecide,
  MayNotRequest,
  MayNotWithdraw,
  decideApproval,
  RequestClosed,
  RequestNotFound as ApprovalRequestNotFound,
  withdrawApprovalRequest,
  BadReviewers,
  ExternalForTeamOnly,
  FinalStageAlwaysUsed,
  NotAMember,
  OwnersOnly,
  SettingsElsewhere,
  StageNotFound,
  TeamNotFound as ApprovalTeamNotFound,
  UnknownSubjectType,
  WorkflowNotFound,
  setStageReviewers,
  setStageUsed,
} from './approvals.js'
import { runApprovalMessages, sendApprovalMessages } from './approval-messages.js'
import { askToRelease, askToRestore, currentApproval, followDraft, versionApprovals } from './timbre-approval.js'
import { verifyPack } from '@higherwave/design-rules/pack'
import { contextForUser, requestContext, type RequestContext } from './context.js'
import { getMailer, type Mailer } from './mailer.js'
import { startThread } from './launch-slack.js'
import { handleCommand, handleInteraction } from './slack-interact.js'
import { createConnectCode, disconnectSlack, rememberRequest, slackStatus } from './slack-link.js'
import { cleanChannel, slackText, makeSlack, slackProblem, SlackError, verifySlackSignature, type SlackClient, type SlackFetch } from './slack.js'
import { DIGEST, LAUNCH_VERDICT, PULSE_ALERT, PULSE_DIGEST, runDigest, UNSUBSCRIBE_KINDS, unsubscribeValid, validTimeZone } from './notifications.js'
import { timingSafeEqual } from 'node:crypto'
import { getWatchRules, saveWatchRules } from './watch-rules.js'
import { knownAccounts } from './accounts.js'
import { getWatch, setRollout } from './closed-loop.js'
import { checkWatch, worthTelling } from './closed-loop-verdict.js'
import {
  createProject, deleteProject, getProjectDetail, getProjectStage, getProjectSummary, listProjects, listTemplates, ProjectNotFound, savePlan, saveTasks,
  TemplateMissing, UnknownParticipant, VersionConflict,
} from './projects.js'
import { createProjectSchema, METHOD_OPTIONS, parseBody, savePlanSchema, saveTasksSchema, saveTranscriptsSchema, THEME_CATEGORIES, themePatchSchema,
  createSpecSchema, changeRoleSchema, teamMemberRoleSchema, inviteMemberSchema, notificationPrefsSchema, watchRulesSchema, watchRolloutSchema, notificationsReadSchema, editStepSchema, includeThemeSchema, boardSyncSchema, redoSchema, standaloneSpecSchema, captureSchema, themeAreaSchema, createAreaSchema, acceptProposalSchema, dismissProposalSchema, updateAreaSchema, mergeAreaSchema, designSchema, createLaunchSchema, launchMeasuresSchema, launchReadingSchema, readingsFileSchema, importReadingsSchema, setUpLaunchSchema, launchAnswerSchema, launchLinkSchema, topicLinkSchema, reviewerAwaySchema, timbreAnswerSchema, workApprovalAnswerSchema, timbreRuleFlagSchema, timbreRepoSchema, stageReviewersSchema, stageUsedSchema, teamSlackSchema, createTeamSchema, saveTeamSchema, approvalStepSchema, createTicketSchema, workflowSchema, projectWorkflowSchema, mapStageSchema, holdSchema, reopenSchema, setupSchema, pulsePreviewSchema, timbreItemSchema, timbreChangesSchema, timbreReleaseSchema, timbreStorybookSchema, timbreMonitorPageSchema, currentWorkLinkSchema, workSettingsSchema, workHandoffReportSchema, workFigmaSchema, mcpClientSchema, mcpAuthorizeSchema, currentWorkDesignPatchSchema, designWorkSchema, currentWorkPublishTokenSchema, timbrePrototypeSchema, timbrePrototypePatchSchema, timbreRuleSchema, timbreDryRunSchema, addSignalSchema, importNotesSchema, updateSignalSchema, pulseWeightsSchema, updateTopicsSchema, renameTopicSchema, mergeTopicSchema, splitTopicSchema, pulseQuestionsSchema, pulseProjectSchema, pulseViewerSchema, newSourceSchema, newOpportunitySourceSchema, newTicketSourceSchema, connectHubspotSchema, connectSlackSchema, connectJiraSchema, connectConfluenceSchema, connectSalesforceSchema, connectSnowflakeSchema, saveSnowflakeSchema, sourceNameSchema, autoReadSchema, confirmReadingsSchema, dismissTopicSchema, updateSourceSchema } from './schemas.js'
import {
  getBoard, getStory, NoBoard, StoryNotFound,
} from './stories.js'
import { AlreadySent, createTicket, listTickets, NoStory, NotTicketable, RecordFailed } from './tickets.js'
import { NOT_CONNECTED, type JiraFetch } from './jira.js'
import { makeIntegrations } from './workspace-settings.js'
import {
  approveStep, draftWaitingStep, reopenSpec, TicketsExist, syncBoard, createProjectSpec, createStandaloneSpec, deleteSpec, editStep, getSpec, listSpecs, NoAnalysis, NotAllApproved, publishSpec, redoStep, setThemeIncluded,
  NotPublished, SpecConflict, SpecNotFound, SpecPublished, StepConflict, StepOutOfOrder,
} from './specs.js'
import { listTranscripts, saveTranscripts, UnknownTranscript } from './transcripts.js'
import { getCaseBrief, listCaseBriefs } from './case-briefs.js'
import { generateStoryboard, getStoryboard, NoStoryboardProject, NoThemesYet } from './storyboard.js'
import { getCustomers } from './customers.js'
import { getPlatformJourney, getWorkflowJourney } from './journey.js'
import { addSampleWorkflows, createWorkflow, deleteWorkflow, listWorkflows, mapProjectStage, projectBlueprint, sampleMissing, saveWorkflow, setProjectWorkflow, StageMissing, WorkflowConflict, WorkflowDuplicate, WorkflowMissing } from './workflows.js'
import { getUsage } from './usage.js'
import { AUDIT_GROUPS, BadCursor, listAudit, type AuditGroup } from './audit.js'
import { acceptProposal, dismissProposal, ProposalMissing, proposeAreas } from './area-proposals.js'
import { AreaConflict, AreaDuplicate, AreaMissing, AreaSimilar, createArea, listAreas, mergeAreas, retireArea, updateArea } from './areas.js'
import { CaptureError, capturePreflight, makeCapture, type CaptureService } from './capture.js'
import { makeCheck } from './timbre-check.js'
import { homeSummary, MAX_QUERY, searchHarmonic } from './timbre-home.js'
import { ciMonitorSchema } from './timbre-monitor-ci.js'
import { ciResultsSchema, createRepoToken, getRun, holderOf, listRepoTokens, listRuns, packForRepo, recentRuns, recordRun, removeRevokedRepoToken, revokeRepoToken, touchToken } from './timbre-repos.js'
import { setRuleFlag } from './timbre-rule-modes.js'
import { addStorybook, getImport, listTimbreSources, MAX_IMPORT_BYTES, removeTimbreSource, submitImport, uploadImport } from './timbre-import.js'
import { exportFileName, launchRecordHtml } from './launch-export.js'
import { requirementsHtml, storyboardHtml } from './launch-documents.js'
import { launchSuccess } from './launch-success.js'
import { getMeasureResults } from './measure-results.js'
import { ImportRefused, importReadings, MeasureNotFound, MeasuresConflict, MeasuresLocked, NotLaunched, previewImport, previewSnowflake, saveFromSnowflake, saveLaunchMeasures, saveReading, saveSourceName, snowflakeNames, SourceChanged } from './launch-measures.js'
import { listGaps } from './timbre-gaps.js'
import { checkImage, createRule, deleteRule, dryRun, listChecks, listRules, updateRule, runCheck, type CheckService, checkChanges, clearOverride, compareVersions, createPrototype, deletePrototype, discardDraft, getDesignSystem, getPrototype, listPrototypes, listVersions, setOverride, setOverrides, setTimbrePreview, setTimbreDemo, timbreDemoEnabled, timbreAccess, timbreEnabled, TimbreNotFound, TimbreRefused, updatePrototype, versionTokens } from './timbre.js'
import { lastRun, runWeeklyChecks, setWeekly, weeklyEnabled } from './timbre-weekly.js'
import { checkVersion, createPublishToken, isPublishToken, listPublishTokens, publishHolder, revokePublishToken, touchPublishToken } from './current-work-publish.js'
import { addVersion, createDesign, createLink, CurrentWorkNotFound, CurrentWorkRefused, getDesign as getWorkDesign, listDesigns, readUpload, revokeLink, versionPicture, updateDesign as updateWorkDesign, versionZip } from './current-work.js'
import { storeFor, type FileStore } from './current-work-store.js'
import { answerApproval as answerWorkApproval, askApproval as askWorkApproval, isWorkKind, versionPlace as workVersionPlace, withdrawApproval as withdrawWorkApproval } from './current-work-approvals.js'
import { assertRoom, deleteDesign as deleteWorkDesign, purgeWorkFiles, storageState, trashedVersionIds, isLogAction, workLog } from './current-work-manage.js'
import { registerPublishTool } from './mcp-publish.js'
import { assertUploadAllowed, precheckFiles } from './design-gate.js'
import { allowedRedirects, authorize as mcpAuthorize, authorizationServerMetadata, createClient as createMcpClient, describeAuthorization, exchange as mcpExchange, holderOf as mcpHolderOf, listClients as listMcpClients, McpRefused, protectedResourceMetadata, resourcePath, revokeClient as revokeMcpClient, touchToken as touchMcpToken } from './mcp-hosted.js'
import { figmaTokens, recordFigmaSend } from './current-work-figma.js'
import { handoffBundle, recordHandoff, setProductionRequired, workSettings } from './current-work-handoff.js'
import { linkRequirement, listFinals, markFinal, NotFinal, unmarkFinal } from './current-work-final.js'
import { latestVersionId as latestWorkVersion, postApproval as postWorkApproval, postFinal as postWorkFinal, postReview as postWorkReview, postVersion as postWorkVersion } from './current-work-slack.js'
import { addMonitorPage, checkMonitorPage, listMonitorPages, monitorPageDetail, monitorTrend, recordReportedPages, removeMonitorPage, darkChecksOn, setDarkChecks } from './timbre-monitor.js'
import { createProjectFromTopics, originOf, suggestFor, topicDetail, UnknownTopic } from './pulse-projects.js'
import { salesforceStatus, syncAccounts } from './pulse-accounts.js'
import { SnowflakeError, type SnowflakeFetch } from './snowflake.js'
import { autoRead, confirmWaiting, runSnowflakeSchedule, setAutoRead } from './snowflake-schedule.js'
import { HubspotError, type HubspotFetch } from './hubspot.js'
import { BadHubspotKey, connectHubspot, disconnectHubspot, hubspotPortalId, NoEncryptionKey } from './hubspot-connect.js'
import { connectConfluence, connectJira, connectionStatus, connectSalesforce, connectSlack, connectSnowflake, disconnect as disconnectConnection } from './connections.js'
import type { SalesforceFetch } from './salesforce.js'
import { addOpportunitySource, addSource, addTicketSource, BadSource, checkSource, listSources, removeSource, SourceNotFound, updateSource } from './pulse-sources.js'
import { runDemoFeed } from './pulse-demo-feed.js'
import { receivesAlerts, runPulseAlerts, sendTestAlert } from './pulse-alerts.js'
import { runPulseDigest, sendSampleDigest } from './pulse-digest.js'
import { demoMyNotifications, myNotifications } from './my-notifications.js'
import { refreshWatchTopics, runClosedLoop, startWatch } from './closed-loop.js'
import { runThemeMatching } from './theme-topic-links.js'
import { knownAbout } from './topic-knowledge.js'
import { aiMatchingOn, listTopicLinks, matchAfterChange, runTopicMatching, setLinkState, UnknownTopic as UnknownLinkTopic, LastWatchedTopic } from './topic-links.js'
import { demoInbox, listInbox, markRead } from './inbox.js'
import { lastSent, sendRequirements } from './confluence-pages.js'
import { baseUrlFor } from './workspace-urls.js'
import { addSignal, BadSplit, dismissTopic, pulseDemoEnabled, setPulseDemo, getWeights, importNotes, listSignals, listTopics, listViewers, mergeTopic, NotGrantable, isOrigin, pulseAccess, pulseEnabled, setViewer, renameTopic, runPulseUpdates, setPulsePreview, setWeights, SignalNotFound, splitTopic, TopicNotFound, updateSignal, updateTopics } from './pulse.js'
import { BadSetupStep, getSetup, markSetup, NotOptional, SetupLocked, SetupNotReady } from './setup.js'
import { afterFirstTicket, afterRequirements, afterReopen, afterStoryboard } from './launch-updates.js'
import { assertUnlocked, mayReopen, PERMANENT_LOCK_MESSAGE, projectLock, projectOfTheme } from './lock.js'
import { makePdf, PdfError, type PdfService } from './pdf.js'
import { caseFileName, caseStudyHtml, sheetFromBrief, sheetFromStudy, type Sheet } from './case-study-export.js'
import { DesignChanged, DesignConflict, getDesign, getDesignImage, getDesignItem, saveCapturedImage, saveDesignItem } from './design.js'
import { aiMode, makeAi, recentAiProblems, workspaceBudget, spendByTeam, spentThisMonthUsd, spendLevel, type AiProvider } from './ai.js'
import { NoTranscripts, runAnalysis } from './analysis.js'
import { getPlatformTheme, getThemesOverview, listCaseStudies, markThemeReviewed, refreshPlatformMatches } from './insights.js'
import { acceptSuggestion, AlreadyAssigned, assignThemeArea, clearThemeArea, NotFiledByHand, autoMergeDuplicates, dismissSuggestion, DuplicateTitle, findMergeSuggestions, listMerges, MergeHistoryMissing, mergeThemes, PlatformThemeMissing, renameTheme, SameTheme, undoMerge, writeRankRationales } from './platform-themes.js'
import { editableTeamIds, enforceProjectScope, newProjectTeam, projectAccess, visibleTeamIds } from './teams.js'
import { createTeam, deleteTeam, listTeams, MembersManagedBySso, moveProject, PersonNotInWorkspace, ProjectNotFound as TeamProjectNotFound, removeTeamMember, saveTeam, setTeamMember, setTeamSlackChannel, TeamIsDefault, TeamNameTaken, TeamNotEmpty, TeamNotFound } from './team-admin.js'
import { getTheme, listThemes, patchTheme, setThemeArea, resetPriorityOverrides, ThemeConflict, ThemeNotFound, ThemeSuperseded } from './themes.js'
import { T } from '../shared/terms.mjs'

export type AppOptions = { env?: Env; getDb?: () => Db; provider?: AiProvider; auth?: AuthService; capture?: CaptureService | null; timbreCheck?: CheckService | null; mailer?: Mailer; jiraFetch?: JiraFetch; slack?: SlackClient; pdf?: PdfService; salesforceFetch?: SalesforceFetch; hubspotFetch?: HubspotFetch; slackFetch?: SlackFetch; currentWorkStore?: FileStore; snowflakeFetch?: SnowflakeFetch }

export function createApp(options: AppOptions = {}) {
  const env: Env = options.env ?? process.env
  const getPool = lazyPool(env)
  // The platform's own handle: the owner role, which row-level security does not restrict. Only the paths that act for no workspace use it
  // (finding who the caller is, the scheduler, Slack's inbound calls, the unsubscribe link). Everything a signed-in request does goes through
  // getDb() below, which is always one workspace's view of the database.
  const platformDb = options.getDb ?? lazyPgDb(env, getPool)
  const scope = new AsyncLocalStorage<string>()
  const getDb = (): Db => {
    const workspaceId = scope.getStore()
    if (!workspaceId) throw new Error('The database was used outside a workspace. Use platformDb() only for the platform’s own paths.')
    return platformDb().inWorkspace(workspaceId)
  }
  const auth = options.auth ?? (authConfigured(env) ? makeBetterAuth(env, getPool) : undefined)
  const ai = makeAi(env, options.provider)
  const mailer = options.mailer ?? getMailer(env)
  const slack = options.slack ?? makeSlack(env)
  const pdf = options.pdf ?? makePdf(env)
  // null while any JIRA_* setting is missing: the Jira hand-off then stays simulated.
  const integrations = makeIntegrations({ env, platformDb, slack, jiraFetch: options.jiraFetch, salesforceFetch: options.salesforceFetch, hubspotFetch: options.hubspotFetch, slackFetch: options.slackFetch, snowflakeFetch: options.snowflakeFetch })
  // This workspace's own Slack client for the request (a workspace with no connection of its own gets one that is not live).
  const slackOf = async (c: Context) => (await integrations(c.get('ctx').workspaceId)).slack
  const slackFor = async (workspaceId: string) => (await integrations(workspaceId)).slack
  // null switches capture off (a test); undefined builds the real one. DESIGN_CAPTURE=false switches it off at request time.
  const capture = options.capture === null ? undefined : options.capture ?? makeCapture(env)
  const captureOn = () => !!capture && env.DESIGN_CAPTURE !== 'false'
  // Harmonic's rendered checks use the same browser and the same switch (DESIGN_CAPTURE=false). null: a test with no browser.
  const timbreCheck = options.timbreCheck === null ? undefined : options.timbreCheck ?? makeCheck(env)
  const app = new Hono().basePath('/api/v1')

  // Headers every answer carries, whatever hosts it (vercel.json adds the page-level ones, including the content security policy).
  app.use('*', async (c, next) => {
    await next()
    c.res.headers.set('X-Content-Type-Options', 'nosniff')
    c.res.headers.set('Referrer-Policy', 'strict-origin-when-cross-origin')
  })

  const onAppError = (err: Error, c: Context) => {
    if (err instanceof ApiError) return c.json(envelope(err.code, err.message, err.field, err.extra), err.status)
    // The error's name, code and message only: a database error's detail can carry a value someone typed.
    const e = err as { name?: string; code?: string; message?: string }
    console.error('unhandled error', e.name ?? 'Error', e.code ?? '', String(e.message ?? '').slice(0, 300))
    return c.json(envelope('internal_error', 'Something went wrong.'), 500)
  }
  app.onError(onAppError)
  const onNotFound = (c: Context) => c.json(envelope('not_found', `No route for ${c.req.method} ${c.req.path}.`), 404)
  app.notFound(onNotFound)

  // The request's identity, then the team check: a route that names a project (or a theme, document, story or step of one) is refused as
  // not found when the project is another team's, and refused as forbidden for a write when the caller may only read in that team.
  const EXTERNAL_MAY_CALL = /^\/(me(\/slack(\/code)?)?|launches(\/.*)?|notifications(\/read|\/weekly)?)$/
  const inTeams = (identity: MiddlewareHandler): MiddlewareHandler => async (c, next) => {
    await identity(c, async () => {})
    // An external member (outside counsel, a partner) may use only what is made for them: their own details and the launches they are asked to review
    // (which answer 404 for any launch that is not theirs).
    if (c.get('ctx').external && !EXTERNAL_MAY_CALL.test(c.req.path.replace(/^\/api\/v1/, ''))) {
      throw new ApiError(403, 'external_member', 'Your access is limited to the launches you are asked to review.')
    }
    // From here on, every query this request makes is the caller's workspace's view of the database.
    await scope.run(c.get('ctx').workspaceId, async () => {
      await enforceProjectScope(getDb(), c.get('ctx'), c.req.method, c.req.path.replace(/^\/api\/v1/, ''))
      await next()
    })
  }
  const withContext = inTeams(requestContext({ env, getDb: platformDb, auth })) // strict: a signed-in person, or the token
  const withReadContext = inTeams(requestContext({ env, getDb: platformDb, auth }, 'read')) // reads are also open to the read-only demo viewer, before sign-in exists


  // Who took which document out of Signal Flow, and when. A failed entry never stops the export itself.
  const auditExport = async (c: Context, launch: { id: string; name: string }, document: string) => {
    const ctx = c.get('ctx')
    await getDb()
      .query(`insert into core.audit_log (workspace_id, actor_id, entity, entity_id, verb, before, after) values ($1, $2, 'delivery.launches', $3, 'exported', null, $4)`, [ctx.workspaceId, ctx.anonymous ? null : ctx.userId, launch.id, JSON.stringify({ document, launch: launch.name })])
      .catch((err) => console.error('export not recorded', err instanceof Error ? err.message : err))
  }
  // A ceiling on how often one person can start a costly thing: `kind` names the budget (AI work, exports, invitations), `max` is per minute.
  // Counted in the database (the app is many short-lived instances). A counting failure lets the request through: the limiter must not take the app down.
  const RATE_WINDOW_MS = 60_000
  /** Counts one more of a costly thing for this person; answers 429 past `max` in a minute. */
  const countAgainst = async (c: Context, ctx: RequestContext, kind: string, max: number) => {
    let n = 0
    try {
      const start = new Date(Math.floor(Date.now() / RATE_WINDOW_MS) * RATE_WINDOW_MS)
      n = (await platformDb().query(
        `insert into core.rate_limits (bucket, window_start, n) values ($1, $2, 1) on conflict (bucket, window_start) do update set n = core.rate_limits.n + 1 returning n`,
        [`${kind}:${ctx.workspaceId}:${ctx.userId}`, start],
      )).rows[0].n as number
      if (Math.random() < 0.02) await platformDb().query(`delete from core.rate_limits where window_start < now() - interval '1 day'`).catch(() => undefined)
    } catch (err) {
      console.error('rate limit not counted', err instanceof Error ? err.message : err)
    }
    if (n > max) {
      c.header('Retry-After', String(Math.ceil((RATE_WINDOW_MS - (Date.now() % RATE_WINDOW_MS)) / 1000)))
      throw new ApiError(429, 'rate_limited', 'That is being done too often. Wait a minute and try again.')
    }
  }
  const limited = (kind: string, max: number): MiddlewareHandler => async (c, next) => {
    await countAgainst(c, c.get('ctx'), kind, max)
    await next()
  }

  // Anonymous reads may be cached by the CDN for a minute, so repeated requests never reach (or wake) the
  // database. Requests with the token are never cached.
  // With sign-in on, nothing is cached by the CDN: its cache is not keyed by cookie, so a signed-in person could be handed
  // a copy made for an anonymous visitor.
  const cacheHeaders = (c: Context) =>
    c.header('Cache-Control', c.get('ctx').anonymous && !auth ? 'public, s-maxage=60, stale-while-revalidate=300' : 'private, no-store')

  // Liveness. Never touches the database, so uptime checks cannot wake a suspended Neon compute.
  app.get('/health', (c) =>
    c.json({ status: 'ok', time: new Date().toISOString(), version: env.VERCEL_GIT_COMMIT_SHA?.slice(0, 7) ?? 'dev' }),
  )

  // Whether thumbnails from links can work on this deployment, step by step (see capturePreflight). Public and read-only: it visits no
  // address and touches no data, and its answer is cached for five minutes.
  app.get('/health/capture', async (c) => {
    c.header('Cache-Control', 'public, s-maxage=300')
    return c.json(await capturePreflight(env))
  })

  // Whether AI is live or simulated, for the header indicator. Never touches the database for the anonymous viewer; the
  // token holder also sees this month's spend against the budget.
  app.get('/ai/status', withReadContext, async (c) => {
    const ctx = c.get('ctx')
    cacheHeaders(c)
    c.header('Vary', 'Authorization')
    const mode = aiMode(ai)
    // Only owners see how the AI is running (what recently went wrong, and the spend against the budget): it is the App Status tab in Settings.
    const owner = !ctx.anonymous && ctx.role === 'owner'
    const found = owner ? await recentAiProblems(getDb(), ctx.workspaceId).catch(() => []) : []
    const lastProblem = found.length ? { problems: found } : {}
    if (!owner || mode === 'simulated') return c.json({ mode, enabled: env.AI_ENABLED !== 'false', ...lastProblem })
    const { budgetUsd } = await workspaceBudget(getDb(), ctx.workspaceId, env)
    const spentUsd = await spentThisMonthUsd(getDb(), ctx.workspaceId)
    // spendLevel is what the alerts follow: half (50%), high (80%) or reached (100%) of the month's budget. month says which month it counts.
    const byTeam = await spendByTeam(getDb(), ctx.workspaceId).catch(() => [])
    return c.json({ mode, enabled: true, budgetUsd, spentUsd, spendLevel: spendLevel(spentUsd, budgetUsd), month: new Date().toISOString().slice(0, 7), byTeam, ...lastProblem })
  })

  // Reaches the database, so it needs the same access as the data routes.
  app.get('/health/db', withContext, async (c) => {
    const { rows } = await getDb().query(`select count(*)::int as migrations from public.schema_migrations`)
    return c.json({ status: 'ok', database: 'reachable', migrations: rows[0].migrations })
  })

  app.get('/me', withReadContext, async (c) => {
    const ctx = c.get('ctx')
    const teamIds = Object.keys(ctx.teams)
    const teams = teamIds.length ? (await getDb().query(`select id, name from core.teams where workspace_id = $1 and id = any($2::uuid[]) order by lower(name)`, [ctx.workspaceId, teamIds])).rows.map((t) => ({ id: t.id as string, name: t.name as string, role: ctx.teams[t.id as string] })) : []
    c.header('Cache-Control', 'private, no-store')
    return c.json({
      userId: ctx.userId, email: ctx.email, displayName: ctx.displayName, avatarUrl: ctx.avatarUrl, workspaceId: ctx.workspaceId, workspaceName: ctx.workspaceName, role: ctx.role, via: ctx.via, external: ctx.external,
      signInAvailable: !!auth,
      rolesManagedBySso: ssoPolicy(env).managedByGroups,
      teamsManagedBySso: !!ssoPolicy(env).teamGroupPrefix,
      teams,
      features: await (async () => { const access = await pulseAccess(getDb(), ctx); return { pulse: access !== null, pulseEdit: access === 'edit' } })(),
      // Harmonic: what this person may do there (null: nothing, and the app is not shown). Kept apart from `features`, which Pulse's tests pin.
      timbre: await timbreAccess(getDb(), ctx),
      // Whether this deployment has Current work (a file store and a preview host), so Harmonic shows its tab. Access is still Harmonic's.
      currentWork: !!(options.currentWorkStore ?? storeFor(env)) && !!env.CURRENT_WORK_PREVIEW_URL,
    })
  })

  // How to sign in on this deployment, for the sign-in screen. Public (a person with no session has to reach it) and reads no
  // data: only which providers are switched on and the name to show for the company one.
  app.get('/sign-in-options', (c) => {
    c.header('Cache-Control', 'public, max-age=60')
    return c.json({ data: auth ? signInOptions(env) : [] })
  })

  // Sign-in itself (the Google redirect and its callback, sign-out, the session): handled by the sign-in library.
  if (auth) app.all('/auth/*', (c) => auth.handler(c.req.raw))

  // Members: anyone in the workspace can see who is in it; only owners invite, change roles and remove.
  const requireOwner = (c: Context) => {
    if (c.get('ctx').role !== 'owner') throw new ApiError(403, 'forbidden', 'Only an owner can manage members.')
    // With SSO_*_GROUPS the identity provider decides roles at every sign-in, so a change made here would be undone.
    if (ssoPolicy(env).managedByGroups) throw new ApiError(409, 'managed_by_sso', 'Roles come from your sign-in groups. Change them in your identity provider.')
  }
  const memberId = (c: Context) => {
    const id = c.req.param('id') ?? ''
    if (!UUID.test(id)) throw new ApiError(404, 'not_found', 'No such member.')
    return id
  }
  const memberErrors = (err: unknown): never => {
    if (err instanceof MemberNotFound) throw new ApiError(404, 'not_found', 'No such member.')
    if (err instanceof AlreadyMember) throw new ApiError(409, 'already_member', 'That person is already a member.')
    if (err instanceof LastOwner) throw new ApiError(409, 'last_owner', 'A workspace needs at least one owner.')
    if (err instanceof ExternalNeedsViewer) throw new ApiError(409, 'external_needs_viewer', 'An external member is a viewer, and that does not change.')
    if (err instanceof ExternalNoTeams) throw new ApiError(422, 'external_no_teams', 'An external person does not join teams. They see a launch only when they are asked to approve it.')
    if (err instanceof TeamsManagedBySso) throw new ApiError(409, 'managed_by_sso', 'People’s places in teams come from your sign-in groups. Change them in your identity provider.')
    if (err instanceof UnknownTeam) throw new ApiError(404, 'not_found', 'No such team.')
    throw err
  }

  app.get('/members', withContext, async (c) => {
    if (c.get('ctx').role !== 'owner') throw new ApiError(403, 'forbidden', 'Only an owner can see the members.')
    c.header('Cache-Control', 'private, no-store')
    return c.json({ data: await listMembers(getDb(), c.get('ctx').workspaceId) })
  })

  app.post('/members', withContext, limited('invite', 30), async (c) => {
    requireOwner(c)
    const input = parseBody(inviteMemberSchema, await readJson(c))
    try {
      const member = await inviteMember(getDb(), c.get('ctx'), input)
      c.header('Cache-Control', 'no-store')
      return c.json(member, 201)
    } catch (err) {
      return memberErrors(err)
    }
  })

  app.patch('/members/:id', withContext, async (c) => {
    requireOwner(c)
    const id = memberId(c)
    const input = parseBody(changeRoleSchema, await readJson(c))
    try {
      c.header('Cache-Control', 'no-store')
      return c.json(await updateMember(getDb(), c.get('ctx'), id, input, { teamsLocked: !!ssoPolicy(env).teamGroupPrefix }))
    } catch (err) {
      return memberErrors(err)
    }
  })

  app.delete('/members/:id', withContext, async (c) => {
    requireOwner(c)
    const id = memberId(c)
    try {
      await removeMember(getDb(), c.get('ctx'), id)
    } catch (err) {
      return memberErrors(err)
    }
    c.header('Cache-Control', 'no-store')
    return c.body(null, 204)
  })

  // Teams: leaders (workspace owners) manage them. Everyone else learns their own teams from /me.
  const requireLeader = (c: Context, what = 'teams') => {
    if (c.get('ctx').role !== 'owner') throw new ApiError(403, 'forbidden', `Only an owner can manage ${what}.`)
  }
  const teamErrors = (err: unknown): never => {
    if (err instanceof TeamNotFound) throw new ApiError(404, 'not_found', 'No such team.')
    if (err instanceof TeamNameTaken) throw new ApiError(409, 'team_name_taken', 'A team with that name already exists.', 'name')
    if (err instanceof TeamIsDefault) throw new ApiError(409, 'team_is_default', 'The default team cannot be deleted.')
    if (err instanceof TeamNotEmpty) throw new ApiError(409, 'team_has_projects', 'Move the team’s projects to another team first.')
    if (err instanceof PersonNotInWorkspace) throw new ApiError(404, 'not_found', 'No such member.')
    if (err instanceof TeamProjectNotFound) throw new ApiError(404, 'not_found', 'No such project.')
    if (err instanceof MembersManagedBySso) throw new ApiError(409, 'managed_by_sso', 'People’s places in this team come from your sign-in groups. Change them in your identity provider.')
    throw err
  }
  const teamId = (c: Context) => {
    const id = c.req.param('id') ?? ''
    if (!UUID.test(id)) throw new ApiError(404, 'not_found', 'No such team.')
    return id
  }
  // Every team with the number of steps it uses that nobody approves.
  const teamsWithGaps = async (workspaceId: string) => {
    const [teams, gaps] = await Promise.all([listTeams(getDb(), workspaceId), teamGaps(getDb(), workspaceId)])
    return teams.map((t) => ({ ...t, gaps: gaps.get(t.id) ?? 0 }))
  }
  const oneTeam = async (c: Context, id: string) => {
    const team = (await teamsWithGaps(c.get('ctx').workspaceId)).find((t) => t.id === id)
    if (!team) throw new ApiError(404, 'not_found', 'No such team.')
    return team
  }

  // Launch --------------------------------------------------------------------------------------------------------
  // One launch per project. A team member reaches it through /projects/{id}/launch (the project's team check applies); an approver assigned from
  // outside the team, and an external approver, reach it through /launches/{id}, where access is decided by who they are to that launch (launches.ts).
  const launchErrors = (err: unknown): never => {
    if (err instanceof LaunchNotFound || err instanceof LinkNotFound) throw new ApiError(404, 'not_found', 'No such launch.')
    if (err instanceof RequirementsNotPublished) throw new ApiError(409, 'requirements_not_published', `${T.Approvals} open once the requirements are published.`)
    if (err instanceof NoThemes) throw new ApiError(409, 'no_themes', 'A launch can start once the project has themes.')
    if (err instanceof LaunchExists) throw new ApiError(409, 'launch_exists', 'This project already has a launch.')
    if (err instanceof NotTheReviewer) throw new ApiError(403, 'not_the_reviewer', err.who.length ? `Only ${err.who.join(' or ')} can answer this step.` : `Nobody is set up to answer this step yet. An owner can add ${T.a('approver')} under Settings, ${T.Approvals}.`)
    if (err instanceof StepNotUsed) throw new ApiError(409, 'step_not_used', 'This team’s launches do not use that step.')
    if (err instanceof BadAnswer) throw new ApiError(422, 'validation_failed', 'That is not an answer for this step.', 'answer')
    if (err instanceof NeedsRationale) throw new ApiError(422, 'validation_failed', 'Say why: this answer needs a reason.', 'rationale')
    if (err instanceof BadLink) throw new ApiError(422, 'validation_failed', 'Enter a link that starts with http:// or https://.', 'url')
    throw err
  }
  const launchId = (c: Context) => {
    const id = c.req.param('id') ?? ''
    if (!UUID.test(id)) throw new ApiError(404, 'not_found', 'No such launch.')
    return id
  }
  const oneLaunch = async (c: Context, id: string) => {
    const launch = await getLaunch(getDb(), c.get('ctx'), id)
    if (!launch) throw new ApiError(404, 'not_found', 'No such launch.')
    return launch
  }

  app.get('/projects/:id/launch', withReadContext, async (c) => {
    const id = projectId(c)
    const ctx = c.get('ctx')
    if (!(await getProjectDetail(getDb(), ctx.workspaceId, id))) throw new ApiError(404, 'not_found', 'No such project.')
    c.header('Cache-Control', 'private, no-store')
    return c.json(await getProjectLaunch(getDb(), ctx, id))
  })
  app.post('/projects/:id/launch', withContext, async (c) => {
    const id = projectId(c)
    const input = parseBody(createLaunchSchema, await readJson(c))
    let made: string
    try {
      made = await createLaunch(getDb(), c.get('ctx'), id, input)
    } catch (err) {
      return launchErrors(err)
    }
    // The launch's thread opens in its team's Slack channel, if the team has one. A failed post never fails the launch.
    await startThread({ db: getDb(), env, slack: await slackOf(c) }, c.get('ctx').workspaceId, made).catch((err) => console.error('launch slack failed', err instanceof Error ? err.message : err))
    c.header('Cache-Control', 'no-store')
    return c.json(await oneLaunch(c, made), 201)
  })
  app.get('/launches', withReadContext, async (c) => {
    c.header('Cache-Control', 'private, no-store')
    return c.json({ data: await listLaunches(getDb(), c.get('ctx')) })
  })
  app.get('/launches/:id', withReadContext, async (c) => {
    c.header('Cache-Control', 'private, no-store')
    return c.json(await oneLaunch(c, launchId(c)))
  })
  // The success view, with the ARR behind the watched accounts only for those who may see Pulse's ARR (owners, and members granted it; never an external person).
  const successView = async (c: Context, id: string) => {
    const ctx = c.get('ctx')
    const arr = await receivesAlerts(getDb(), { workspaceId: ctx.workspaceId, userId: ctx.userId, role: ctx.role, external: !!ctx.external })
    return launchSuccess(getDb(), ctx.workspaceId, id, { arr })
  }
  // How will we know it worked: the goals, each requirement's measure with its latest reading, and when to look. Read-only; not for an external approver.
  app.get('/launches/:id/success', withReadContext, async (c) => {
    const id = launchId(c)
    const launch = await oneLaunch(c, id)
    if (launch.you.kind === 'external') throw new ApiError(404, 'not_found', 'No such launch.')
    const data = await successView(c, id)
    if (!data) throw new ApiError(404, 'not_found', 'No such launch.')
    c.header('Cache-Control', 'private, no-store')
    return c.json(data)
  })
  // The launch's expectations, replaced as a whole. Editors of the project's team only, and only until the final decision is a go.
  app.put('/launches/:id/measures', withContext, async (c) => {
    const id = launchId(c)
    const launch = await oneLaunch(c, id)
    if (!launch.you.canSetUp) throw new ApiError(403, 'forbidden', 'Only an editor of the project’s team can change how the launch will be measured.')
    const expected = expectedVersion(c)
    const input = parseBody(launchMeasuresSchema, await readJson(c))
    try {
      await saveLaunchMeasures(getDb(), c.get('ctx'), id, expected, launch.summary.state, input.measures)
    } catch (err) {
      if (err instanceof MeasuresLocked) throw new ApiError(409, 'measures_locked', 'The final decision is a go, so what was expected is fixed.')
      if (err instanceof MeasuresConflict) throw new ApiError(409, 'version_conflict', 'Someone else changed these measures since you opened them.', undefined, { current: { version: err.current } })
      throw err
    }
    c.header('Cache-Control', 'no-store')
    return c.json((await successView(c, id))!)
  })
  // Which of the accounts that raised the problem have the release (all of them, or a named few). Editors of the project's team; the verdict is read again at once.
  app.put('/launches/:id/watch/rollout', withContext, async (c) => {
    const id = launchId(c)
    const launch = await oneLaunch(c, id)
    if (!launch.you.canSetUp) throw new ApiError(403, 'forbidden', 'Only an editor of the project’s team can say who has the release.')
    const input = parseBody(watchRolloutSchema, await readJson(c))
    const ctx = c.get('ctx')
    await setRollout(getDb(), ctx, id, input.accounts)
    // The verdict follows at once; a move is told like any other. A failure here never undoes the change.
    try {
      const watch = (await getWatch(getDb(), ctx.workspaceId, id))!
      const check = await checkWatch(getDb(), ctx.workspaceId, watch, new Date().toISOString().slice(0, 10))
      if (worthTelling(check)) await noticeVerdict({ db: getDb(), env, mailer }, ctx.workspaceId, id, check)
    } catch (err) {
      console.error('rollout reading failed', err instanceof Error ? err.message : err)
    }
    c.header('Cache-Control', 'no-store')
    return c.json((await successView(c, id))!)
  })
  // A reading on one of the launch's measures: after the final go, by an editor of the project's team.
  app.put('/launches/:id/measures/:measureId/reading', withContext, async (c) => {
    const id = launchId(c)
    const measureId = c.req.param('measureId') ?? ''
    if (!UUID.test(measureId)) throw new ApiError(404, 'not_found', 'No such measure.')
    const launch = await oneLaunch(c, id)
    if (!launch.you.canSetUp) throw new ApiError(403, 'forbidden', 'Only an editor of the project’s team can record a reading.')
    const input = parseBody(launchReadingSchema, await readJson(c))
    try {
      await saveReading(getDb(), c.get('ctx'), id, measureId, launch.summary.state, input)
    } catch (err) {
      if (err instanceof NotLaunched) throw new ApiError(409, 'not_launched', 'Readings can be recorded once the final decision is a go.')
      if (err instanceof MeasureNotFound) throw new ApiError(404, 'not_found', 'No such measure.')
      throw err
    }
    c.header('Cache-Control', 'no-store')
    return c.json((await successView(c, id))!)
  })
  // Readings from a file: first what it would do, then the save. After the final go, by an editor of the project's team.
  const readingsFile = async (c: Context, id: string) => {
    const launch = await oneLaunch(c, id)
    if (!launch.you.canSetUp) throw new ApiError(403, 'forbidden', 'Only an editor of the project’s team can import readings.')
    return (await successView(c, id))!
  }
  const importError = (err: unknown): never => {
    if (err instanceof NotLaunched) throw new ApiError(409, 'not_launched', 'Readings can be recorded once the final decision is a go.')
    if (err instanceof ImportRefused) throw new ApiError(422, 'validation_failed', err.message)
    throw err
  }
  app.post('/launches/:id/readings/preview', withContext, async (c) => {
    const id = launchId(c)
    const view = await readingsFile(c, id)
    const input = parseBody(readingsFileSchema, await readJson(c))
    c.header('Cache-Control', 'no-store')
    return c.json(await previewImport(getDb(), id, view.approvedOn, input.csv).catch(importError))
  })
  app.post('/launches/:id/readings/import', withContext, async (c) => {
    const id = launchId(c)
    const view = await readingsFile(c, id)
    const input = parseBody(importReadingsSchema, await readJson(c))
    await importReadings(getDb(), c.get('ctx'), id, view.approvedOn, input.csv, input.keep).catch(importError)
    c.header('Cache-Control', 'no-store')
    return c.json((await successView(c, id))!)
  })
  // Readings from Snowflake: the same check before saving, read on demand. Editors of the project's team, after the final go.
  const snowflakeOf = async (c: Context) => (await integrations(c.get('ctx').workspaceId)).snowflake
  const connectedSnowflake = async (c: Context) => {
    const client = await snowflakeOf(c)
    if (!client) throw new ApiError(409, 'not_connected', 'Snowflake is not connected.')
    return client
  }
  const snowflakeError = (err: unknown): never => {
    if (err instanceof SnowflakeError) throw new ApiError(502, 'snowflake_failed', err.message)
    if (err instanceof SourceChanged) throw new ApiError(409, 'source_changed', 'Snowflake’s values have changed since you looked. Read it again.')
    return importError(err)
  }
  app.get('/launches/:id/snowflake', withContext, limited('snowflake_read', 30), async (c) => {
    const id = launchId(c)
    const success = await readingsFile(c, id)
    const client = await snowflakeOf(c)
    c.header('Cache-Control', 'private, no-store')
    if (!client) return c.json({ connected: false, view: null, names: [], error: null, auto: null })
    const auto = success.approvedOn ? await autoRead(getDb(), id, success.approvedOn) : null
    try {
      return c.json({ connected: true, view: client.view, names: await snowflakeNames(getDb(), id, client), error: null, auto })
    } catch (err) {
      if (!(err instanceof SnowflakeError)) throw err
      return c.json({ connected: true, view: client.view, names: [], error: err.message, auto })
    }
  })
  app.put('/launches/:id/snowflake/auto', withContext, limited('snowflake_read', 30), async (c) => {
    const id = launchId(c)
    const success = await readingsFile(c, id)
    const input = parseBody(autoReadSchema, await readJson(c))
    if (!success.approvedOn) throw new ApiError(409, 'not_launched', 'Readings can be recorded once the final decision is a go.')
    if (input.on) await connectedSnowflake(c)
    await setAutoRead(getDb(), c.get('ctx'), id, success.approvedOn, input.on)
    c.header('Cache-Control', 'no-store')
    return c.json(await autoRead(getDb(), id, success.approvedOn))
  })
  app.post('/launches/:id/snowflake/confirm', withContext, async (c) => {
    const id = launchId(c)
    const success = await readingsFile(c, id)
    const input = parseBody(confirmReadingsSchema, await readJson(c))
    if (!success.approvedOn) throw new ApiError(409, 'not_launched', 'Readings can be recorded once the final decision is a go.')
    await confirmWaiting(getDb(), c.get('ctx'), id, success.approvedOn, input.seen, input.accept)
    c.header('Cache-Control', 'no-store')
    return c.json((await successView(c, id))!)
  })
  app.put('/launches/:id/measures/:measureId/source-name', withContext, async (c) => {
    const id = launchId(c)
    const measureId = c.req.param('measureId') ?? ''
    if (!UUID.test(measureId)) throw new ApiError(404, 'not_found', 'No such measure.')
    await readingsFile(c, id)
    const input = parseBody(sourceNameSchema, await readJson(c))
    try {
      await saveSourceName(getDb(), c.get('ctx'), id, measureId, input.name)
    } catch (err) {
      if (err instanceof MeasureNotFound) throw new ApiError(404, 'not_found', 'No such measure.')
      throw err
    }
    c.header('Cache-Control', 'no-store')
    return c.json((await successView(c, id))!)
  })
  app.post('/launches/:id/snowflake/preview', withContext, limited('snowflake_read', 30), async (c) => {
    const id = launchId(c)
    const view = await readingsFile(c, id)
    const plan = await previewSnowflake(getDb(), id, view.approvedOn, await connectedSnowflake(c)).catch(snowflakeError)
    c.header('Cache-Control', 'no-store')
    return c.json(plan)
  })
  app.post('/launches/:id/snowflake/import', withContext, limited('snowflake_read', 30), async (c) => {
    const id = launchId(c)
    const view = await readingsFile(c, id)
    const input = parseBody(saveSnowflakeSchema, await readJson(c))
    await saveFromSnowflake(getDb(), c.get('ctx'), id, view.approvedOn, await connectedSnowflake(c), input.stamp, input.keep).catch(snowflakeError)
    c.header('Cache-Control', 'no-store')
    return c.json((await successView(c, id))!)
  })
  app.patch('/launches/:id', withContext, async (c) => {
    const id = launchId(c)
    const launch = await oneLaunch(c, id)
    if (!launch.you.canSetUp) throw new ApiError(403, 'forbidden', 'Only an editor of the project’s team can change the launch’s details.')
    const input = parseBody(setUpLaunchSchema, await readJson(c))
    try {
      await setUpLaunch(getDb(), c.get('ctx'), id, input)
    } catch (err) {
      return launchErrors(err)
    }
    // A change to the brief notes reopens answers: the approvers are asked to confirm now, not at the next hourly sweep.
    if (input.briefNotes !== undefined) await sweepLaunch({ db: getDb(), env, mailer, slack: await slackOf(c) }, c.get('ctx').workspaceId, id).catch((err) => console.error('launch notice failed', err instanceof Error ? err.message : err))
    c.header('Cache-Control', 'no-store')
    return c.json(await oneLaunch(c, id))
  })
  // The launch record as a PDF a stakeholder outside Signal Flow can read: a snapshot of what the caller may see, never more (an external approver is refused).
  app.get('/launches/:id/export.pdf', withReadContext, limited('export', 20), async (c) => {
    const launch = await oneLaunch(c, launchId(c))
    if (launch.you.kind === 'external') throw new ApiError(403, 'forbidden', `An external ${T.approver} cannot export the launch.`)
    if (env.PDF_EXPORT === 'false') throw new ApiError(503, 'unavailable', 'PDF export is switched off on this deployment.')
    const at = new Date()
    let file: Buffer
    try {
      file = await pdf(launchRecordHtml(launch, at), `${launch.name}: launch record`)
    } catch (err) {
      if (err instanceof PdfError) throw new ApiError(502, 'pdf_failed', err.message)
      throw err
    }
    c.header('Cache-Control', 'private, no-store')
    c.header('Content-Disposition', `attachment; filename="${exportFileName(launch, 'pdf')}"`)
    await auditExport(c, launch, 'launch record')
    return c.body(new Uint8Array(file), 200, { 'Content-Type': 'application/pdf' })
  })
  // The documents an approver reads before being asked to approve, as PDFs that open in the browser: the storyboard (never for an external approver, because it
  // carries customer quotes) and the published requirements. What the caller may see of the launch decides who may open them.
  const sendPdf = async (c: Context, html: string, footer: string, name: string, audit: { launch: { id: string; name: string }; document: string }) => {
    if (env.PDF_EXPORT === 'false') throw new ApiError(503, 'unavailable', 'PDF export is switched off on this deployment.')
    let file: Buffer
    try {
      file = await pdf(html, footer)
    } catch (err) {
      if (err instanceof PdfError) throw new ApiError(502, 'pdf_failed', err.message)
      throw err
    }
    c.header('Cache-Control', 'private, no-store')
    c.header('Content-Disposition', `inline; filename="${name}"`)
    await auditExport(c, audit.launch, audit.document)
    return c.body(new Uint8Array(file), 200, { 'Content-Type': 'application/pdf' })
  }
  app.get('/launches/:id/storyboard.pdf', withReadContext, limited('export', 20), async (c) => {
    const launch = await oneLaunch(c, launchId(c))
    if (launch.you.kind === 'external') throw new ApiError(403, 'forbidden', `The storyboard is not available to an external ${T.approver}.`)
    const board = await getStoryboard(getDb(), c.get('ctx').workspaceId, launch.projectId)
    if (!board?.draft) throw new ApiError(404, 'not_found', 'The storyboard has not been written yet.')
    return sendPdf(c, storyboardHtml(board, launch.name), `${launch.name}: storyboard`, exportFileName(launch, 'pdf', 'storyboard'), { launch, document: 'storyboard' })
  })
  app.get('/launches/:id/requirements.pdf', withReadContext, limited('export', 20), async (c) => {
    const launch = await oneLaunch(c, launchId(c))
    const specRow = (await getDb().query(`select id from delivery.specs where project_id = $1 and status = 'published' order by published_at desc limit 1`, [launch.projectId])).rows[0]
    const spec = specRow ? await getSpec(getDb(), c.get('ctx').workspaceId, specRow.id as string) : undefined
    if (!spec) throw new ApiError(404, 'not_found', 'The requirements are not published yet.')
    return sendPdf(c, requirementsHtml(spec, launch.name), `${launch.name}: requirements`, exportFileName(launch, 'pdf', 'requirements'), { launch, document: 'requirements' })
  })
  // Opens the launch's Slack thread (for a launch made before its team had a channel, or after a failed post). The result says why, if it could not.
  app.post('/launches/:id/slack', withContext, async (c) => {
    const id = launchId(c)
    const launch = await oneLaunch(c, id)
    if (!launch.you.canSetUp) throw new ApiError(403, 'forbidden', 'Only an editor of the project’s team can open its Slack thread.')
    const result = await startThread({ db: getDb(), env, slack: await slackOf(c) }, c.get('ctx').workspaceId, id)
    c.header('Cache-Control', 'no-store')
    return c.json(result)
  })
  // The launch owner asks the approvers of the steps still waiting (or reopened). Asking again for the same brief sends nothing more.
  app.post('/launches/:id/request', withContext, async (c) => {
    const id = launchId(c)
    const launch = await oneLaunch(c, id)
    if (!launch.you.canSetUp) throw new ApiError(403, 'forbidden', 'Only an editor of the project’s team can ask for answers.')
    if (launch.stage === 'storyboard') throw new ApiError(409, 'requirements_not_published', `${T.Approvals} open once the requirements are published.`)
    const result = await requestAnswers({ db: getDb(), env, mailer, slack: await slackOf(c) }, c.get('ctx').workspaceId, id)
    c.header('Cache-Control', 'no-store')
    return c.json(result)
  })
  app.put('/launches/:id/steps/:step', withContext, async (c) => {
    const id = launchId(c)
    const input = parseBody(launchAnswerSchema, await readJson(c))
    const step = c.req.param('step') ?? ''
    try {
      await answerStep(getDb(), c.get('ctx'), id, step, input)
    } catch (err) {
      return launchErrors(err)
    }
    // A launch that came from Pulse topics starts being watched at its go (the baseline is frozen now). A failure never fails the answer; the hourly run starts a missing one.
    if (step === 'final_decision') await startWatch(getDb(), c.get('ctx').workspaceId, id, !aiMatchingOn(env, ai.provider)).catch((err) => console.error('watch start failed', err instanceof Error ? err.message : err))
    // The owner is told (the whole launch, for the final decision). A failed email never fails the answer.
    await noticeAnswered({ db: getDb(), env, mailer, slack: await slackOf(c) }, c.get('ctx').workspaceId, id, step, c.get('ctx').userId).catch((err) => console.error('launch notice failed', err instanceof Error ? err.message : err))
    c.header('Cache-Control', 'no-store')
    return c.json(await oneLaunch(c, id))
  })
  app.post('/launches/:id/steps/:step/links', withContext, async (c) => {
    const id = launchId(c)
    const input = parseBody(launchLinkSchema, await readJson(c))
    try {
      await addLink(getDb(), c.get('ctx'), id, c.req.param('step') ?? '', input)
    } catch (err) {
      return launchErrors(err)
    }
    c.header('Cache-Control', 'no-store')
    return c.json(await oneLaunch(c, id), 201)
  })
  app.delete('/launches/:id/links/:linkId', withContext, async (c) => {
    const id = launchId(c)
    const link = c.req.param('linkId') ?? ''
    if (!UUID.test(link)) throw new ApiError(404, 'not_found', 'No such link.')
    try {
      await removeLink(getDb(), c.get('ctx'), id, link)
    } catch (err) {
      return launchErrors(err)
    }
    c.header('Cache-Control', 'no-store')
    return c.json(await oneLaunch(c, id))
  })

  // Launch approvers: who approves each step, for the workspace and per team, and which steps each team uses. Owners only.
  const approvalErrors = (err: unknown): never => {
    if (err instanceof MemberNotFound) throw new ApiError(404, 'not_found', 'No such person.')
    if (err instanceof TeamNotFound) throw new ApiError(404, 'not_found', 'No such team.')
    if (err instanceof BadStep) throw new ApiError(422, 'bad_step', 'That step cannot be set that way.')
    if (err instanceof ExternalAllTeams) throw new ApiError(422, 'external_all_teams', 'An external person can approve for a team only, not for the whole workspace.')
    if (err instanceof BackupNeedsApprover) throw new ApiError(422, 'needs_approver', `Choose ${T.a('approver')} before ${T.a('backup')}, and for a team’s own ${T.approvers}.`)
    if (err instanceof SamePerson) throw new ApiError(422, 'same_person', `The ${T.approver} and the ${T.backup} must be different people.`)
    if (err instanceof NoAlternate) throw new ApiError(409, 'no_backup', `Add ${T.a('backup')} for every step this person approves before marking them away.`)
    throw err
  }
  app.get('/approvals', withContext, async (c) => {
    requireLeader(c, `launch ${T.approvers}`)
    c.header('Cache-Control', 'private, no-store')
    return c.json(await approvalsOverview(getDb(), c.get('ctx').workspaceId))
  })
  // Settings of the shared approvals service (slice A4), for the kinds of item whose settings are kept here (not Launch: its own screen above). Owners only.
  const settingsErrors = (err: unknown): never => {
    if (err instanceof OwnersOnly) throw new ApiError(403, 'forbidden', 'Only an owner can change who reviews.')
    if (err instanceof UnknownSubjectType || err instanceof WorkflowNotFound) throw new ApiError(404, 'not_found', 'No such kind of item.')
    if (err instanceof StageNotFound) throw new ApiError(404, 'not_found', 'No such stage.')
    if (err instanceof ApprovalTeamNotFound) throw new ApiError(404, 'not_found', 'No such team.')
    if (err instanceof NotAMember) throw new ApiError(422, 'not_a_member', 'Everyone chosen must be a member of this workspace.')
    if (err instanceof ExternalForTeamOnly) throw new ApiError(422, 'external_all_teams', 'An external person can review for a team only, not for the whole workspace.')
    if (err instanceof BadReviewers) throw new ApiError(422, 'bad_reviewers', err.message)
    if (err instanceof FinalStageAlwaysUsed) throw new ApiError(422, 'final_always_used', 'The final stage is always used.')
    if (err instanceof SettingsElsewhere) throw new ApiError(409, 'settings_elsewhere', 'This is set on its own screen.')
    throw err
  }
  app.get('/approval-workflows', withContext, async (c) => {
    c.header('Cache-Control', 'private, no-store')
    try {
      return c.json({ data: approvalKinds(c.get('ctx')) })
    } catch (err) {
      return settingsErrors(err)
    }
  })
  app.get('/approval-workflows/:type', withContext, async (c) => {
    c.header('Cache-Control', 'private, no-store')
    return c.json(await approvalSettings(getDb(), c.get('ctx'), c.req.param('type') ?? '').catch(settingsErrors))
  })
  app.put('/approval-workflows/:type/stages/:stage/reviewers', withContext, async (c) => {
    const input = parseBody(stageReviewersSchema, await readJson(c))
    await setStageReviewers(getDb(), c.get('ctx'), c.req.param('type') ?? '', c.req.param('stage') ?? '', { teamId: input.teamId, primary: input.approvers, alternate: input.backups }).catch(settingsErrors)
    c.header('Cache-Control', 'no-store')
    return c.json(await approvalSettings(getDb(), c.get('ctx'), c.req.param('type') ?? '').catch(settingsErrors))
  })
  app.put('/approval-workflows/:type/stages/:stage/teams/:teamId', withContext, async (c) => {
    const input = parseBody(stageUsedSchema, await readJson(c))
    const teamId = c.req.param('teamId') ?? ''
    if (!UUID.test(teamId)) throw new ApiError(404, 'not_found', 'No such team.')
    await setStageUsed(getDb(), c.get('ctx'), c.req.param('type') ?? '', c.req.param('stage') ?? '', teamId, input.used).catch(settingsErrors)
    c.header('Cache-Control', 'no-store')
    return c.json(await approvalSettings(getDb(), c.get('ctx'), c.req.param('type') ?? '').catch(settingsErrors))
  })
  // What waits on the caller across every kind of item (shared approvals, slice A3a). Read-only; the page comes with Harmonic's first approval.
  app.get('/approvals/waiting', withReadContext, async (c) => {
    c.header('Cache-Control', 'private, no-store')
    return c.json({ data: await approvalsWaitingOn(getDb(), c.get('ctx')) })
  })
  app.put('/approvals/steps/:step', withContext, async (c) => {
    requireLeader(c, `launch ${T.approvers}`)
    const input = parseBody(approvalStepSchema, await readJson(c))
    try {
      await saveApprovalStep(getDb(), c.get('ctx'), c.req.param('step') ?? '', input)
    } catch (err) {
      return approvalErrors(err)
    }
    c.header('Cache-Control', 'no-store')
    return c.json(await approvalsOverview(getDb(), c.get('ctx').workspaceId))
  })
  // An approver who is away: their backups become the active approvers (and get the messages) until it is switched off. Applies to all their steps.
  app.put('/approvals/people/:userId', withContext, async (c) => {
    requireLeader(c, `launch ${T.approvers}`)
    const userId = c.req.param('userId') ?? ''
    if (!UUID.test(userId)) throw new ApiError(404, 'not_found', 'No such person.')
    const input = parseBody(reviewerAwaySchema, await readJson(c))
    try {
      const { away, covering } = await setReviewerUnavailable(getDb(), c.get('ctx'), userId, input.unavailable)
      // The backups who now cover are told; a failed email never undoes the change.
      if (covering.length) await tellAlternatesCover({ db: getDb(), env, mailer }, c.get('ctx').workspaceId, { name: away }, covering)
    } catch (err) {
      return approvalErrors(err)
    }
    c.header('Cache-Control', 'no-store')
    return c.json(await approvalsOverview(getDb(), c.get('ctx').workspaceId))
  })

  app.put('/teams/:id/slack-channel', withContext, async (c) => {
    requireLeader(c, 'a team’s Slack channel')
    const id = teamId(c)
    const input = parseBody(teamSlackSchema, await readJson(c))
    const channel = input.channel === null || input.channel.trim() === '' ? null : cleanChannel(input.channel)
    if (input.channel !== null && input.channel.trim() !== '' && !channel) throw new ApiError(422, 'invalid', 'A Slack channel name is lower case letters, numbers, hyphens and underscores, such as launches.')
    try {
      await setTeamSlackChannel(getDb(), c.get('ctx'), id, channel)
    } catch (err) {
      return teamErrors(err)
    }
    c.header('Cache-Control', 'no-store')
    return c.json({ data: await teamsWithGaps(c.get('ctx').workspaceId) })
  })

  app.get('/teams', withContext, async (c) => {
    requireLeader(c)
    c.header('Cache-Control', 'private, no-store')
    return c.json({ data: await teamsWithGaps(c.get('ctx').workspaceId) })
  })

  // A Slack channel as typed: empty is none, anything else is cleaned (a leading # and capitals go); one Slack would not accept is refused.
  const channelOf = (raw: string | null | undefined): string | null | undefined => {
    if (raw === undefined) return undefined
    if (raw === null || raw.trim() === '') return null
    const channel = cleanChannel(raw)
    if (!channel) throw new ApiError(422, 'invalid', 'A Slack channel name is lower case letters, numbers, hyphens and underscores, such as launches.', 'slackChannel')
    return channel
  }
  const teamGroupsOn = !!ssoPolicy(env).teamGroupPrefix

  app.post('/teams', withContext, async (c) => {
    requireLeader(c)
    const input = parseBody(createTeamSchema, await readJson(c))
    let id: string
    try {
      id = await createTeam(getDb(), c.get('ctx'), { name: input.name, slackChannel: channelOf(input.slackChannel), members: input.members }, { membersLocked: teamGroupsOn })
    } catch (err) {
      return teamErrors(err)
    }
    c.header('Cache-Control', 'no-store')
    return c.json(await oneTeam(c, id), 201)
  })

  app.patch('/teams/:id', withContext, async (c) => {
    requireLeader(c)
    const id = teamId(c)
    const input = parseBody(saveTeamSchema, await readJson(c))
    try {
      await saveTeam(getDb(), c.get('ctx'), id, { ...input, slackChannel: channelOf(input.slackChannel) }, { membersLocked: teamGroupsOn })
    } catch (err) {
      return teamErrors(err)
    }
    c.header('Cache-Control', 'no-store')
    return c.json(await oneTeam(c, id))
  })

  app.delete('/teams/:id', withContext, async (c) => {
    requireLeader(c)
    try {
      await deleteTeam(getDb(), c.get('ctx'), teamId(c))
    } catch (err) {
      return teamErrors(err)
    }
    c.header('Cache-Control', 'no-store')
    return c.body(null, 204)
  })

  // With team groups on, people's places in every team but the default one come from their sign-in groups, so a change here would be undone at their next sign-in.
  const requireTeamMembersEditable = async (id: string) => {
    if (!ssoPolicy(env).teamGroupPrefix) return
    const t = (await getDb().query(`select is_default from core.teams where id = $1`, [id])).rows[0]
    if (t && !t.is_default) throw new ApiError(409, 'managed_by_sso', 'People’s places in this team come from your sign-in groups. Change them in your identity provider.')
  }

  app.put('/teams/:id/members/:memberId', withContext, async (c) => {
    requireLeader(c)
    const id = teamId(c)
    await requireTeamMembersEditable(id)
    const member = c.req.param('memberId') ?? ''
    if (!UUID.test(member)) throw new ApiError(404, 'not_found', 'No such member.')
    const input = parseBody(teamMemberRoleSchema, await readJson(c))
    try {
      await setTeamMember(getDb(), c.get('ctx'), id, member, input.role)
    } catch (err) {
      return teamErrors(err)
    }
    c.header('Cache-Control', 'no-store')
    return c.json(await oneTeam(c, id))
  })

  app.delete('/teams/:id/members/:memberId', withContext, async (c) => {
    requireLeader(c)
    await requireTeamMembersEditable(teamId(c))
    const member = c.req.param('memberId') ?? ''
    if (!UUID.test(member)) throw new ApiError(404, 'not_found', 'No such member.')
    try {
      await removeTeamMember(getDb(), c.get('ctx'), teamId(c), member)
    } catch (err) {
      return teamErrors(err)
    }
    c.header('Cache-Control', 'no-store')
    return c.body(null, 204)
  })

  app.put('/teams/:id/projects/:projectId', withContext, async (c) => {
    requireLeader(c)
    const id = teamId(c)
    const project = c.req.param('projectId') ?? ''
    if (!UUID.test(project)) throw new ApiError(404, 'not_found', 'No such project.')
    try {
      await moveProject(getDb(), c.get('ctx'), id, project)
    } catch (err) {
      return teamErrors(err)
    }
    c.header('Cache-Control', 'no-store')
    return c.json(await oneTeam(c, id))
  })

  // System usage: owners only. How much of each limit the app has used (today the database's size).
  app.get('/usage', withContext, async (c) => {
    requireOwner(c)
    c.header('Cache-Control', 'private, no-store')
    return c.json({ data: await getUsage(getDb(), env) })
  })

  // The admin audit log: owners only, newest first, a page at a time, optionally one kind of change.
  app.get('/audit', withContext, async (c) => {
    requireOwner(c)
    const group = c.req.query('group')
    if (group && !(group in AUDIT_GROUPS)) throw new ApiError(422, 'validation_failed', 'Unknown group.', 'group')
    const limit = Math.min(100, Math.max(1, Number(c.req.query('limit') ?? 50) || 50))
    const team = c.req.query('teamId')
    if (team && !UUID.test(team)) throw new ApiError(422, 'validation_failed', 'Not a team id.', 'teamId')
    const sinceRaw = c.req.query('since')
    if (sinceRaw && Number.isNaN(Date.parse(sinceRaw))) throw new ApiError(422, 'validation_failed', 'Not a date and time.', 'since')
    const since = sinceRaw ? new Date(sinceRaw).toISOString() : undefined
    c.header('Cache-Control', 'private, no-store')
    return c.json(await listAudit(getDb(), c.get('ctx').workspaceId, { group: group as AuditGroup | undefined, teamId: team, since, limit, cursor: c.req.query('cursor') }).catch((err) => {
      if (err instanceof BadCursor) throw new ApiError(422, 'validation_failed', 'That page marker is not valid.', 'cursor')
      throw err
    }))
  })

  // Taking the workspace's data away: all of it as a ZIP, and the two logs as spreadsheets. Owners only, always recorded.
  const sendDownload = (c: Context, body: Buffer | string, type: string, fileName: string) => {
    c.header('Cache-Control', 'private, no-store')
    c.header('Content-Disposition', `attachment; filename="${fileName}"`)
    return c.body(typeof body === 'string' ? body : new Uint8Array(body), 200, { 'Content-Type': type })
  }
  const auditDataExport = (c: Context, what: string, detail: Record<string, unknown> = {}) => {
    const ctx = c.get('ctx')
    return getDb()
      .query(`insert into core.audit_log (workspace_id, actor_id, entity, entity_id, verb, before, after) values ($1, $2, 'core.workspaces', $1, 'exported', null, $3)`, [ctx.workspaceId, ctx.userId, JSON.stringify({ what, ...detail })])
      .catch((err) => console.error('export not recorded', err instanceof Error ? err.message : err))
  }
  app.get('/export/workspace.zip', withContext, limited('export', 6), async (c) => {
    requireOwner(c)
    const ctx = c.get('ctx')
    const ws = (await getDb().query(`select slug, name from core.workspaces where id = $1`, [ctx.workspaceId])).rows[0]
    const out = await exportWorkspace(getDb(), { id: ctx.workspaceId, slug: ws.slug as string, name: ws.name as string })
    await auditDataExport(c, 'all workspace data', { tables: Object.keys(out.counts).length })
    return sendDownload(c, out.bytes, 'application/zip', out.fileName)
  })
  app.get('/export/audit.csv', withContext, limited('export', 6), async (c) => {
    requireOwner(c)
    const csv = await auditCsv(getDb(), c.get('ctx').workspaceId)
    await auditDataExport(c, 'audit log')
    return sendDownload(c, csv, 'text/csv; charset=utf-8', `audit-log-${new Date().toISOString().slice(0, 10)}.csv`)
  })
  app.get('/export/ai-usage.csv', withContext, limited('export', 6), async (c) => {
    requireOwner(c)
    const csv = await aiUsageCsv(getDb(), c.get('ctx').workspaceId)
    await auditDataExport(c, 'AI usage')
    return sendDownload(c, csv, 'text/csv; charset=utf-8', `ai-usage-${new Date().toISOString().slice(0, 10)}.csv`)
  })

  // The Trash: what was deleted in the last 90 days, put back or removed for good. Owners see all of it; an editor sees what they deleted.
  app.get('/trash', withContext, async (c) => {
    const ctx = c.get('ctx')
    c.header('Cache-Control', 'private, no-store')
    return c.json(await listTrash(getDb(), ctx))
  })
  app.post('/trash/:id/restore', withContext, async (c) => {
    requireEditor(c)
    const id = c.req.param('id')
    if (!UUID.test(id)) throw new ApiError(404, 'not_found', 'That is not in the Trash.')
    c.header('Cache-Control', 'no-store')
    return c.json(await restoreFromTrash(getDb(), c.get('ctx'), id))
  })
  app.delete('/trash/:id', withContext, async (c) => {
    requireOwner(c)
    const id = c.req.param('id')
    if (!UUID.test(id)) throw new ApiError(404, 'not_found', 'That is not in the Trash.')
    const purged = await purgeFromTrash(getDb(), c.get('ctx'), id)
    if (workStore && purged.versionIds.length) await purgeWorkFiles(workStore, c.get('ctx').workspaceId, purged.versionIds)
    c.header('Cache-Control', 'no-store')
    return c.body(null, 204)
  })

  // Legal holds (owners): what a hold covers is not deleted for good, and is not aged out, until the hold is released.
  app.get('/holds', withContext, async (c) => {
    requireOwner(c)
    c.header('Cache-Control', 'private, no-store')
    return c.json(await listHolds(getDb(), c.get('ctx').workspaceId))
  })
  app.post('/holds', withContext, async (c) => {
    requireOwner(c)
    const input = parseBody(holdSchema, await readJson(c))
    if (input.projectId && !UUID.test(input.projectId)) throw new ApiError(422, 'validation_failed', 'Not a project id.', 'projectId')
    c.header('Cache-Control', 'no-store')
    return c.json(await placeHold(getDb(), c.get('ctx'), input), 201)
  })
  app.post('/holds/:id/release', withContext, async (c) => {
    requireOwner(c)
    const id = c.req.param('id')
    if (!UUID.test(id)) throw new ApiError(404, 'not_found', 'No such hold, or it was already released.')
    c.header('Cache-Control', 'no-store')
    return c.json(await releaseHold(getDb(), c.get('ctx'), id))
  })

  app.get('/projects', withReadContext, async (c) => {
    const data = await listProjects(getDb(), c.get('ctx').workspaceId, c.get('ctx'))
    cacheHeaders(c)
    c.header('Vary', 'Authorization')
    return c.json({ data, next_cursor: null })
  })

  app.get('/templates', withReadContext, async (c) => {
    const data = await listTemplates(getDb(), c.get('ctx').workspaceId)
    cacheHeaders(c)
    c.header('Vary', 'Authorization')
    return c.json({ data, methodOptions: METHOD_OPTIONS })
  })

  // Writes: the token is required (strict context) and the role must be able to edit.
  const requireEditor = (c: Context) => {
    const role = c.get('ctx').role
    if (role !== 'owner' && role !== 'editor') throw new ApiError(403, 'forbidden', 'Your role cannot make changes.')
  }
  const readJson = async (c: Context) => {
    try {
      return await c.req.json()
    } catch {
      throw new ApiError(400, 'invalid_json', 'The request body must be valid JSON.')
    }
  }

  app.post('/projects', withContext, async (c) => {
    requireEditor(c)
    const ctx = c.get('ctx')
    const input = parseBody(createProjectSchema, await readJson(c))
    let id: string
    try {
      id = await createProject(getDb(), { ...ctx, teamId: await newProjectTeam(getDb(), ctx, input.teamId) }, input)
    } catch (err) {
      if (err instanceof TemplateMissing) throw new ApiError(422, 'validation_failed', 'That template does not exist in this workspace.', 'templateKey')
      throw err
    }
    await matchAfterChange(getDb(), ai, ctx.workspaceId, id)
    const summary = await getProjectSummary(getDb(), ctx.workspaceId, id)
    c.header('Cache-Control', 'no-store')
    return c.json(summary, 201)
  })

  app.delete('/projects/:id', withContext, async (c) => {
    requireEditor(c)
    const id = c.req.param('id')
    const permanent = c.req.query('permanent') === 'true'
    if (UUID.test(id)) await assertUnlocked(getDb(), id, 'delete') // a project whose requirements are published is never deleted (the Trash included)
    if (permanent) {
      requireOwner(c) // deleting for good is an owner's decision; anyone who may edit can move it to the Trash
      if (UUID.test(id)) await assertNotHeld(getDb(), c.get('ctx').workspaceId, id)
    }
    const found = UUID.test(id) && (await deleteProject(getDb(), c.get('ctx'), id, { permanent }))
    if (!found) throw new ApiError(404, 'not_found', 'No such project.')
    c.header('Cache-Control', 'no-store')
    return c.body(null, 204)
  })

  // One project -------------------------------------------------------------------------------------

  const projectId = (c: Context) => {
    const id = c.req.param('id') ?? ''
    if (!UUID.test(id)) throw new ApiError(404, 'not_found', 'No such project.')
    return id
  }

  app.get('/projects/:id', withReadContext, async (c) => {
    const detail = await getProjectDetail(getDb(), c.get('ctx').workspaceId, projectId(c))
    if (!detail) throw new ApiError(404, 'not_found', 'No such project.')
    cacheHeaders(c)
    c.header('Vary', 'Authorization')
    c.header('ETag', `"${detail.version}"`)
    return c.json(detail)
  })

  app.get('/projects/:id/stage', withReadContext, async (c) => {
    // Someone who can only read this project cannot start what is missing, so a step with nothing in it is locked for them (see getProjectStage).
    const ctx = c.get('ctx')
    const access = await projectAccess(getDb(), ctx, projectId(c))
    const stage = await getProjectStage(getDb(), ctx.workspaceId, projectId(c), !!access && access.role !== 'viewer')
    if (!stage) throw new ApiError(404, 'not_found', 'No such project.')
    cacheHeaders(c)
    c.header('Vary', 'Authorization')
    return c.json(stage)
  })

  // Saves carry the version the person was looking at, in If-Match. If someone else saved first the
  // answer is 409 with the current version; nothing is overwritten silently.
  const expectedVersion = (c: Context) => {
    const raw = c.req.header('if-match')
    const n = raw === undefined ? NaN : Number(raw.replace(/^W\//, '').replace(/"/g, ''))
    if (!Number.isInteger(n)) throw new ApiError(428, 'precondition_required', 'Send the version you are editing in the If-Match header.')
    return n
  }
  const save = async (c: Context, schema: Parameters<typeof parseBody>[0], run: (id: string, expected: number, input: any) => Promise<unknown>, respond: 'project' | 'transcripts' | 'raw' = 'project', status: 200 | 201 = 200) => {
    requireEditor(c)
    const id = projectId(c)
    const expected = expectedVersion(c)
    const input = parseBody(schema, await readJson(c))
    let result: unknown
    try {
      result = await run(id, expected, input)
    } catch (err) {
      if (err instanceof ProjectNotFound) throw new ApiError(404, 'not_found', 'No such project.')
      if (err instanceof VersionConflict) throw new ApiError(409, 'version_conflict', 'Someone else changed this project since you opened it.', undefined, { current: { version: err.current } })
      if (err instanceof UnknownParticipant) throw new ApiError(422, 'validation_failed', 'That participant does not belong to this project.', 'participants')
      if (err instanceof UnknownTranscript) throw new ApiError(422, 'validation_failed', 'That transcript does not belong to this project.', 'transcripts')
      if (err instanceof AreaMissing) throw new ApiError(422, 'unknown_area', 'That experience category does not exist or has been retired. Choose another.', 'areaId')
      if (err instanceof NoTranscripts) throw new ApiError(422, 'no_transcripts', 'Add at least one transcript before analyzing.', 'transcripts')
      throw err
    }
    const detail = await getProjectDetail(getDb(), c.get('ctx').workspaceId, id)
    c.header('Cache-Control', 'no-store')
    c.header('ETag', `"${detail!.version}"`)
    if (respond === 'transcripts') return c.json(await listTranscripts(getDb(), id))
    if (respond === 'raw') return c.json(result, status)
    return c.json(detail)
  }

  app.put('/projects/:id/study', withContext, (c) =>
    save(c, savePlanSchema, async (id, v, input) => {
      const saved = await savePlan(getDb(), c.get('ctx'), id, v, input)
      await matchAfterChange(getDb(), ai, c.get('ctx').workspaceId, id) // its name and what it tests decide which topics it is about
      return saved
    }),
  )
  app.get('/projects/:id/transcripts', withReadContext, async (c) => {
    const id = projectId(c)
    const detail = await getProjectDetail(getDb(), c.get('ctx').workspaceId, id)
    if (!detail) throw new ApiError(404, 'not_found', 'No such project.')
    cacheHeaders(c)
    c.header('Vary', 'Authorization')
    c.header('ETag', `"${detail.version}"`)
    return c.json(await listTranscripts(getDb(), id))
  })
  app.put('/projects/:id/transcripts', withContext, (c) => save(c, saveTranscriptsSchema, async (id, v, input) => {
    await assertUnlocked(getDb(), id) // published requirements lock the project's transcripts
    return saveTranscripts(getDb(), c.get('ctx'), id, v, input)
  }, 'transcripts'))
  // Phase 1 runs the simulated analysis inline and answers 201 with the finished run; a real model would answer 202 and be polled.
  app.post('/projects/:id/analysis-runs', withContext, limited('ai', 30), (c) =>
    save(
      c,
      z.object({}).passthrough(),
      async (id, v) => {
        await assertUnlocked(getDb(), id) // and its analysis
        const result = await runAnalysis(getDb(), ai, c.get('ctx'), id, v)
        // The matcher keeps Platform Insights in step with the new themes; the analysis stands if it fails. New platform themes are where duplicates
        // start, so the clear ones are folded together right after (each recorded, so it can be undone from the Platform Themes page).
        const matched = await refreshPlatformMatches(getDb(), ai, c.get('ctx').workspaceId).catch(() => undefined)
        if (matched && 'created' in matched && matched.created) await autoMergeDuplicates(getDb(), ai, c.get('ctx')).catch(() => undefined)
        // The storyboard was written after the analysis: start the launch (the first time) and tell the active approvers, for awareness.
        await afterStoryboard({ db: getDb(), env, mailer, slack: await slackOf(c) }, c.get('ctx'), id)
        await matchAfterChange(getDb(), ai, c.get('ctx').workspaceId, id) // the new themes say more about which topics it is about
        return result
      },
      'raw',
      201,
    ),
  )
  // Themes ---------------------------------------------------------------------------------------------

  app.get('/projects/:id/themes', withReadContext, async (c) => {
    const id = projectId(c)
    const detail = await getProjectDetail(getDb(), c.get('ctx').workspaceId, id)
    if (!detail) throw new ApiError(404, 'not_found', 'No such project.')
    const category = c.req.query('category')
    if (category && !(THEME_CATEGORIES as readonly string[]).includes(category)) throw new ApiError(422, 'validation_failed', 'Unknown category.', 'category')
    const data = await listThemes(getDb(), id, { category, quotes: c.req.query('include') === 'quotes' })
    cacheHeaders(c)
    c.header('Vary', 'Authorization')
    return c.json({ data, stages: detail.stages })
  })

  // Edits are per theme: the If-Match is the version of that theme's edits (0 when it has none).
  // Files a theme under an experience category, or none. The analysis chooses one; this is the person's correction.
  app.put('/themes/:id/area', withContext, async (c) => {
    requireEditor(c)
    const themeId = c.req.param('id')
    if (!UUID.test(themeId)) throw new ApiError(404, 'not_found', 'No such theme.')
    const input = parseBody(themeAreaSchema, await readJson(c))
    const themeProject = await projectOfTheme(getDb(), themeId)
    if (themeProject) await assertUnlocked(getDb(), themeProject) // a locked project's themes do not change
    try {
      await setThemeArea(getDb(), c.get('ctx'), themeId, input.areaId)
    } catch (err) {
      if (err instanceof ThemeNotFound) throw new ApiError(404, 'not_found', 'No such theme.')
      if (err instanceof AreaMissing) throw new ApiError(422, 'unknown_area', 'That experience category does not exist or has been retired. Choose another.', 'areaId')
      throw err
    }
    c.header('Cache-Control', 'no-store')
    return c.json(await getTheme(getDb(), c.get('ctx').workspaceId, themeId))
  })

  app.patch('/themes/:id', withContext, async (c) => {
    requireEditor(c)
    const themeId = c.req.param('id')
    if (!UUID.test(themeId)) throw new ApiError(404, 'not_found', 'No such theme.')
    const expected = expectedVersion(c)
    const patch = parseBody(themePatchSchema, await readJson(c))
    const themeProject = await projectOfTheme(getDb(), themeId)
    if (themeProject) await assertUnlocked(getDb(), themeProject)
    try {
      await patchTheme(getDb(), c.get('ctx'), themeId, expected, patch)
    } catch (err) {
      if (err instanceof ThemeNotFound) throw new ApiError(404, 'not_found', 'No such theme.')
      if (err instanceof ThemeSuperseded) throw new ApiError(409, 'theme_superseded', 'This theme belongs to an earlier analysis. Reload to see the current themes.')
      if (err instanceof ThemeConflict) throw new ApiError(409, 'version_conflict', 'Someone else changed this theme since you opened it.', undefined, { current: { version: err.current } })
      throw err
    }
    await matchAfterChange(getDb(), ai, c.get('ctx').workspaceId, themeProject)
    c.header('Cache-Control', 'no-store')
    return c.json(await getTheme(getDb(), c.get('ctx').workspaceId, themeId))
  })

  app.delete('/projects/:id/priority-overrides', withContext, async (c) => {
    requireEditor(c)
    const id = projectId(c)
    if (!(await getProjectDetail(getDb(), c.get('ctx').workspaceId, id))) throw new ApiError(404, 'not_found', 'No such project.')
    await assertUnlocked(getDb(), id)
    await resetPriorityOverrides(getDb(), c.get('ctx'), id)
    c.header('Cache-Control', 'no-store')
    return c.json({ data: await listThemes(getDb(), id) })
  })

  // Requirements documents --------------------------------------------------------------------------------

  // Domain errors from the specs module become the API's answers.
  const specError = (err: unknown): never => {
    if (err instanceof SpecNotFound) throw new ApiError(404, 'not_found', 'No such document.')
    if (err instanceof SpecPublished) throw new ApiError(409, 'spec_published', 'This document is published and can no longer be changed.')
    if (err instanceof NotPublished) throw new ApiError(409, 'not_published', 'Publish the document first: the board is made from it.')
    if (err instanceof NoAnalysis) throw new ApiError(409, 'no_analysis', 'Analyze the transcripts first: a document is built from the themes.')
    if (err instanceof StepOutOfOrder) throw new ApiError(409, 'step_not_ready', 'That step is not ready for this action yet.')
    if (err instanceof NotAllApproved) throw new ApiError(409, 'steps_not_approved', 'Every step must be approved before publishing.')
    if (err instanceof StepConflict || err instanceof SpecConflict) throw new ApiError(409, 'version_conflict', 'Someone else changed this since you opened it.', undefined, { current: { version: err.current } })
    throw err
  }
  const specDetail = async (c: Context, id: string) => {
    const detail = await getSpec(getDb(), c.get('ctx').workspaceId, id)
    if (!detail) throw new ApiError(404, 'not_found', 'No such document.')
    c.header('ETag', `"${detail.version}"`)
    return detail
  }
  const specId = (c: Context, name = 'id') => {
    const id = c.req.param(name) ?? ''
    if (!UUID.test(id)) throw new ApiError(404, 'not_found', 'No such document.')
    return id
  }

  app.get('/specs', withReadContext, async (c) => {
    const projectId = c.req.query('projectId')
    if (projectId && !UUID.test(projectId)) throw new ApiError(422, 'validation_failed', 'Not a project id.', 'projectId')
    const data = await listSpecs(getDb(), c.get('ctx').workspaceId, { projectId, standalone: c.req.query('standalone') === 'true' }, c.get('ctx'))
    cacheHeaders(c)
    c.header('Vary', 'Authorization')
    return c.json({ data })
  })

  app.post('/projects/:id/specs', withContext, async (c) => {
    requireEditor(c)
    const id = projectId(c)
    const input = parseBody(createSpecSchema, await readJson(c))
    let made: { id: string; created: boolean }
    try {
      made = await createProjectSpec(getDb(), ai, c.get('ctx'), id, input.name)
    } catch (err) {
      return specError(err)
    }
    c.header('Cache-Control', 'no-store')
    return c.json(await specDetail(c, made.id), made.created ? 201 : 200)
  })

  app.post('/specs/standalone', withContext, async (c) => {
    requireEditor(c)
    const input = parseBody(standaloneSpecSchema, await readJson(c))
    const ctx = c.get('ctx')
    const created = await createStandaloneSpec(getDb(), ai, ctx, input, await newProjectTeam(getDb(), ctx))
    await matchAfterChange(getDb(), ai, ctx.workspaceId, (await getDb().query(`select project_id from delivery.specs where id = $1`, [created])).rows[0]?.project_id)
    c.header('Cache-Control', 'no-store')
    return c.json(await specDetail(c, created), 201)
  })

  app.get('/specs/:id', withReadContext, async (c) => {
    const detail = await specDetail(c, specId(c))
    cacheHeaders(c)
    c.header('Vary', 'Authorization')
    return c.json(detail)
  })

  app.put('/specs/:id/themes/:themeId', withContext, async (c) => {
    requireEditor(c)
    const id = specId(c)
    const themeId = specId(c, 'themeId')
    const expected = expectedVersion(c)
    const { included } = parseBody(includeThemeSchema, await readJson(c))
    try {
      await setThemeIncluded(getDb(), c.get('ctx'), id, themeId, included, expected)
    } catch (err) {
      return specError(err)
    }
    c.header('Cache-Control', 'no-store')
    return c.json(await specDetail(c, id))
  })

  // A step action carries the version of that step, so two people reviewing the same step cannot both succeed.
  const stepAction = async (c: Context, schema: Parameters<typeof parseBody>[0] | null, run: (stepId: string, expected: number, input: any) => Promise<string>) => {
    requireEditor(c)
    const stepId = specId(c)
    const expected = expectedVersion(c)
    const input = schema ? parseBody(schema, await readJson(c)) : undefined
    let id: string
    try {
      id = await run(stepId, expected, input)
    } catch (err) {
      return specError(err)
    }
    c.header('Cache-Control', 'no-store')
    return c.json(await specDetail(c, id))
  }
  app.post('/agent-steps/:id/approve', withContext, limited('ai', 30), (c) => stepAction(c, null, (stepId, v) => approveStep(getDb(), ai, c.get('ctx'), stepId, v, c.req.query('draftNext') !== 'false')))
  app.post('/agent-steps/:id/draft', withContext, limited('ai', 30), (c) => stepAction(c, null, (stepId, v) => draftWaitingStep(getDb(), ai, c.get('ctx'), stepId, v)))
  app.post('/agent-steps/:id/redo', withContext, limited('ai', 30), (c) => stepAction(c, redoSchema, (stepId, v, input) => redoStep(getDb(), ai, c.get('ctx'), stepId, v, input.instructions)))
  app.patch('/agent-steps/:id', withContext, (c) => stepAction(c, editStepSchema, (stepId, v, input) => editStep(getDb(), c.get('ctx'), stepId, v, input.text)))

  // What "Update board" would change (preview) or does (apply). Never removes a story that has been worked on.
  app.post('/specs/:id/board-sync', withContext, async (c) => {
    requireEditor(c)
    const id = specId(c)
    const input = parseBody(boardSyncSchema, await readJson(c))
    let result
    try {
      result = await syncBoard(getDb(), c.get('ctx'), id, input.apply === true)
    } catch (err) {
      return specError(err)
    }
    c.header('Cache-Control', 'no-store')
    return c.json(result)
  })

  app.post('/specs/:id/publish', withContext, async (c) => {
    requireEditor(c)
    const id = specId(c)
    let result
    try {
      result = await publishSpec(getDb(), c.get('ctx'), id, expectedVersion(c))
    } catch (err) {
      return specError(err)
    }
    // The approvers are told the requirements are out (and the launch is started if it was not): a failure here never undoes the publish.
    await afterRequirements({ db: getDb(), env, mailer, slack: await slackOf(c) }, c.get('ctx'), result.projectId)
    await matchAfterChange(getDb(), ai, c.get('ctx').workspaceId, result.projectId) // the published requirements are part of what it is about
    c.header('Cache-Control', 'no-store')
    return c.json({ specId: id, ...result }, 201)
  })

  app.delete('/specs/:id', withContext, async (c) => {
    requireEditor(c)
    const permanent = c.req.query('permanent') === 'true'
    // Published requirements are never discarded: that would remove the stories made from them. They are returned to draft instead (POST /specs/{id}/reopen).
    const target = (await getDb().query(`select s.project_id, s.status, p.kind from delivery.specs s join core.projects p on p.id = s.project_id where s.id = $1`, [specId(c)])).rows[0]
    if (target?.status === 'published' && target.kind === 'research') await assertUnlocked(getDb(), target.project_id as string)
    if (permanent) {
      requireOwner(c)
      const owner = (await getDb().query(`select project_id from delivery.specs where id = $1`, [specId(c)])).rows[0]
      await assertNotHeld(getDb(), c.get('ctx').workspaceId, (owner?.project_id as string | undefined) ?? null)
    }
    if (!(await deleteSpec(getDb(), c.get('ctx'), specId(c), { permanent }))) throw new ApiError(404, 'not_found', 'No such document.')
    c.header('Cache-Control', 'no-store')
    return c.body(null, 204)
  })

  // The lock on a project whose requirements are published, and who may lift it.
  app.get('/projects/:id/lock', withReadContext, async (c) => {
    const id = projectId(c)
    if (!(await getProjectDetail(getDb(), c.get('ctx').workspaceId, id))) throw new ApiError(404, 'not_found', 'No such project.')
    const lock = await projectLock(getDb(), id)
    c.header('Cache-Control', 'no-store')
    return c.json({ ...lock, canReopen: lock.locked && !lock.permanent && !c.get('ctx').anonymous && (await mayReopen(getDb(), c.get('ctx'), id)) })
  })

  // What is already known about each linked topic (automatic matching, slice 6): accounts, other projects the caller's teams can see, and themes that cover it.
  const withKnown = async (ctx: RequestContext, id: string, links: Awaited<ReturnType<typeof listTopicLinks>>) => ({
    ...links,
    known: await knownAbout(getDb(), ctx.workspaceId, id, links.links.map((l) => l.topicId), visibleTeamIds(ctx)),
  })
  // The Pulse topics a project is about: the ones it was started from, ones a person added, and suggestions the system found by the words they share. Anyone who may
  // see the project reads them; someone who may edit also brings the suggestions up to date. After the launch's go they can still change; a link made then is marked as after launch.
  app.get('/projects/:id/topic-links', withReadContext, async (c) => {
    const id = projectId(c)
    const ctx = c.get('ctx')
    if (!(await getProjectDetail(getDb(), ctx.workspaceId, id))) throw new ApiError(404, 'not_found', 'No such project.')
    c.header('Cache-Control', 'no-store')
    // With AI matching on, the hourly run keeps the suggestions; a look here does not overwrite the model's with shared words.
    return c.json(await withKnown(ctx, id, await listTopicLinks(getDb(), ctx.workspaceId, id, !ctx.anonymous && (ctx.role === 'owner' || ctx.role === 'editor') && !aiMatchingOn(env, ai.provider))))
  })
  app.put('/projects/:id/topic-links', withContext, async (c) => {
    const id = projectId(c)
    requireEditor(c)
    const input = parseBody(topicLinkSchema, await readJson(c))
    const ctx = c.get('ctx')
    try {
      const { watched } = await setLinkState(getDb(), ctx, id, input.topicId, input.state)
      // After the go the watch follows the links as they are now (automatic matching, slice 5).
      if (watched) await refreshWatchTopics(getDb(), ctx.workspaceId, id)
    } catch (err) {
      if (err instanceof LastWatchedTopic) throw new ApiError(409, 'last_watched_topic', 'This is the only topic the launch is watched on. Add another before removing it.')
      if (err instanceof UnknownLinkTopic) throw new ApiError(404, 'not_found', 'No such topic.')
      throw err
    }
    c.header('Cache-Control', 'no-store')
    return c.json(await withKnown(ctx, id, await listTopicLinks(getDb(), ctx.workspaceId, id, false)))
  })

  // Returns published requirements to draft (a workspace owner, or the launch's final approver; never once a Jira ticket exists). A reason is required and is audited.
  app.post('/specs/:id/reopen', withContext, async (c) => {
    const id = specId(c)
    const target = (await getDb().query(`select project_id from delivery.specs where id = $1 and workspace_id = $2`, [id, c.get('ctx').workspaceId])).rows[0]
    if (!target) throw new ApiError(404, 'not_found', 'No such document.')
    if (!(await mayReopen(getDb(), c.get('ctx'), target.project_id as string))) throw new ApiError(403, 'forbidden', `Only a workspace owner or the final ${T.approver} can return published requirements to draft.`)
    const input = parseBody(reopenSchema, await readJson(c))
    try {
      await reopenSpec(getDb(), c.get('ctx'), id, input.reason.trim())
    } catch (err) {
      if (err instanceof TicketsExist) throw new ApiError(409, 'tickets_exist', PERMANENT_LOCK_MESSAGE)
      return specError(err)
    }
    await afterReopen({ db: getDb(), env, mailer, slack: await slackOf(c) }, c.get('ctx'), target.project_id as string, input.reason.trim())
    c.header('Cache-Control', 'no-store')
    return c.json(await specDetail(c, id))
  })

  // Workspace setup, the guided onboarding for workspace owners: five categories in order, each read from the workspace and marked done (or skipped, if optional) by an owner.
  const jiraConnected = async (workspaceId: string) => !!(await integrations(workspaceId)).jira
  app.get('/setup', withContext, async (c) => {
    requireOwner(c)
    c.header('Cache-Control', 'private, no-store')
    return c.json(await getSetup(getDb(), c.get('ctx').workspaceId, await jiraConnected(c.get('ctx').workspaceId)))
  })
  app.put('/setup/:step', withContext, async (c) => {
    requireOwner(c)
    const input = parseBody(setupSchema, await readJson(c))
    const ws = c.get('ctx').workspaceId
    try {
      c.header('Cache-Control', 'private, no-store')
      return c.json(await markSetup(getDb(), c.get('ctx'), c.req.param('step') ?? '', input.status, await jiraConnected(ws), input.acknowledged))
    } catch (err) {
      if (err instanceof BadSetupStep) throw new ApiError(404, 'not_found', 'No such setup step.')
      if (err instanceof NotOptional) throw new ApiError(422, 'validation_failed', 'Only an optional step can be skipped.', 'status')
      if (err instanceof SetupLocked) throw new ApiError(409, 'setup_locked', 'Finish the earlier steps first.')
      if (err instanceof SetupNotReady) throw new ApiError(409, 'setup_not_ready', 'Something in this step is not done yet.')
      throw err
    }
  })

  // Pulse: customer signals for early problem framing. Only while an owner has switched Pulse on for the workspace (pulse.ts, `pulseOn`). Anyone
  // else gets the answer a page that does not exist would give, so a viewer cannot tell it is there. The switch itself is an owner's setting in Settings.
  // `need` is what the route asks for: view (default), edit (owners and editors), or owner (settings). Someone with no access at all gets the not-found answer; someone who can
  // see Pulse but not do this gets a plain refusal.
  const pulseOnly = async (c: Context, need: 'view' | 'edit' | 'owner' = 'view') => {
    const ctx = c.get('ctx')
    const access = await pulseAccess(getDb(), ctx)
    if (!access) throw new ApiError(404, 'not_found', 'Not found.')
    if (need === 'edit' && access !== 'edit') throw new ApiError(403, 'forbidden', 'You can view Pulse but not change it.')
    if (need === 'owner' && ctx.role !== 'owner') throw new ApiError(403, 'forbidden', 'Only an owner can change this.')
  }
  const signalId = (c: Context) => {
    const id = c.req.param('id') ?? ''
    if (!UUID.test(id)) throw new ApiError(404, 'not_found', 'Not found.')
    return id
  }
  app.get('/pulse/preview', withContext, async (c) => {
    if (c.get('ctx').role !== 'owner') throw new ApiError(403, 'forbidden', 'Only an owner can change previews.')
    c.header('Cache-Control', 'private, no-store')
    return c.json({ enabled: await pulseEnabled(getDb(), c.get('ctx').workspaceId) })
  })
  app.put('/pulse/preview', withContext, async (c) => {
    if (c.get('ctx').role !== 'owner') throw new ApiError(403, 'forbidden', 'Only an owner can change previews.')
    const input = parseBody(pulsePreviewSchema, await readJson(c))
    await setPulsePreview(getDb(), c.get('ctx'), input.enabled)
    c.header('Cache-Control', 'private, no-store')
    return c.json({ enabled: input.enabled })
  })
  // Whether the read-only demo visitor may see Pulse (look only). An owner's setting, off unless chosen.
  app.get('/pulse/demo', withContext, async (c) => {
    if (c.get('ctx').role !== 'owner') throw new ApiError(403, 'forbidden', 'Only an owner can change this.')
    c.header('Cache-Control', 'private, no-store')
    return c.json({ enabled: await pulseDemoEnabled(getDb(), c.get('ctx').workspaceId) })
  })
  app.put('/pulse/demo', withContext, async (c) => {
    if (c.get('ctx').role !== 'owner') throw new ApiError(403, 'forbidden', 'Only an owner can change this.')
    const input = parseBody(pulsePreviewSchema, await readJson(c))
    await setPulseDemo(getDb(), c.get('ctx'), input.enabled)
    c.header('Cache-Control', 'private, no-store')
    return c.json({ enabled: input.enabled })
  })
  // Harmonic: a team's version of the core design system, and a stand-alone gallery of prototypes (timbre.ts). Only while an owner has switched Harmonic on; anyone with no access gets the
  // answer a page that does not exist gives. Everyone signed in may read; owners and editors change the draft and the gallery; only an owner releases or restores a version.
  const timbreOnly = async (c: Context, need: 'view' | 'edit' | 'owner' = 'view') => {
    const access = await timbreAccess(getDb(), c.get('ctx'))
    if (!access) throw new ApiError(404, 'not_found', 'Not found.')
    if (need === 'edit' && access === 'view') throw new ApiError(403, 'forbidden', 'You can view Harmonic but not change it.')
    if (need === 'owner' && access !== 'owner') throw new ApiError(403, 'forbidden', 'Only an owner can do this.')
  }
  const timbreErrors = async <T,>(run: () => Promise<T>): Promise<T> => {
    try {
      return await run()
    } catch (err) {
      if (err instanceof TimbreNotFound) throw new ApiError(404, 'not_found', 'Not found.')
      if (err instanceof TimbreRefused) throw new ApiError(err.code === 'invalid_value' || err.code === 'contrast' || err.code === 'invalid_import' ? 422 : 409, err.code === 'invalid_value' ? 'validation_failed' : err.code, err.message, err.field, err.extra)
      throw err
    }
  }
  const timbreItemId = (c: Context) => {
    const id = c.req.param('id') ?? ''
    if (!/^(dark:)?[a-z][a-z0-9-]{0,60}$/.test(id)) throw new ApiError(404, 'not_found', 'Not found.')
    return id
  }
  const timbreNumber = (v: string | undefined) => {
    const n = Number(v)
    if (!Number.isInteger(n) || n < 0) throw new ApiError(422, 'validation_failed', 'Give a version number.')
    return n
  }
  app.get('/timbre/preview', withContext, async (c) => {
    if (c.get('ctx').role !== 'owner') throw new ApiError(403, 'forbidden', 'Only an owner can change previews.')
    c.header('Cache-Control', 'private, no-store')
    return c.json({ enabled: await timbreEnabled(getDb(), c.get('ctx').workspaceId) })
  })
  app.put('/timbre/preview', withContext, async (c) => {
    if (c.get('ctx').role !== 'owner') throw new ApiError(403, 'forbidden', 'Only an owner can change previews.')
    const input = parseBody(pulsePreviewSchema, await readJson(c))
    await setTimbrePreview(getDb(), c.get('ctx'), input.enabled)
    c.header('Cache-Control', 'private, no-store')
    return c.json({ enabled: input.enabled })
  })
  // Whether the read-only demo visitor may see Harmonic (look only). An owner's setting, off unless chosen.
  app.get('/timbre/demo', withContext, async (c) => {
    if (c.get('ctx').role !== 'owner') throw new ApiError(403, 'forbidden', 'Only an owner can change this.')
    c.header('Cache-Control', 'private, no-store')
    return c.json({ enabled: await timbreDemoEnabled(getDb(), c.get('ctx').workspaceId) })
  })
  app.put('/timbre/demo', withContext, async (c) => {
    if (c.get('ctx').role !== 'owner') throw new ApiError(403, 'forbidden', 'Only an owner can change this.')
    const input = parseBody(pulsePreviewSchema, await readJson(c))
    await setTimbreDemo(getDb(), c.get('ctx'), input.enabled)
    c.header('Cache-Control', 'private, no-store')
    return c.json({ enabled: input.enabled })
  })
  app.get('/timbre/design-system', withReadContext, async (c) => {
    await timbreOnly(c)
    c.header('Cache-Control', 'private, no-store')
    return c.json(await getDesignSystem(getDb(), c.get('ctx')))
  })
  app.put('/timbre/design-system/items/:id', withContext, async (c) => {
    await timbreOnly(c, 'edit')
    const id = timbreItemId(c)
    const input = parseBody(timbreItemSchema, await readJson(c))
    await timbreErrors(() => setOverride(getDb(), c.get('ctx'), id, input.value))
    await afterDraftEdit(c.get('ctx'))
    return c.json(await getDesignSystem(getDb(), c.get('ctx')))
  })
  app.post('/timbre/design-system/check', withContext, async (c) => {
    await timbreOnly(c, 'edit')
    const input = parseBody(timbreChangesSchema, await readJson(c))
    c.header('Cache-Control', 'private, no-store')
    return c.json({ errors: (await checkChanges(getDb(), c.get('ctx'), input.changes)).errors })
  })
  app.put('/timbre/design-system/items', withContext, async (c) => {
    await timbreOnly(c, 'edit')
    const input = parseBody(timbreChangesSchema, await readJson(c))
    await timbreErrors(() => setOverrides(getDb(), c.get('ctx'), input.changes))
    await afterDraftEdit(c.get('ctx'))
    return c.json(await getDesignSystem(getDb(), c.get('ctx')))
  })
  app.delete('/timbre/design-system/items/:id', withContext, async (c) => {
    await timbreOnly(c, 'edit')
    await timbreErrors(() => clearOverride(getDb(), c.get('ctx'), timbreItemId(c)))
    await afterDraftEdit(c.get('ctx'))
    return c.json(await getDesignSystem(getDb(), c.get('ctx')))
  })
  app.post('/timbre/design-system/discard', withContext, async (c) => {
    await timbreOnly(c, 'edit')
    await discardDraft(getDb(), c.get('ctx'))
    await afterDraftEdit(c.get('ctx'))
    return c.json(await getDesignSystem(getDb(), c.get('ctx')))
  })
  // Every release goes through approval (slice A5): an owner asks, the stakeholders answer, and the last approval writes the version.
  const tellApproval = async (ctx: RequestContext) => {
    const a = await currentApproval(getDb(), ctx)
    if (a) await sendApprovalMessages({ db: getDb(), env, mailer, slackFor }, ctx.workspaceId, a.requestId)
  }
  const afterDraftEdit = async (ctx: RequestContext) => {
    if ((await timbreErrors(() => followDraft(getDb(), ctx))) !== 'none') await tellApproval(ctx)
  }
  app.post('/timbre/design-system/release', withContext, async (c) => {
    await timbreOnly(c, 'owner')
    const input = parseBody(timbreReleaseSchema, await readJson(c))
    await timbreErrors(() => askToRelease(getDb(), c.get('ctx'), input.note))
    await tellApproval(c.get('ctx'))
    return c.json({ approval: await currentApproval(getDb(), c.get('ctx')), ...(await getDesignSystem(getDb(), c.get('ctx'))) }, 202)
  })
  app.get('/timbre/approval', withReadContext, async (c) => {
    await timbreOnly(c)
    c.header('Cache-Control', 'private, no-store')
    return c.json({ approval: await currentApproval(getDb(), c.get('ctx')) })
  })
  app.post('/timbre/approval/answers', withContext, async (c) => {
    await timbreOnly(c)
    const input = parseBody(timbreAnswerSchema, await readJson(c))
    const open = await currentApproval(getDb(), c.get('ctx'))
    if (!open || open.status !== 'open') throw new ApiError(409, 'not_open', 'Nothing is waiting for approval.')
    try {
      await decideApproval(getDb(), c.get('ctx'), open.requestId, input.stage, { outcome: input.outcome, reason: input.reason ?? '' })
    } catch (err) {
      if (err instanceof CannotDecide) {
        const say: Record<string, [403 | 404 | 409 | 422, string]> = {
          not_reviewer: [403, `Only ${T.a('approver')} or ${T.a('backup')} of this stage can answer it.`],
          reason_needed: [422, 'Say why, so the person who asked knows what to change.'],
          answer_not_allowed: [422, 'That answer is not one this stage takes.'],
          stage_unknown: [404, 'No such stage.'],
          stage_waiting: [409, 'This stage is not open yet.'],
        }
        const [status, message] = say[err.problem] ?? [409 as const, 'That answer cannot be given now.']
        throw new ApiError(status, err.problem, message)
      }
      if (err instanceof RequestClosed) throw new ApiError(409, 'not_open', 'Nothing is waiting for approval.')
      if (err instanceof ApprovalRequestNotFound) throw new ApiError(404, 'not_found', 'Not found.')
      throw err
    }
    await tellApproval(c.get('ctx'))
    return c.json({ approval: await currentApproval(getDb(), c.get('ctx')), ...(await getDesignSystem(getDb(), c.get('ctx'))) })
  })
  app.post('/timbre/approval/withdraw', withContext, async (c) => {
    await timbreOnly(c, 'owner')
    const open = await currentApproval(getDb(), c.get('ctx'))
    if (!open || open.status !== 'open') throw new ApiError(409, 'not_open', 'Nothing is waiting for approval.')
    await withdrawApprovalRequest(getDb(), c.get('ctx'), open.requestId)
    return c.json({ approval: await currentApproval(getDb(), c.get('ctx')), ...(await getDesignSystem(getDb(), c.get('ctx'))) })
  })
  app.get('/timbre/versions', withReadContext, async (c) => {
    await timbreOnly(c)
    c.header('Cache-Control', 'private, no-store')
    const approvals = await versionApprovals(getDb(), c.get('ctx'))
    return c.json({ versions: (await listVersions(getDb(), c.get('ctx'))).map((v) => ({ ...v, approvals: approvals.get(v.number) ?? [] })) })
  })
  app.get('/timbre/versions/compare', withReadContext, async (c) => {
    await timbreOnly(c)
    const to = c.req.query('to') === 'draft' ? 'draft' : timbreNumber(c.req.query('to'))
    c.header('Cache-Control', 'private, no-store')
    return c.json(await timbreErrors(() => compareVersions(getDb(), c.get('ctx'), timbreNumber(c.req.query('from')), to)))
  })
  app.get('/timbre/versions/:number/tokens', withReadContext, async (c) => {
    await timbreOnly(c)
    const n = timbreNumber(c.req.param('number'))
    const file = await timbreErrors(() => versionTokens(getDb(), c.get('ctx'), n))
    c.header('Cache-Control', 'private, no-store')
    c.header('Content-Disposition', `attachment; filename="harmonic-version-${n}.json"`)
    return c.json(file)
  })
  app.get('/timbre/versions/:number/figma', withReadContext, async (c) => {
    await timbreOnly(c)
    const n = timbreNumber(c.req.param('number'))
    const file = await timbreErrors(() => figmaTokens(getDb(), c.get('ctx'), n))
    c.header('Cache-Control', 'private, no-store')
    c.header('Content-Disposition', `attachment; filename="harmonic-version-${n}-figma-tokens.json"`)
    return c.json(file)
  })
  app.post('/timbre/versions/:number/restore', withContext, async (c) => {
    await timbreOnly(c, 'owner')
    await timbreErrors(() => askToRestore(getDb(), c.get('ctx'), timbreNumber(c.req.param('number'))))
    await tellApproval(c.get('ctx'))
    return c.json({ approval: await currentApproval(getDb(), c.get('ctx')), ...(await getDesignSystem(getDb(), c.get('ctx'))) }, 202)
  })
  // Harmonic's home page (timbre-home.ts): where the release stands, the newest prototypes and what happened lately; and one search over everything in Harmonic.
  app.get('/timbre/home', withReadContext, async (c) => {
    await timbreOnly(c)
    c.header('Cache-Control', 'private, no-store')
    return c.json(await homeSummary(getDb(), c.get('ctx')))
  })
  app.get('/timbre/search', withReadContext, async (c) => {
    await timbreOnly(c)
    const q = c.req.query('q') ?? ''
    if (q.length > MAX_QUERY) throw new ApiError(422, 'validation_failed', `Search for at most ${MAX_QUERY} characters.`, 'q')
    c.header('Cache-Control', 'private, no-store')
    return c.json({ results: await searchHarmonic(getDb(), c.get('ctx'), q) })
  })
  app.get('/timbre/prototypes', withReadContext, async (c) => {
    await timbreOnly(c)
    const q = (k: string) => c.req.query(k) || undefined
    c.header('Cache-Control', 'private, no-store')
    return c.json(await listPrototypes(getDb(), c.get('ctx'), { status: q('status'), owner: q('owner'), product: q('product'), pattern: q('pattern'), tag: q('tag'), q: q('q') }))
  })
  // Connecting and importing a team's design system (step 2b, timbre-import.ts): only the results file `design-rules import` wrote on their machine is uploaded.
  app.get('/timbre/sources', withReadContext, async (c) => {
    await timbreOnly(c)
    c.header('Cache-Control', 'private, no-store')
    return c.json(await listTimbreSources(getDb(), c.get('ctx')))
  })
  app.post('/timbre/sources', withContext, async (c) => {
    await timbreOnly(c, 'edit')
    const input = parseBody(timbreStorybookSchema, await readJson(c))
    return c.json(await addStorybook(getDb(), c.get('ctx'), input), 201)
  })
  app.delete('/timbre/sources/:id', withContext, async (c) => {
    await timbreOnly(c, 'edit')
    const id = c.req.param('id') ?? ''
    if (!UUID.test(id)) throw new ApiError(404, 'not_found', 'Not found.')
    await timbreErrors(() => removeTimbreSource(getDb(), c.get('ctx'), id))
    return c.body(null, 204)
  })
  app.post('/timbre/imports', withContext, async (c) => {
    await timbreOnly(c, 'edit')
    const text = await c.req.text()
    if (text.length > MAX_IMPORT_BYTES) throw new ApiError(422, 'too_large', 'The import file is larger than 1 MB. Import fewer packages or folders at a time.')
    let body: unknown
    try { body = JSON.parse(text) } catch { throw new ApiError(422, 'invalid_import', 'The file is not a Harmonic import (not JSON): make it with design-rules import.') }
    return c.json(await timbreErrors(() => uploadImport(getDb(), c.get('ctx'), body)), 201)
  })
  const importId = (c: Context) => {
    const id = c.req.param('id') ?? ''
    if (!UUID.test(id)) throw new ApiError(404, 'not_found', 'Not found.')
    return id
  }
  app.get('/timbre/imports/:id', withReadContext, async (c) => {
    await timbreOnly(c)
    c.header('Cache-Control', 'private, no-store')
    return c.json(await timbreErrors(() => getImport(getDb(), c.get('ctx'), importId(c))))
  })
  app.post('/timbre/imports/:id/submit', withContext, async (c) => {
    await timbreOnly(c, 'owner')
    const detail = await timbreErrors(() => submitImport(getDb(), c.get('ctx'), importId(c)))
    await tellApproval(c.get('ctx'))
    return c.json(detail, 202)
  })

  // Drift monitoring (timbre-monitor.ts): live pages a team watches, checked by hand. The same access as the rest of Harmonic.
  const monitorId = (c: Context) => {
    const id = c.req.param('id') ?? ''
    if (!UUID.test(id)) throw new ApiError(404, 'not_found', 'Not found.')
    return id
  }
  app.get('/timbre/monitor/pages', withReadContext, async (c) => {
    await timbreOnly(c)
    c.header('Cache-Control', 'private, no-store')
    return c.json({ pages: await listMonitorPages(getDb(), c.get('ctx')), trend: await monitorTrend(getDb(), c.get('ctx')), weekly: { enabled: await weeklyEnabled(getDb(), c.get('ctx').workspaceId), lastRun: await lastRun(getDb(), c.get('ctx')) }, darkChecks: await darkChecksOn(getDb(), c.get('ctx').workspaceId) })
  })
  app.put('/timbre/monitor/weekly', withContext, async (c) => {
    await timbreOnly(c, 'owner')
    const input = parseBody(pulsePreviewSchema, await readJson(c))
    await setWeekly(getDb(), c.get('ctx'), input.enabled)
    return c.json({ enabled: input.enabled })
  })
  app.put('/timbre/monitor/dark-checks', withContext, async (c) => {
    await timbreOnly(c, 'owner')
    const input = parseBody(pulsePreviewSchema, await readJson(c))
    await timbreErrors(() => setDarkChecks(getDb(), c.get('ctx'), input.enabled))
    return c.json({ enabled: input.enabled })
  })
  app.get('/timbre/monitor/pages/:id', withReadContext, async (c) => {
    await timbreOnly(c)
    c.header('Cache-Control', 'private, no-store')
    return c.json(await timbreErrors(() => monitorPageDetail(getDb(), c.get('ctx'), monitorId(c))))
  })
  app.post('/timbre/monitor/pages', withContext, async (c) => {
    await timbreOnly(c, 'edit')
    const input = parseBody(timbreMonitorPageSchema, await readJson(c))
    return c.json(await timbreErrors(() => addMonitorPage(getDb(), c.get('ctx'), input)), 201)
  })
  app.delete('/timbre/monitor/pages/:id', withContext, async (c) => {
    await timbreOnly(c, 'edit')
    await timbreErrors(() => removeMonitorPage(getDb(), c.get('ctx'), monitorId(c)))
    return c.body(null, 204)
  })
  // Its own limit, higher than a prototype check's: "Run check" goes through every watched page one after another.
  app.post('/timbre/monitor/pages/:id/check', withContext, limited('timbre-monitor', 30), async (c) => {
    await timbreOnly(c, 'edit')
    if (!timbreCheck || env.DESIGN_CAPTURE === 'false') throw new ApiError(503, 'capture_unavailable', 'Checking a page is switched off on this deployment.')
    try {
      return c.json(await timbreErrors(() => checkMonitorPage(getDb(), c.get('ctx'), monitorId(c), timbreCheck, { previewUrl: workStore ? env.CURRENT_WORK_PREVIEW_URL : undefined })), 201)
    } catch (err) {
      if (err instanceof CaptureError) throw new ApiError(422, 'check_failed', err.message)
      throw err
    }
  })

  // Current work (current-work.ts): uploaded design versions, opened through links on the preview host (current-work-serve.ts). Off unless the
  // deployment has a file store (CURRENT_WORK_STORE) and a preview address (CURRENT_WORK_PREVIEW_URL); then the same access as the rest of Harmonic.
  const workStore = options.currentWorkStore ?? storeFor(env)
  const workOnly = async (c: Context, need: 'view' | 'edit' | 'owner' = 'view') => {
    if (!workStore || !env.CURRENT_WORK_PREVIEW_URL) throw new ApiError(404, 'not_found', 'Not found.')
    await timbreOnly(c, need)
    return workStore
  }
  const workErrors = async <T,>(run: () => Promise<T>): Promise<T> => {
    try {
      return await run()
    } catch (err) {
      if (err instanceof CurrentWorkNotFound) throw new ApiError(404, 'not_found', 'Not found.')
      if (err instanceof CurrentWorkRefused) throw new ApiError(err.status, err.code, err.message, err.field, err.extra)
      throw err
    }
  }
  const workId = (c: Context) => {
    const id = c.req.param('id') ?? ''
    if (!UUID.test(id)) throw new ApiError(404, 'not_found', 'Not found.')
    return id
  }
  const workForm = async (c: Context) => {
    try {
      return await c.req.formData()
    } catch {
      throw new ApiError(422, 'invalid_upload', 'Send the folder as a multipart form, one field per file named file:<path>.', 'files')
    }
  }
  // The design-rules publish command (slice 4) calls these with a person's own publish token instead of a session. The token stands for that
  // person exactly (contextForUser: their role and teams now), so every rule below applies unchanged; a token whose person may no longer
  // edit is refused by the routes' own edit check. Any other request goes through the ordinary sign-in.
  const publishIdentity: MiddlewareHandler = async (c, next) => {
    const holder = await publishHolder(platformDb(), c.req.header('authorization'))
    const ctx = holder && (await contextForUser(platformDb(), holder.workspaceId, holder.userId))
    if (!holder || !ctx) throw new ApiError(401, 'invalid_token', 'That publish token is not valid. Make a new one in Harmonic, under Current work.')
    c.set('ctx', ctx)
    await scope.run(ctx.workspaceId, () => touchPublishToken(getDb(), holder))
    return next()
  }
  const orPublish = (session: MiddlewareHandler): MiddlewareHandler => {
    const viaToken = inTeams(publishIdentity)
    return (c, next) => (isPublishToken(c.req.header('authorization')) ? viaToken(c, next) : session(c, next))
  }
  const workEdit = orPublish(withContext)
  const workRead = orPublish(withReadContext)
  // Slice 5: a design's Slack channel (current-work-slack.ts). Posts go after the change is saved and never fail it.
  const workSlack = async (c: Context) => ({ db: getDb(), env, slack: await slackOf(c) })
  const workDesign = async (c: Context, id: string) => {
    const d = await getWorkDesign(getDb(), c.get('ctx'), id)
    return { ...d, slack: { ...d.slack, connected: !!(await slackOf(c)).live } }
  }
  app.get('/current-work/publish-tokens', withContext, async (c) => {
    await workOnly(c, 'edit')
    c.header('Cache-Control', 'private, no-store')
    return c.json({ tokens: await listPublishTokens(getDb(), c.get('ctx')) })
  })
  app.post('/current-work/publish-tokens', withContext, limited('current-work-token', 10), async (c) => {
    await workOnly(c, 'edit')
    const input = parseBody(currentWorkPublishTokenSchema, await readJson(c))
    c.header('Cache-Control', 'private, no-store')
    return c.json(await workErrors(() => createPublishToken(getDb(), c.get('ctx'), input.label ?? null)), 201)
  })
  app.delete('/current-work/publish-tokens/:id', withContext, async (c) => {
    await workOnly(c, 'edit')
    await workErrors(() => revokePublishToken(getDb(), c.get('ctx'), workId(c)))
    return c.body(null, 204)
  })
  // The rendered check of one version: our browser opens it through a fresh expiring link and the core rules score it. Kept on the version.
  app.post('/current-work/versions/:id/check', workEdit, limited('current-work-check', 10), async (c) => {
    await workOnly(c, 'edit')
    if (!timbreCheck || env.DESIGN_CAPTURE === 'false') throw new ApiError(503, 'capture_unavailable', 'Checking a page is switched off on this deployment.')
    try {
      const id = workId(c)
      const result = await workErrors(() => checkVersion(getDb(), c.get('ctx'), id, timbreCheck, env.CURRENT_WORK_PREVIEW_URL!, workStore!))
      await postWorkVersion(await workSlack(c), c.get('ctx').workspaceId, id)
      return c.json(result, 201)
    } catch (err) {
      if (err instanceof CaptureError) throw new ApiError(422, 'check_failed', err.message)
      throw err
    }
  })
  // Slice 6: a version flagged final (or not). Flagging adds the design to Monitoring the first time and replies in the version's Slack thread.
  app.post('/current-work/versions/:id/final', withContext, async (c) => {
    await workOnly(c, 'edit')
    const id = workId(c)
    const ctx = c.get('ctx')
    const done = await workErrors(() => markFinal(getDb(), ctx, id))
    if (done.changed) await postWorkFinal(await workSlack(c), ctx.workspaceId, id, ctx.displayName ?? null)
    return c.json(await workDesign(c, done.designId))
  })
  app.delete('/current-work/versions/:id/final', withContext, async (c) => {
    await workOnly(c, 'edit')
    const done = await workErrors(() => unmarkFinal(getDb(), c.get('ctx'), workId(c)))
    return c.json(await workDesign(c, done.designId))
  })
  // Slice 8: the workspace's design storage, deleting a design (owners; it goes to the Trash), and the log (owners).
  const storageMb = env.CURRENT_WORK_STORAGE_MB ? Number(env.CURRENT_WORK_STORAGE_MB) : undefined
  const uploadBytes = (u: { files: { body: Uint8Array }[]; source: { body: Uint8Array }[] }) => [...u.files, ...u.source].reduce((n, f) => n + f.body.byteLength, 0)
  app.get('/current-work/storage', withReadContext, async (c) => {
    await workOnly(c)
    c.header('Cache-Control', 'private, no-store')
    return c.json(await storageState(getDb(), c.get('ctx').workspaceId, storageMb))
  })
  // Slice 9b: handing a final version off to engineering. `design-rules handoff` (a publish token, so orPublish) pulls the files and then reports the
  // branch and pull request; the pull request itself is opened from the customer's machine with their own login (current-work-handoff.ts).
  app.get('/current-work/settings', withReadContext, async (c) => {
    await workOnly(c)
    c.header('Cache-Control', 'private, no-store')
    return c.json(await workSettings(getDb(), c.get('ctx').workspaceId))
  })
  app.patch('/current-work/settings', withContext, async (c) => {
    await workOnly(c, 'owner')
    const input = parseBody(workSettingsSchema, await readJson(c))
    return c.json(await workErrors(() => setProductionRequired(getDb(), c.get('ctx'), input.productionRequired)))
  })
  app.get('/current-work/versions/:id/handoff', workEdit, limited('current-work-download', 30), async (c) => {
    const store = await workOnly(c, 'edit')
    c.header('Cache-Control', 'private, no-store')
    return c.json(await workErrors(() => handoffBundle(getDb(), store, c.get('ctx'), workId(c))))
  })
  app.post('/current-work/versions/:id/handoffs', workEdit, async (c) => {
    await workOnly(c, 'edit')
    const input = parseBody(workHandoffReportSchema, await readJson(c))
    const done = await workErrors(() => recordHandoff(getDb(), c.get('ctx'), workId(c), input))
    return c.json(await workDesign(c, done.designId), 201)
  })
  // Slice 10: Figma as a one-way backup (current-work-figma.ts). Harmonic never calls Figma; a person imports the page and says they did.
  app.post('/current-work/versions/:id/figma', withContext, async (c) => {
    await workOnly(c, 'edit')
    const input = parseBody(workFigmaSchema, await readJson(c))
    const done = await workErrors(() => recordFigmaSend(getDb(), c.get('ctx'), workId(c), input.url ?? null))
    return c.json(await workDesign(c, done.designId), 201)
  })
  app.get('/current-work/audit', withReadContext, async (c) => {
    await workOnly(c, 'owner')
    c.header('Cache-Control', 'private, no-store')
    const bad = (message: string) => new ApiError(422, 'validation_failed', message)
    const instant = (name: 'from' | 'to') => {
      const raw = c.req.query(name)
      if (!raw) return undefined
      const at = new Date(raw)
      if (Number.isNaN(at.getTime())) throw bad(`${name} is not a date.`)
      return at
    }
    const action = c.req.query('action')
    if (action && !isLogAction(action)) throw bad('action is not one of the kinds of action.')
    const filter = { from: instant('from'), to: instant('to'), person: c.req.query('person') || undefined, action: action && isLogAction(action) ? action : undefined, q: c.req.query('q')?.trim().slice(0, 100) || undefined }
    return c.json(await workErrors(() => workLog(getDb(), c.get('ctx'), filter)))
  })
  app.delete('/current-work/designs/:id', withContext, async (c) => {
    await workOnly(c, 'owner')
    await workErrors(() => deleteWorkDesign(getDb(), c.get('ctx'), workId(c)))
    return c.body(null, 204)
  })
  // The final versions to choose from in Signal Flow's Design step.
  app.get('/current-work/finals', withReadContext, async (c) => {
    await workOnly(c)
    c.header('Cache-Control', 'private, no-store')
    return c.json({ designs: await listFinals(getDb(), c.get('ctx')) })
  })
  // Slice 7: production and gallery approval of a final version, asked for and answered on the design's page (current-work-approvals.ts).
  app.get('/current-work/versions/:id', withReadContext, async (c) => {
    await workOnly(c)
    c.header('Cache-Control', 'private, no-store')
    return c.json(await workErrors(() => workVersionPlace(getDb(), c.get('ctx'), workId(c))))
  })
  const workKind = (c: Context) => {
    const k = c.req.param('kind') ?? ''
    if (!isWorkKind(k)) throw new ApiError(404, 'not_found', 'Not found.')
    return k
  }
  const KIND_WORDS = { production: 'production approval', gallery: 'gallery approval' } as const
  const approvalErrors2 = async <T,>(run: () => Promise<T>): Promise<T> => {
    try {
      return await workErrors(run)
    } catch (err) {
      if (err instanceof CannotDecide) {
        const say: Record<string, [403 | 404 | 409 | 422, string]> = {
          not_reviewer: [403, `Only ${T.a('approver')} or ${T.a('backup')} for this approval can answer it.`],
          reason_needed: [422, 'Say why, so the person who asked knows what to change.'],
          answer_not_allowed: [422, 'That answer is not one this stage takes.'],
        }
        const [status, message] = say[err.problem] ?? [409 as const, 'That answer cannot be given now.']
        throw new ApiError(status, err.problem, message)
      }
      if (err instanceof RequestClosed) throw new ApiError(409, 'not_open', 'Nothing is waiting for approval.')
      if (err instanceof ApprovalRequestNotFound) throw new ApiError(404, 'not_found', 'Not found.')
      if (err instanceof MayNotRequest) throw new ApiError(403, 'forbidden', 'Only an owner or editor can ask for approval.')
      if (err instanceof MayNotWithdraw) throw new ApiError(403, 'forbidden', 'Only an owner or the person who asked can withdraw it.')
      throw err
    }
  }
  const tellWorkApproval = async (c: Context, requestId: string) => {
    await sendApprovalMessages({ db: getDb(), env, mailer, slackFor }, c.get('ctx').workspaceId, requestId).catch((err) => console.error('approval messages failed', err instanceof Error ? err.name : 'error'))
  }
  app.post('/current-work/versions/:id/approvals/:kind', withContext, async (c) => {
    await workOnly(c, 'edit')
    const id = workId(c)
    const kind = workKind(c)
    const ctx = c.get('ctx')
    const done = await approvalErrors2(() => askWorkApproval(getDb(), ctx, id, kind))
    await tellWorkApproval(c, done.requestId)
    await postWorkApproval(await workSlack(c), ctx.workspaceId, id, `approval:${done.requestId}:asked`, (n) => `:hourglass_flowing_sand: Version ${n} was sent for ${KIND_WORDS[kind]}${ctx.displayName ? ` by ${slackText(ctx.displayName)}` : ''}.`)
    return c.json(await workDesign(c, done.designId), 201)
  })
  app.post('/current-work/versions/:id/approvals/:kind/answers', withContext, async (c) => {
    await workOnly(c, 'view')
    const id = workId(c)
    const kind = workKind(c)
    const ctx = c.get('ctx')
    const input = parseBody(workApprovalAnswerSchema, await readJson(c))
    const done = await approvalErrors2(() => answerWorkApproval(getDb(), ctx, id, kind, input.outcome, input.reason ?? ''))
    await tellWorkApproval(c, done.requestId)
    const verdict = { approved: 'approved', rejected: 'rejected', open: 'sent back with changes requested' }[done.status as 'approved' | 'rejected' | 'open'] ?? done.status
    if (done.status === 'approved' || done.status === 'rejected' || input.outcome === 'request_changes') {
      await postWorkApproval(await workSlack(c), ctx.workspaceId, id, `approval:${done.requestId}:${input.outcome}`, (n) => `:${done.status === 'approved' ? 'white_check_mark' : 'x'}: Version ${n} was ${verdict} for ${KIND_WORDS[kind]}${ctx.displayName ? ` by ${slackText(ctx.displayName)}` : ''}.`)
    }
    // A gallery entry made by this approval is checked once, like any entry, so its card has a score. A failed check never fails the answer.
    if (kind === 'gallery' && done.status === 'approved' && timbreCheck && env.DESIGN_CAPTURE !== 'false' && env.CURRENT_WORK_PREVIEW_URL) {
      try {
        const entry = (await getDb().query('select id from core.timbre_prototypes where workspace_id = $1 and work_version_id = $2', [ctx.workspaceId, id])).rows[0]
        if (entry) await runCheck(getDb(), ctx, entry.id, timbreCheck, { workAddress: async (versionId) => (await createLink(getDb(), ctx, versionId, 'expiring', env.CURRENT_WORK_PREVIEW_URL!)).url })
      } catch (err) {
        console.error('gallery entry check failed', err instanceof Error ? err.name : 'error')
      }
    }
    return c.json(await workDesign(c, done.designId))
  })
  app.post('/current-work/versions/:id/approvals/:kind/withdraw', withContext, async (c) => {
    await workOnly(c, 'edit')
    const done = await approvalErrors2(() => withdrawWorkApproval(getDb(), c.get('ctx'), workId(c), workKind(c)))
    return c.json(await workDesign(c, done.designId))
  })
  app.get('/current-work/versions/:id/picture', withReadContext, async (c) => {
    const store = await workOnly(c)
    const img = await workErrors(() => versionPicture(getDb(), store, c.get('ctx'), workId(c)))
    return new Response(new Uint8Array(img.data), { headers: { 'content-type': img.type, 'cache-control': 'private, max-age=86400', 'x-content-type-options': 'nosniff' } })
  })
  app.get('/current-work/designs', workRead, async (c) => {
    await workOnly(c)
    c.header('Cache-Control', 'private, no-store')
    const q = (k: string) => c.req.query(k) || undefined
    return c.json(await listDesigns(getDb(), c.get('ctx'), { q: q('q'), status: q('status'), owner: q('owner'), tag: q('tag') }))
  })
  app.post('/current-work/designs', workEdit, limited('current-work-upload', 20), async (c) => {
    const store = await workOnly(c, 'edit')
    const form = await workForm(c)
    const name = String(form.get('name') ?? '').trim()
    if (!name || name.length > 160) throw new ApiError(422, 'validation_failed', 'Give the design a name of up to 160 characters.', 'name')
    const upload = await workErrors(() => readUpload(form))
    await workErrors(() => assertUploadAllowed(getDb(), c.get('ctx'), upload))
    await workErrors(() => assertRoom(getDb(), c.get('ctx').workspaceId, uploadBytes(upload), storageMb))
    const made = await workErrors(() => createDesign(getDb(), store, c.get('ctx'), name, upload))
    return c.json({ design: await workDesign(c, made.id), skipped: upload.skipped }, 201)
  })
  app.get('/current-work/designs/:id', workRead, async (c) => {
    await workOnly(c)
    c.header('Cache-Control', 'private, no-store')
    return c.json(await workErrors(() => workDesign(c, workId(c))))
  })
  app.patch('/current-work/designs/:id', withContext, async (c) => {
    await workOnly(c, 'edit')
    const id = workId(c)
    const input = parseBody(currentWorkDesignPatchSchema, await readJson(c))
    const ctx = c.get('ctx')
    const slackChannel = channelOf(input.slackChannel)
    const deps = await workSlack(c)
    // A channel is looked up before it is saved, so a name the app cannot see (a typo, or a private channel it was not invited to) is said now.
    if (slackChannel && deps.slack.live) {
      try {
        await deps.slack.findChannel(slackChannel)
      } catch (err) {
        if (err instanceof SlackError && err.code === 'channel_not_found') {
          throw new ApiError(422, 'channel_not_found', `Slack has no channel #${slackChannel} that Signal Flow can see. For a private channel, invite the Signal Flow app to it first.`, 'slackChannel')
        }
        throw new ApiError(502, 'slack_failed', `Slack did not answer: ${err instanceof SlackError ? slackProblem(err.code) : 'try again'}.`, 'slackChannel')
      }
    }
    const before = await workErrors(() => getWorkDesign(getDb(), ctx, id))
    await workErrors(() => updateWorkDesign(getDb(), ctx, id, { ...input, slackChannel }))
    if (slackChannel && slackChannel !== before.slack.channel) {
      const latest = await latestWorkVersion(getDb(), ctx.workspaceId, id)
      if (latest) await postWorkVersion(deps, ctx.workspaceId, latest)
    }
    if (input.status === 'in_review' && before.status !== 'in_review') await postWorkReview(deps, ctx.workspaceId, id, ctx.displayName ?? null)
    return c.json(await workDesign(c, id))
  })
  app.post('/current-work/designs/:id/versions', workEdit, limited('current-work-upload', 20), async (c) => {
    const store = await workOnly(c, 'edit')
    const id = workId(c)
    const upload = await workErrors(async () => readUpload(await workForm(c)))
    await workErrors(() => assertUploadAllowed(getDb(), c.get('ctx'), upload))
    await workErrors(() => assertRoom(getDb(), c.get('ctx').workspaceId, uploadBytes(upload), storageMb))
    const design = await workErrors(() => addVersion(getDb(), store, c.get('ctx'), id, upload))
    await postWorkVersion(await workSlack(c), c.get('ctx').workspaceId, design.versions[0].id)
    return c.json({ design: await workDesign(c, id), skipped: upload.skipped }, 201)
  })
  // Anyone who can see Harmonic may open a version (an expiring link, their own way in); a permanent link, for sharing, needs an owner or editor.
  app.post('/current-work/versions/:id/links', withReadContext, limited('current-work-link', 60), async (c) => {
    const input = parseBody(currentWorkLinkSchema, await readJson(c))
    await workOnly(c, input.kind === 'permanent' ? 'edit' : 'view')
    c.header('Cache-Control', 'private, no-store')
    return c.json(await workErrors(() => createLink(getDb(), c.get('ctx'), workId(c), input.kind, env.CURRENT_WORK_PREVIEW_URL!)), 201)
  })
  // A version's files as a zip, for owners and editors. A download, never a page: sandboxed and sent as an attachment, so nothing in it runs here.
  app.get('/current-work/versions/:id/download', withReadContext, limited('current-work-download', 30), async (c) => {
    const store = await workOnly(c, 'edit')
    const file = await workErrors(() => versionZip(getDb(), store, c.get('ctx'), workId(c)))
    return new Response(file.body as BlobPart, {
      headers: {
        'content-type': 'application/zip',
        'content-disposition': `attachment; filename="${file.name}"`,
        'content-security-policy': "sandbox; default-src 'none'",
        'cache-control': 'private, no-store',
        'x-content-type-options': 'nosniff',
      },
    })
  })
  app.delete('/current-work/links/:id', withContext, async (c) => {
    await workOnly(c, 'edit')
    await workErrors(() => revokeLink(getDb(), c.get('ctx'), workId(c)))
    return c.body(null, 204)
  })

  app.post('/timbre/prototypes', withContext, async (c) => {
    await timbreOnly(c, 'edit')
    const input = parseBody(timbrePrototypeSchema, await readJson(c))
    return c.json(await createPrototype(getDb(), c.get('ctx'), input), 201)
  })
  const prototypeId = (c: Context) => {
    const id = c.req.param('id') ?? ''
    if (!UUID.test(id)) throw new ApiError(404, 'not_found', 'Not found.')
    return id
  }
  app.get('/timbre/prototypes/:id', withReadContext, async (c) => {
    await timbreOnly(c)
    c.header('Cache-Control', 'private, no-store')
    return c.json(await timbreErrors(() => getPrototype(getDb(), c.get('ctx'), prototypeId(c))))
  })
  app.patch('/timbre/prototypes/:id', withContext, async (c) => {
    await timbreOnly(c, 'edit')
    const input = parseBody(timbrePrototypePatchSchema, await readJson(c))
    return c.json(await timbreErrors(() => updatePrototype(getDb(), c.get('ctx'), prototypeId(c), input)))
  })
  // The rules: the core pack (read only, same for everyone) with its reasons, an owner's own rules built from templates.
  app.get('/timbre/rules', withReadContext, async (c) => {
    await timbreOnly(c)
    c.header('Cache-Control', 'private, no-store')
    return c.json(await listRules(getDb(), c.get('ctx')))
  })
  // Gaps (slice C): what is out of compliance now, read from each thing's newest check; the whole workspace may read it.
  app.get('/timbre/gaps', withReadContext, async (c) => {
    await timbreOnly(c)
    c.header('Cache-Control', 'private, no-store')
    return c.json(await listGaps(getDb(), c.get('ctx')))
  })
  // One flag per rule (2026-12-18): an owner tightens a rule to block at once, or returns it to Harmonic's own flag. No approval; the rules list answers.
  app.put('/timbre/rules/flags/:rule', withContext, async (c) => {
    await timbreOnly(c, 'owner')
    const input = parseBody(timbreRuleFlagSchema, await readJson(c))
    const id = c.req.param('rule') ?? ''
    if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(id) || id.length > 80) throw new ApiError(404, 'not_found', 'Not found.')
    const result = await timbreErrors(() => setRuleFlag(getDb(), c.get('ctx'), id, input.flag))
    return c.json({ result, ...(await listRules(getDb(), c.get('ctx'))) })
  })
  // A team's repos (step 3, task 5): an owner makes a token per repo; the repo uses it only for the two /timbre/ci routes below.
  app.get('/timbre/repos', withContext, async (c) => {
    await timbreOnly(c)
    c.header('Cache-Control', 'private, no-store')
    return c.json({ repos: await listRepoTokens(getDb(), c.get('ctx')) })
  })
  app.post('/timbre/repos', withContext, async (c) => {
    await timbreOnly(c, 'owner')
    const input = parseBody(timbreRepoSchema, await readJson(c))
    c.header('Cache-Control', 'no-store')
    return c.json(await timbreErrors(() => createRepoToken(getDb(), c.get('ctx'), input.repo, input.system ?? null)), 201)
  })
  app.delete('/timbre/repos/:id', withContext, async (c) => {
    await timbreOnly(c, 'owner')
    await timbreErrors(() => revokeRepoToken(getDb(), c.get('ctx'), c.req.param('id')))
    return c.body(null, 204)
  })
  app.post('/timbre/repos/:id/remove', withContext, async (c) => {
    await timbreOnly(c, 'owner')
    await timbreErrors(() => removeRevokedRepoToken(getDb(), c.get('ctx'), c.req.param('id')))
    return c.body(null, 204)
  })
  // What the repos sent (step 3, task 6): the Checks tab. Rule ids, file paths and line numbers only; there is no code to show.
  app.get('/timbre/runs', withContext, async (c) => {
    await timbreOnly(c)
    c.header('Cache-Control', 'private, no-store')
    return c.json({ runs: await listRuns(getDb(), c.get('ctx')) })
  })
  app.get('/timbre/runs/:id', withContext, async (c) => {
    await timbreOnly(c)
    c.header('Cache-Control', 'private, no-store')
    return c.json(await timbreErrors(() => getRun(getDb(), c.get('ctx'), c.req.param('id'))))
  })
  // Called by a repo, with its token, not by a person: the token names the workspace. A revoked or unknown token, or a workspace without Harmonic, is 401.
  const repoHolder = async (c: Context) => {
    const holder = await holderOf(platformDb(), c.req.header('authorization'))
    if (!holder || !(await timbreEnabled(platformDb().inWorkspace(holder.workspaceId), holder.workspaceId))) throw new ApiError(401, 'invalid_token', 'That repo token is not valid. An owner makes one in Harmonic.')
    return { holder, db: platformDb().inWorkspace(holder.workspaceId) }
  }
  app.get('/timbre/ci/pack', async (c) => {
    const { holder, db } = await repoHolder(c)
    const pack = await timbreErrors(() => packForRepo(db, holder.workspaceId, holder.system))
    await touchToken(db, holder)
    c.header('Cache-Control', 'no-store')
    return c.json(pack)
  })
  app.post('/timbre/ci/results', async (c) => {
    const { holder, db } = await repoHolder(c)
    if ((await recentRuns(db, holder)) >= 30) {
      c.header('Retry-After', '60')
      throw new ApiError(429, 'rate_limited', 'Too many runs from this repo in a minute.')
    }
    const input = parseBody(ciResultsSchema, await readJson(c))
    const run = await recordRun(db, holder, input)
    await touchToken(db, holder)
    c.header('Cache-Control', 'no-store')
    return c.json(run, 201)
  })
  // Signed-in pages (drift monitoring, slice 5): the repo's own CI opened them with a test account and sends what the page reader read. Only facts: a strict schema refuses anything else.
  app.post('/timbre/ci/monitor', async (c) => {
    const { holder, db } = await repoHolder(c)
    const recent = (await db.query(`select count(*)::int as n from core.timbre_monitor_checks k join core.timbre_monitor_pages p on p.id = k.page_id where p.workspace_id = $1 and p.source_repo = $2 and k.checked_at > now() - interval '1 minute'`, [holder.workspaceId, holder.repo])).rows[0].n
    if (recent >= 100) {
      c.header('Retry-After', '60')
      throw new ApiError(429, 'rate_limited', 'Too many page reports from this repo in a minute.')
    }
    const input = parseBody(ciMonitorSchema, await readJson(c))
    const pages = await timbreErrors(() => recordReportedPages(platformDb().inWorkspace(holder.workspaceId), holder.workspaceId, holder.repo, input.pages))
    await touchToken(db, holder)
    c.header('Cache-Control', 'no-store')
    return c.json({ pages }, 201)
  })
  app.post('/timbre/rules/custom', withContext, async (c) => {
    await timbreOnly(c, 'owner')
    const input = parseBody(timbreRuleSchema, await readJson(c))
    return c.json(await timbreErrors(() => createRule(getDb(), c.get('ctx'), input)), 201)
  })
  const ruleId = (c: Context) => {
    const id = c.req.param('id') ?? ''
    if (!UUID.test(id)) throw new ApiError(404, 'not_found', 'Not found.')
    return id
  }
  app.put('/timbre/rules/custom/:id', withContext, async (c) => {
    await timbreOnly(c, 'owner')
    const input = parseBody(timbreRuleSchema, await readJson(c))
    return c.json(await timbreErrors(() => updateRule(getDb(), c.get('ctx'), ruleId(c), input)))
  })
  app.delete('/timbre/rules/custom/:id', withContext, async (c) => {
    await timbreOnly(c, 'owner')
    await timbreErrors(() => deleteRule(getDb(), c.get('ctx'), ruleId(c)))
    return c.body(null, 204)
  })
  // What a rule would flag over every prototype already checked. Saves nothing and opens no browser, so owners and editors may try it.
  app.post('/timbre/rules/dry-run', withContext, async (c) => {
    await timbreOnly(c, 'edit')
    const input = parseBody(timbreDryRunSchema, await readJson(c))
    return c.json(await timbreErrors(() => dryRun(getDb(), c.get('ctx'), input)))
  })
  // A rendered check: our own browser opens the prototype, the core rules run over what it reads, and the findings, a score and a picture are kept.
  app.post('/timbre/prototypes/:id/check', withContext, limited('timbre-check', 10), async (c) => {
    await timbreOnly(c, 'edit')
    if (!timbreCheck || env.DESIGN_CAPTURE === 'false') throw new ApiError(503, 'capture_unavailable', 'Checking a page is switched off on this deployment.')
    try {
      return c.json(await timbreErrors(() => runCheck(getDb(), c.get('ctx'), prototypeId(c), timbreCheck, { workAddress: async (versionId) => (await createLink(getDb(), c.get('ctx'), versionId, 'expiring', env.CURRENT_WORK_PREVIEW_URL ?? '')).url })), 201)
    } catch (err) {
      if (err instanceof CaptureError) throw new ApiError(422, 'check_failed', err.message)
      throw err
    }
  })
  app.get('/timbre/prototypes/:id/checks', withReadContext, async (c) => {
    await timbreOnly(c)
    c.header('Cache-Control', 'private, no-store')
    return c.json({ checks: await timbreErrors(() => listChecks(getDb(), c.get('ctx'), prototypeId(c))) })
  })
  app.get('/timbre/prototypes/:id/checks/:checkId/image', withReadContext, async (c) => {
    await timbreOnly(c)
    const checkId = c.req.param('checkId') ?? ''
    if (!UUID.test(checkId)) throw new ApiError(404, 'not_found', 'Not found.')
    const img = await timbreErrors(() => checkImage(getDb(), c.get('ctx'), prototypeId(c), checkId))
    return new Response(new Uint8Array(img.data), { headers: { 'content-type': img.type, 'cache-control': 'private, max-age=86400', 'x-content-type-options': 'nosniff' } })
  })
  app.delete('/timbre/prototypes/:id', withContext, async (c) => {
    await timbreOnly(c, 'edit')
    await timbreErrors(() => deletePrototype(getDb(), c.get('ctx'), prototypeId(c)))
    return c.body(null, 204)
  })

  // The two views of Signals: ?origin=auto (found by Pulse itself) or ?origin=manual (put in by a person). Left out, everything.
  const originParam = (c: Context) => {
    const v = c.req.query('origin')
    if (v === undefined || v === '') return undefined
    if (!isOrigin(v)) throw new ApiError(422, 'validation_failed', 'Origin must be auto or manual.', 'origin')
    return v
  }
  app.get('/pulse/signals', withReadContext, async (c) => {
    await pulseOnly(c)
    const status = c.req.query('status')
    if (status !== undefined && !['new', 'kept', 'dismissed'].includes(status)) throw new ApiError(422, 'validation_failed', 'Status must be new, kept or dismissed.', 'status')
    c.header('Cache-Control', 'private, no-store')
    return c.json(await listSignals(getDb(), c.get('ctx'), status as 'new' | 'kept' | 'dismissed' | undefined, originParam(c)))
  })
  app.post('/pulse/signals', withContext, async (c) => {
    await pulseOnly(c, 'edit')
    const input = parseBody(addSignalSchema, await readJson(c))
    return c.json(await addSignal(getDb(), c.get('ctx'), input), 201)
  })
  app.post('/pulse/signals/import', withContext, limited('pulse_import', 20), async (c) => {
    await pulseOnly(c, 'edit')
    const input = parseBody(importNotesSchema, await readJson(c))
    return c.json(await importNotes(getDb(), c.get('ctx'), input), 201)
  })
  app.patch('/pulse/signals/:id', withContext, async (c) => {
    await pulseOnly(c, 'edit')
    const id = signalId(c)
    const input = parseBody(updateSignalSchema, await readJson(c))
    try {
      return c.json(await updateSignal(getDb(), c.get('ctx'), id, input))
    } catch (err) {
      if (err instanceof SignalNotFound) throw new ApiError(404, 'not_found', 'Not found.')
      throw err
    }
  })

  // The topic list, plus whether Pulse updates itself on a schedule (PULSE_SCHEDULED_UPDATES), so a screen never says "every hour" while that is paused.
  const topicList = async (c: Context, origin?: 'auto' | 'manual') => ({ ...(await listTopics(getDb(), c.get('ctx'), new Date(), origin)), scheduledUpdates: env.PULSE_SCHEDULED_UPDATES === 'true' })
  app.get('/pulse/topics', withReadContext, async (c) => {
    await pulseOnly(c)
    c.header('Cache-Control', 'private, no-store')
    return c.json(await topicList(c, originParam(c)))
  })
  app.post('/pulse/topics/update', withContext, limited('pulse_update', 20), async (c) => {
    await pulseOnly(c, 'edit')
    const input = parseBody(updateTopicsSchema, await readJson(c))
    const ctx = c.get('ctx')
    await updateTopics(getDb(), { workspaceId: ctx.workspaceId, userId: ctx.userId }, input.mode, ai)
    c.header('Cache-Control', 'private, no-store')
    return c.json(await topicList(c))
  })
  const topicError = (err: unknown): never => {
    if (err instanceof TopicNotFound) throw new ApiError(404, 'not_found', 'Not found.')
    if (err instanceof BadSplit) throw new ApiError(422, 'validation_failed', 'That cannot be done to this topic.')
    throw err
  }
  app.get('/pulse/topics/:id', withReadContext, async (c) => {
    await pulseOnly(c)
    const detail = await topicDetail(getDb(), c.get('ctx'), signalId(c), originParam(c))
    if (!detail) throw new ApiError(404, 'not_found', 'Not found.')
    c.header('Cache-Control', 'private, no-store')
    return c.json(detail)
  })
  // Suggested research questions for the chosen topics, each with the signal it came from.
  app.post('/pulse/questions', withContext, async (c) => {
    await pulseOnly(c, 'edit')
    const input = parseBody(pulseQuestionsSchema, await readJson(c))
    try {
      c.header('Cache-Control', 'private, no-store')
      return c.json({ questions: await suggestFor(getDb(), c.get('ctx'), input.topicIds, input.method) })
    } catch (err) {
      if (err instanceof UnknownTopic) throw new ApiError(404, 'not_found', 'Not found.')
      throw err
    }
  })
  // Starts a Signal Flow project from the chosen topics, with its Test Plan filled in.
  app.post('/pulse/projects', withContext, async (c) => {
    await pulseOnly(c, 'edit')
    requireEditor(c)
    const ctx = c.get('ctx')
    const input = parseBody(pulseProjectSchema, await readJson(c))
    try {
      const projectId = await createProjectFromTopics(getDb(), ctx, { ...input, teamId: await newProjectTeam(getDb(), ctx) })
      await matchAfterChange(getDb(), ai, ctx.workspaceId, projectId) // beyond the topics it was started from, others it is also about
      c.header('Cache-Control', 'no-store')
      return c.json({ projectId }, 201)
    } catch (err) {
      if (err instanceof UnknownTopic) throw new ApiError(404, 'not_found', 'Not found.')
      throw err
    }
  })
  // Where a project came from: the topics it was started from, for the banner on its Test Plan. 404 when it was not started from Pulse, or Pulse is not for the caller.
  app.get('/pulse/origin/:id', withReadContext, async (c) => {
    await pulseOnly(c)
    const origin = await originOf(getDb(), c.get('ctx'), signalId(c))
    if (!origin) throw new ApiError(404, 'not_found', 'Not found.')
    c.header('Cache-Control', 'private, no-store')
    return c.json(origin)
  })
  app.patch('/pulse/topics/:id', withContext, async (c) => {
    await pulseOnly(c, 'edit')
    const id = signalId(c)
    const input = parseBody(renameTopicSchema, await readJson(c))
    try {
      await renameTopic(getDb(), c.get('ctx'), id, input.title)
    } catch (err) {
      topicError(err)
    }
    return c.json(await topicList(c))
  })
  app.post('/pulse/topics/:id/dismiss', withContext, limited('pulse_dismiss', 60), async (c) => {
    await pulseOnly(c, 'edit')
    const id = signalId(c)
    const why = parseBody(dismissTopicSchema, await readJson(c))
    try {
      await dismissTopic(getDb(), c.get('ctx'), id, why)
    } catch (err) {
      topicError(err)
    }
    return c.json(await topicList(c))
  })
  app.post('/pulse/topics/:id/merge', withContext, async (c) => {
    await pulseOnly(c, 'edit')
    const id = signalId(c)
    const input = parseBody(mergeTopicSchema, await readJson(c))
    try {
      await mergeTopic(getDb(), c.get('ctx'), id, input.intoId)
    } catch (err) {
      topicError(err)
    }
    return c.json(await topicList(c))
  })
  app.post('/pulse/topics/:id/split', withContext, async (c) => {
    await pulseOnly(c, 'edit')
    const id = signalId(c)
    const input = parseBody(splitTopicSchema, await readJson(c))
    try {
      await splitTopic(getDb(), c.get('ctx'), id, input.signalIds, input.title)
    } catch (err) {
      topicError(err)
    }
    return c.json(await topicList(c))
  })
  // What a signal from each channel counts for. Any owner of a workspace with Pulse on can read it; only an owner changes it (today the two are the same people).
  app.get('/pulse/weights', withReadContext, async (c) => {
    await pulseOnly(c)
    c.header('Cache-Control', 'private, no-store')
    return c.json({ weights: await getWeights(getDb(), c.get('ctx').workspaceId) })
  })
  app.put('/pulse/weights', withContext, async (c) => {
    await pulseOnly(c, 'owner')
    if (c.get('ctx').role !== 'owner') throw new ApiError(403, 'forbidden', 'Only an owner can change weights.')
    const input = parseBody(pulseWeightsSchema, await readJson(c))
    c.header('Cache-Control', 'private, no-store')
    return c.json({ weights: await setWeights(getDb(), c.get('ctx'), input.weights) })
  })

  // Who may VIEW Pulse beyond owners and editors: an owner grants it member by member (department leaders). A grant is view only.
  app.get('/pulse/viewers', withReadContext, async (c) => {
    await pulseOnly(c, 'owner')
    c.header('Cache-Control', 'private, no-store')
    return c.json({ members: await listViewers(getDb(), c.get('ctx')) })
  })
  app.put('/pulse/viewers/:userId', withContext, async (c) => {
    await pulseOnly(c, 'owner')
    const userId = c.req.param('userId') ?? ''
    if (!UUID.test(userId)) throw new ApiError(404, 'not_found', 'Not found.')
    const input = parseBody(pulseViewerSchema, await readJson(c))
    try {
      return c.json({ members: await setViewer(getDb(), c.get('ctx'), userId, input.canView) })
    } catch (err) {
      if (err instanceof NotGrantable) throw new ApiError(422, 'validation_failed', 'View access can be given to a viewer who is not external. Owners and editors always have it.')
      throw err
    }
  })
  // Designated feedback sources (Slack channels): only these are ever read. Owners only, like the rest of Pulse.
  const sourceError = (err: unknown): never => {
    if (err instanceof SourceNotFound) throw new ApiError(404, 'not_found', 'Not found.')
    if (err instanceof BadSource) throw new ApiError(422, 'validation_failed', err.message, 'name')
    throw err
  }
  app.get('/pulse/sources', withReadContext, async (c) => {
    await pulseOnly(c, 'owner')
    c.header('Cache-Control', 'private, no-store')
    return c.json({ sources: await listSources(getDb(), c.get('ctx')), slackConnected: await (async () => { const sl = await slackOf(c); return sl.reads ?? sl.live })() })
  })
  app.post('/pulse/sources', withContext, async (c) => {
    await pulseOnly(c, 'owner')
    if (c.get('ctx').role !== 'owner') throw new ApiError(403, 'forbidden', 'Only an owner can designate a source.')
    const input = parseBody(newSourceSchema, await readJson(c))
    return c.json(await addSource(getDb(), c.get('ctx'), await slackOf(c), input).catch(sourceError), 201)
  })
  app.post('/pulse/sources/opportunities', withContext, async (c) => {
    await pulseOnly(c, 'owner')
    if (c.get('ctx').role !== 'owner') throw new ApiError(403, 'forbidden', 'Only an owner can designate a source.')
    const input = parseBody(newOpportunitySourceSchema, await readJson(c))
    return c.json(await addOpportunitySource(getDb(), c.get('ctx'), input).catch(sourceError), 201)
  })
  app.post('/pulse/sources/tickets', withContext, async (c) => {
    await pulseOnly(c, 'owner')
    if (c.get('ctx').role !== 'owner') throw new ApiError(403, 'forbidden', 'Only an owner can designate a source.')
    const input = parseBody(newTicketSourceSchema, await readJson(c))
    return c.json(await addTicketSource(getDb(), c.get('ctx'), input).catch(sourceError), 201)
  })
  app.patch('/pulse/sources/:id', withContext, async (c) => {
    await pulseOnly(c, 'owner')
    if (c.get('ctx').role !== 'owner') throw new ApiError(403, 'forbidden', 'Only an owner can change a source.')
    const input = parseBody(updateSourceSchema, await readJson(c))
    return c.json(await updateSource(getDb(), c.get('ctx'), signalId(c), input).catch(sourceError))
  })
  app.delete('/pulse/sources/:id', withContext, async (c) => {
    await pulseOnly(c, 'owner')
    if (c.get('ctx').role !== 'owner') throw new ApiError(403, 'forbidden', 'Only an owner can remove a source.')
    await removeSource(getDb(), c.get('ctx'), signalId(c)).catch(sourceError)
    return c.body(null, 204)
  })
  app.post('/pulse/sources/:id/check', withContext, limited('pulse_check', 20), async (c) => {
    await pulseOnly(c, 'owner')
    if (c.get('ctx').role !== 'owner') throw new ApiError(403, 'forbidden', 'Only an owner can read a source.')
    const ctx = c.get('ctx')
    const result = await checkSource(getDb(), { workspaceId: ctx.workspaceId, userId: ctx.userId }, { slack: await slackOf(c), salesforce: (await integrations(ctx.workspaceId)).salesforce, hubspot: (await integrations(ctx.workspaceId)).hubspot }, signalId(c)).catch(sourceError)
    c.header('Cache-Control', 'private, no-store')
    return c.json(result)
  })

  // Salesforce (read only): the accounts and ARR copied for the topics. The connection itself is set by the operator (node db/set-integration.mjs), never typed into the app.
  app.get('/pulse/salesforce', withReadContext, async (c) => {
    await pulseOnly(c, 'owner')
    c.header('Cache-Control', 'private, no-store')
    return c.json(await salesforceStatus(getDb(), c.get('ctx'), !!(await integrations(c.get('ctx').workspaceId)).salesforce))
  })
  app.post('/pulse/salesforce/sync', withContext, limited('pulse_salesforce', 10), async (c) => {
    await pulseOnly(c, 'owner')
    const ctx = c.get('ctx')
    if (ctx.role !== 'owner') throw new ApiError(403, 'forbidden', 'Only an owner can copy accounts from Salesforce.')
    await syncAccounts(getDb(), { workspaceId: ctx.workspaceId }, (await integrations(ctx.workspaceId)).salesforce)
    c.header('Cache-Control', 'private, no-store')
    return c.json(await salesforceStatus(getDb(), ctx, !!(await integrations(ctx.workspaceId)).salesforce))
  })

  // HubSpot (read only): whether the connection is there and works. The connection itself is set by the operator (node db/set-integration.mjs --kind hubspot), never typed into the app.
  app.get('/pulse/hubspot', withReadContext, async (c) => {
    await pulseOnly(c, 'owner')
    c.header('Cache-Control', 'private, no-store')
    const ws = c.get('ctx').workspaceId
    return c.json({ connected: !!(await integrations(ws)).hubspot, error: null, portalId: await hubspotPortalId(getDb(), ws) })
  })
  // An owner connects HubSpot from here: the key is tried first, then stored encrypted. It is never sent back, and nothing in this handler logs the request.
  app.put('/pulse/hubspot', withContext, limited('pulse_hubspot_connect', 10), async (c) => {
    await pulseOnly(c, 'owner')
    const ctx = c.get('ctx')
    if (ctx.role !== 'owner') throw new ApiError(403, 'forbidden', 'Only an owner can connect HubSpot.')
    const input = parseBody(connectHubspotSchema, await readJson(c))
    try {
      const { portalId } = await connectHubspot(getDb(), env, ctx, input, options.hubspotFetch)
      integrations.forget(ctx.workspaceId)
      c.header('Cache-Control', 'private, no-store')
      return c.json({ connected: true, error: null, portalId })
    } catch (err) {
      if (err instanceof BadHubspotKey || err instanceof HubspotError) throw new ApiError(422, 'validation_failed', err.message, 'token')
      if (err instanceof NoEncryptionKey) throw new ApiError(503, 'unavailable', err.message)
      throw err
    }
  })
  app.delete('/pulse/hubspot', withContext, limited('pulse_hubspot_connect', 10), async (c) => {
    await pulseOnly(c, 'owner')
    const ctx = c.get('ctx')
    if (ctx.role !== 'owner') throw new ApiError(403, 'forbidden', 'Only an owner can disconnect HubSpot.')
    await disconnectHubspot(getDb(), ctx)
    integrations.forget(ctx.workspaceId)
    c.header('Cache-Control', 'private, no-store')
    return c.json({ connected: false, error: null, portalId: null })
  })
  app.post('/pulse/hubspot/check', withContext, limited('pulse_hubspot', 10), async (c) => {
    await pulseOnly(c, 'owner')
    const ctx = c.get('ctx')
    if (ctx.role !== 'owner') throw new ApiError(403, 'forbidden', 'Only an owner can test the HubSpot connection.')
    const hs = (await integrations(ctx.workspaceId)).hubspot
    c.header('Cache-Control', 'private, no-store')
    const portalId = await hubspotPortalId(getDb(), ctx.workspaceId)
    if (!hs) return c.json({ connected: false, error: null, portalId: null })
    try {
      await hs.check()
      return c.json({ connected: true, error: null, portalId })
    } catch (err) {
      return c.json({ connected: true, error: err instanceof HubspotError ? err.message : 'HubSpot could not be reached.', portalId })
    }
  })

  // Connections: what this workspace is connected to, and (owners) connecting Slack, Jira and Salesforce from inside the app. A secret is tried against the service first, then stored encrypted; it is never returned or
  // logged, and nothing in these handlers logs the request. HubSpot connects through /pulse/hubspot. Removing a connection falls back to the deployment's own settings, where there are any.
  const connectionError = (err: unknown): never => {
    if (err instanceof BadHubspotKey) throw new ApiError(422, 'validation_failed', err.message)
    if (err instanceof NoEncryptionKey) throw new ApiError(503, 'unavailable', err.message)
    throw err
  }
  app.get('/connections', withContext, async (c) => {
    requireOwner(c)
    c.header('Cache-Control', 'private, no-store')
    const ws = c.get('ctx').workspaceId
    return c.json(await connectionStatus(getDb(), ws, await integrations(ws)))
  })
  app.put('/connections/slack', withContext, limited('connect_slack', 10), async (c) => {
    requireOwner(c)
    const ctx = c.get('ctx')
    const input = parseBody(connectSlackSchema, await readJson(c))
    try {
      const { team } = await connectSlack(getDb(), env, ctx, input, options.slackFetch)
      integrations.forget(ctx.workspaceId)
      c.header('Cache-Control', 'private, no-store')
      return c.json({ ...(await connectionStatus(getDb(), ctx.workspaceId, await integrations(ctx.workspaceId))), team })
    } catch (err) {
      return connectionError(err)
    }
  })
  app.put('/connections/jira', withContext, limited('connect_jira', 10), async (c) => {
    requireOwner(c)
    const ctx = c.get('ctx')
    const input = parseBody(connectJiraSchema, await readJson(c))
    try {
      await connectJira(getDb(), env, ctx, input, options.jiraFetch)
      integrations.forget(ctx.workspaceId)
      c.header('Cache-Control', 'private, no-store')
      return c.json(await connectionStatus(getDb(), ctx.workspaceId, await integrations(ctx.workspaceId)))
    } catch (err) {
      return connectionError(err)
    }
  })
  app.put('/connections/confluence', withContext, limited('connect_confluence', 10), async (c) => {
    requireOwner(c)
    const ctx = c.get('ctx')
    const input = parseBody(connectConfluenceSchema, await readJson(c))
    try {
      await connectConfluence(getDb(), ctx, (await integrations(ctx.workspaceId)).jira?.config ?? null, input, options.jiraFetch)
      integrations.forget(ctx.workspaceId)
      c.header('Cache-Control', 'private, no-store')
      return c.json(await connectionStatus(getDb(), ctx.workspaceId, await integrations(ctx.workspaceId)))
    } catch (err) {
      return connectionError(err)
    }
  })
  app.put('/connections/salesforce', withContext, limited('connect_salesforce', 10), async (c) => {
    requireOwner(c)
    const ctx = c.get('ctx')
    const input = parseBody(connectSalesforceSchema, await readJson(c))
    try {
      await connectSalesforce(getDb(), env, ctx, input, options.salesforceFetch)
      integrations.forget(ctx.workspaceId)
      c.header('Cache-Control', 'private, no-store')
      return c.json(await connectionStatus(getDb(), ctx.workspaceId, await integrations(ctx.workspaceId)))
    } catch (err) {
      return connectionError(err)
    }
  })
  app.put('/connections/snowflake', withContext, limited('connect_snowflake', 10), async (c) => {
    requireOwner(c)
    const ctx = c.get('ctx')
    const input = parseBody(connectSnowflakeSchema, await readJson(c))
    try {
      await connectSnowflake(getDb(), env, ctx, input, options.snowflakeFetch)
      integrations.forget(ctx.workspaceId)
      c.header('Cache-Control', 'private, no-store')
      return c.json(await connectionStatus(getDb(), ctx.workspaceId, await integrations(ctx.workspaceId)))
    } catch (err) {
      return connectionError(err)
    }
  })
  // Whether the connected view still reads: its names and latest date, or why not.
  app.post('/connections/snowflake/check', withContext, limited('snowflake_read', 30), async (c) => {
    requireOwner(c)
    const client = (await integrations(c.get('ctx').workspaceId)).snowflake
    if (!client) throw new ApiError(409, 'not_connected', 'Snowflake is not connected.')
    c.header('Cache-Control', 'private, no-store')
    try {
      return c.json({ ok: true, ...(await client.check()), error: null })
    } catch (err) {
      if (!(err instanceof SnowflakeError)) throw err
      return c.json({ ok: false, names: 0, latest: null, error: err.message })
    }
  })
  for (const kind of ['slack', 'jira', 'salesforce', 'confluence', 'snowflake'] as const) {
    app.delete(`/connections/${kind}`, withContext, limited(`connect_${kind}`, 10), async (c) => {
      requireOwner(c)
      const ctx = c.get('ctx')
      await disconnectConnection(getDb(), ctx, kind)
      integrations.forget(ctx.workspaceId)
      c.header('Cache-Control', 'private, no-store')
      return c.json(await connectionStatus(getDb(), ctx.workspaceId, await integrations(ctx.workspaceId)))
    })
  }

  // The Stories board ---------------------------------------------------------------------------------------

  const storyError = (err: unknown): never => {
    if (err instanceof StoryNotFound) throw new ApiError(404, 'not_found', 'No such story.')
    throw err
  }

  app.get('/projects/:id/board', withReadContext, async (c) => {
    const id = projectId(c)
    const ctx = c.get('ctx')
    if (!(await getProjectDetail(getDb(), ctx.workspaceId, id))) throw new ApiError(404, 'not_found', 'No such project.')
    let board
    try {
      board = await getBoard(getDb(), ctx.workspaceId, id)
    } catch (err) {
      if (err instanceof NoBoard) throw new ApiError(404, 'no_board', 'There is no board yet. Publish a requirements document to create one.')
      throw err
    }
    cacheHeaders(c)
    c.header('Vary', 'Authorization')
    return c.json(board)
  })


  // The Jira hand-off (simulated): the tickets made from a project's stories, and making one.
  app.get('/projects/:id/tickets', withReadContext, async (c) => {
    const id = projectId(c)
    const ctx = c.get('ctx')
    if (!(await getProjectDetail(getDb(), ctx.workspaceId, id))) throw new ApiError(404, 'not_found', 'No such project.')
    c.header('Cache-Control', 'private, no-store')
    return c.json({ data: await listTickets(getDb(), ctx.workspaceId, id) })
  })

  // Experience categories ---------------------------------------------------------------------------------------------
  // The shared list of what research is about. Anyone reads it; an editor adds a category (after a duplicate check) and edits one; only an
  // owner merges and retires, which change a lot of existing work at once. An area is a label on a question, task or test item, never a requirement.

  const requireAreaOwner = (c: Context) => {
    if (c.get('ctx').role !== 'owner') throw new ApiError(403, 'forbidden', 'Only an owner can merge or retire an experience category.')
  }
  const areaId = (c: Context) => {
    const id = c.req.param('id') ?? ''
    if (!UUID.test(id)) throw new ApiError(404, 'not_found', 'No such experience category.')
    return id
  }
  const areaErrors = (err: unknown): never => {
    if (err instanceof AreaMissing) throw new ApiError(404, 'not_found', 'No such experience category.')
    if (err instanceof AreaDuplicate) throw new ApiError(409, 'duplicate_area', `"${err.existing.name}" already exists: use it.`, 'name', { existing: err.existing })
    if (err instanceof AreaSimilar) throw new ApiError(409, 'similar_area', `This looks like ${err.similar.map((s) => `"${s.name}"`).join(' or ')}. Use that, or add it anyway.`, 'name', { similar: err.similar })
    if (err instanceof AreaConflict) throw new ApiError(409, 'version_conflict', 'Someone else changed this category since you opened it.', undefined, { current: { version: err.current } })
    throw err
  }

  app.get('/areas', withReadContext, async (c) => {
    cacheHeaders(c)
    c.header('Vary', 'Authorization')
    return c.json({ data: await listAreas(getDb(), c.get('ctx').workspaceId) })
  })
  // Suggested new areas: groups of themes with no area, by the word they share. Reading is open; accepting or dismissing is for editors.
  app.get('/areas/proposals', withReadContext, async (c) => {
    c.header('Cache-Control', 'no-store')
    return c.json({ data: await proposeAreas(getDb(), c.get('ctx').workspaceId) })
  })
  app.post('/areas/proposals/accept', withContext, async (c) => {
    requireEditor(c)
    const input = parseBody(acceptProposalSchema, await readJson(c))
    c.header('Cache-Control', 'no-store')
    const done = await acceptProposal(getDb(), c.get('ctx'), input.key, input.name ?? undefined).catch((err) => {
      if (err instanceof ProposalMissing) throw new ApiError(404, 'not_found', 'That suggestion is no longer there. Reload the page.')
      return areaErrors(err)
    })
    return c.json(done, 201)
  })
  app.post('/areas/proposals/dismiss', withContext, async (c) => {
    requireEditor(c)
    const input = parseBody(dismissProposalSchema, await readJson(c))
    await dismissProposal(getDb(), c.get('ctx'), input.key)
    return c.body(null, 204)
  })
  app.post('/areas', withContext, async (c) => {
    requireEditor(c)
    const input = parseBody(createAreaSchema, await readJson(c))
    c.header('Cache-Control', 'no-store')
    return c.json(await createArea(getDb(), c.get('ctx'), input).catch(areaErrors), 201)
  })
  app.patch('/areas/:id', withContext, async (c) => {
    requireEditor(c)
    const id = areaId(c)
    const expected = expectedVersion(c)
    const input = parseBody(updateAreaSchema, await readJson(c))
    c.header('Cache-Control', 'no-store')
    return c.json(await updateArea(getDb(), c.get('ctx'), id, expected, input).catch(areaErrors))
  })
  app.post('/areas/:id/merge', withContext, async (c) => {
    requireAreaOwner(c)
    const id = areaId(c)
    const input = parseBody(mergeAreaSchema, await readJson(c))
    c.header('Cache-Control', 'no-store')
    return c.json(await mergeAreas(getDb(), c.get('ctx'), id, input.intoId).catch(areaErrors))
  })
  app.post('/areas/:id/retire', withContext, async (c) => {
    requireAreaOwner(c)
    const id = areaId(c)
    c.header('Cache-Control', 'no-store')
    return c.json(await retireArea(getDb(), c.get('ctx'), id).catch(areaErrors))
  })

  // Workflows (the service blueprint): anyone reads; editors and owners change them. A workflow is saved whole, against its version.
  const workflowId = (c: Context) => {
    const id = c.req.param('id') ?? ''
    if (!UUID.test(id)) throw new ApiError(404, 'not_found', 'No such workflow.')
    return id
  }
  const workflowErrors = (err: unknown): never => {
    if (err instanceof WorkflowMissing) throw new ApiError(404, 'not_found', 'No such workflow.')
    if (err instanceof ProjectNotFound) throw new ApiError(404, 'not_found', 'No such project.')
    if (err instanceof WorkflowDuplicate) throw new ApiError(409, 'duplicate_workflow', `A workflow named "${err.name}" already exists.`, 'name')
    if (err instanceof WorkflowConflict) throw new ApiError(409, 'version_conflict', 'Someone else changed this workflow since you opened it.', undefined, { current: { version: err.current } })
    if (err instanceof StageMissing) throw new ApiError(422, 'validation_failed', 'That stage does not belong here.', 'workflowStageId')
    throw err
  }
  app.get('/workflows', withReadContext, async (c) => {
    cacheHeaders(c)
    c.header('Vary', 'Authorization')
    const ws = c.get('ctx').workspaceId
    return c.json({ data: await listWorkflows(getDb(), ws, undefined, visibleTeamIds(c.get('ctx'))), sampleMissing: await sampleMissing(getDb(), ws) })
  })
  app.post('/workflows/sample', withContext, async (c) => {
    requireEditor(c)
    c.header('Cache-Control', 'no-store')
    const data = await addSampleWorkflows(getDb(), c.get('ctx'))
    return c.json({ data, sampleMissing: await sampleMissing(getDb(), c.get('ctx').workspaceId) }, 201)
  })
  app.post('/workflows', withContext, async (c) => {
    requireEditor(c)
    const input = parseBody(workflowSchema, await readJson(c))
    c.header('Cache-Control', 'no-store')
    return c.json(await createWorkflow(getDb(), c.get('ctx'), input).catch(workflowErrors), 201)
  })
  app.put('/workflows/:id', withContext, async (c) => {
    requireEditor(c)
    const id = workflowId(c)
    const expected = expectedVersion(c)
    const input = parseBody(workflowSchema, await readJson(c))
    c.header('Cache-Control', 'no-store')
    return c.json(await saveWorkflow(getDb(), c.get('ctx'), id, expected, input).catch(workflowErrors))
  })
  app.delete('/workflows/:id', withContext, async (c) => {
    requireEditor(c)
    const id = workflowId(c)
    const permanent = c.req.query('permanent') === 'true'
    if (permanent) {
      requireOwner(c)
      await assertNotHeld(getDb(), c.get('ctx').workspaceId, null)
    }
    await deleteWorkflow(getDb(), c.get('ctx'), id, { permanent }).catch(workflowErrors)
    c.header('Cache-Control', 'no-store')
    return c.body(null, 204)
  })
  // A project's workflow and how its journey stages map onto the workflow's stages.
  app.get('/projects/:id/blueprint', withReadContext, async (c) => {
    const id = projectId(c)
    c.header('Cache-Control', 'private, no-store')
    return c.json(await projectBlueprint(getDb(), c.get('ctx').workspaceId, id).catch(workflowErrors))
  })
  app.put('/projects/:id/workflow', withContext, async (c) => {
    requireEditor(c)
    const id = projectId(c)
    const input = parseBody(projectWorkflowSchema, await readJson(c))
    c.header('Cache-Control', 'no-store')
    return c.json(await setProjectWorkflow(getDb(), c.get('ctx'), id, input.workflowId).catch(workflowErrors))
  })
  app.put('/projects/:id/stage-map', withContext, async (c) => {
    requireEditor(c)
    const id = projectId(c)
    const input = parseBody(mapStageSchema, await readJson(c))
    c.header('Cache-Control', 'no-store')
    return c.json(await mapProjectStage(getDb(), c.get('ctx'), id, input.position, input.workflowStageId).catch(workflowErrors))
  })

  // The Design step ------------------------------------------------------------------------------------------

  app.get('/projects/:id/design', withReadContext, async (c) => {
    const id = projectId(c)
    const ctx = c.get('ctx')
    if (!(await getProjectDetail(getDb(), ctx.workspaceId, id))) throw new ApiError(404, 'not_found', 'No such project.')
    let design
    try {
      design = await getDesign(getDb(), ctx.workspaceId, id)
    } catch (err) {
      if (err instanceof NoBoard) throw new ApiError(404, 'no_board', 'Publish a requirements document first: the design table is made from it.')
      throw err
    }
    cacheHeaders(c)
    c.header('Vary', 'Authorization')
    return c.json({ ...design, captureEnabled: captureOn() })
  })

  app.put('/stories/:id/design', withContext, async (c) => {
    requireEditor(c)
    const id = storyId(c)
    const expected = expectedVersion(c)
    const input = parseBody(designSchema, await readJson(c))
    const image = input.image === undefined ? undefined : input.image === null ? null : { type: input.image.type, data: Buffer.from(input.image.data, 'base64') }
    if (image && image.data.length > 600_000) throw new ApiError(422, 'validation_failed', 'The picture is too large.', 'image')
    try {
      await saveDesignItem(getDb(), c.get('ctx'), id, expected, { prototypeUrl: input.prototypeUrl, notes: input.notes, image })
    } catch (err) {
      if (err instanceof DesignConflict) throw new ApiError(409, 'version_conflict', 'Someone else changed this row since you opened it.', undefined, { current: { version: err.current } })
      return storyError(err)
    }
    c.header('Cache-Control', 'no-store')
    return c.json((await getDesignItem(getDb(), c.get('ctx').workspaceId, id))!)
  })

  // Slice 6 of Harmonic Current work: a requirement's design chosen from final versions (null clears it). Needs Current work to be on.
  app.put('/stories/:id/design/work', withContext, async (c) => {
    requireEditor(c)
    await workOnly(c)
    const id = storyId(c)
    const input = parseBody(designWorkSchema, await readJson(c))
    try {
      await linkRequirement(getDb(), c.get('ctx'), id, input.versionId)
    } catch (err) {
      if (err instanceof NotFinal) throw new ApiError(422, 'not_final', 'Only a version flagged final can be a requirement’s design. Flag it final in Current work first.', 'versionId')
      if (err instanceof CurrentWorkNotFound) throw new ApiError(404, 'not_found', 'Not found.')
      throw err
    }
    c.header('Cache-Control', 'no-store')
    return c.json((await getDesignItem(getDb(), c.get('ctx').workspaceId, id))!)
  })

  // Takes a thumbnail from the saved prototype link, on our side. The model-free work runs before any database transaction: the page
  // is loaded first, then the picture is kept only if the row still has that link.
  app.post('/stories/:id/design/capture', withContext, limited('capture', 10), async (c) => {
    requireEditor(c)
    const id = storyId(c)
    const ctx = c.get('ctx')
    const { replace } = parseBody(captureSchema, await readJson(c).catch(() => ({})))
    const item = await getDesignItem(getDb(), ctx.workspaceId, id)
    if (!item) throw new ApiError(404, 'not_found', 'No such requirement.')
    if (!item.prototypeUrl) throw new ApiError(422, 'no_link', 'Link the prototype first: the thumbnail is taken from the link.', 'prototypeUrl')
    if (!capture || !captureOn()) throw new ApiError(503, 'capture_unavailable', 'Thumbnails from links are switched off on this deployment. Upload a screenshot instead.')
    if (item.hasImage && !replace && item.imageSource === 'upload') {
      c.header('Cache-Control', 'no-store')
      return c.json(item)
    }
    let shot
    try {
      shot = await capture(item.prototypeUrl)
    } catch (err) {
      if (err instanceof CaptureError) throw new ApiError(422, 'capture_failed', err.message)
      console.error(err)
      throw new ApiError(422, 'capture_failed', 'The page could not be captured. Upload a screenshot instead.')
    }
    try {
      await saveCapturedImage(getDb(), ctx, id, item.prototypeUrl, shot, !!replace)
    } catch (err) {
      if (err instanceof DesignChanged) throw new ApiError(409, 'link_changed', 'The link changed while the page was loading, so the picture was not kept.')
      throw err
    }
    c.header('Cache-Control', 'no-store')
    return c.json((await getDesignItem(getDb(), ctx.workspaceId, id))!)
  })

  // The thumbnail itself. The page asks for it with the row's version in the address, so a new picture is a new address.
  app.get('/stories/:id/design/image', withReadContext, async (c) => {
    const img = await getDesignImage(getDb(), c.get('ctx').workspaceId, storyId(c))
    if (!img) throw new ApiError(404, 'not_found', 'There is no picture.')
    return new Response(new Uint8Array(img.data), { headers: { 'content-type': img.type, 'cache-control': 'private, max-age=86400', 'x-content-type-options': 'nosniff' } })
  })

  // Measure -----------------------------------------------------------------------------------------------------

  // Measure's results: what the launches' measures showed after launch, by theme, across the projects the caller can see. Only measures that have a reading.
  app.get('/measure/results', withReadContext, async (c) => {
    const ctx = c.get('ctx')
    const body = await getMeasureResults(getDb(), ctx.workspaceId, visibleTeamIds(ctx))
    cacheHeaders(c)
    c.header('Vary', 'Authorization')
    return c.json(body)
  })

  // Platform Insights ------------------------------------------------------------------------------------

  app.get('/insights/themes', withReadContext, async (c) => {
    const body = await getThemesOverview(getDb(), c.get('ctx').workspaceId, visibleTeamIds(c.get('ctx')))
    cacheHeaders(c)
    return c.json(body)
  })
  app.get('/insights/themes/:id', withReadContext, async (c) => {
    const id = c.req.param('id') ?? ''
    const theme = UUID.test(id) ? await getPlatformTheme(getDb(), c.get('ctx').workspaceId, id, visibleTeamIds(c.get('ctx'))) : undefined
    if (!theme) throw new ApiError(404, 'not_found', 'No such platform theme.')
    cacheHeaders(c)
    return c.json(theme)
  })
  app.post('/insights/themes/:id/reviewed', withContext, async (c) => {
    requireEditor(c)
    requireLeader(c, 'the platform themes')
    const id = c.req.param('id') ?? ''
    if (!UUID.test(id) || !(await markThemeReviewed(getDb(), c.get('ctx').workspaceId, id))) throw new ApiError(404, 'not_found', 'No such platform theme.')
    c.header('Cache-Control', 'no-store')
    return c.body(null, 204)
  })
  const themeId = (c: Context) => {
    const id = c.req.param('id') ?? ''
    if (!UUID.test(id)) throw new ApiError(404, 'not_found', 'No such platform theme.')
    return id
  }
  const themeErrors = (err: unknown): never => {
    if (err instanceof PlatformThemeMissing) throw new ApiError(404, 'not_found', 'No such platform theme.')
    if (err instanceof DuplicateTitle) throw new ApiError(409, 'duplicate_title', `${err.message} Merge the two themes instead.`, 'title')
    if (err instanceof SameTheme) throw new ApiError(422, 'validation_failed', 'Choose a different theme to merge into.', 'intoId')
    if (err instanceof NotFiledByHand) throw new ApiError(409, 'not_filed_by_hand', 'This theme’s category was not filed by hand, so there is nothing to take back here.')
    if (err instanceof AlreadyAssigned) throw new ApiError(409, 'already_assigned', 'This theme already has an experience category.')
    if (err instanceof AreaMissing) throw new ApiError(422, 'unknown_area', 'That experience category does not exist or has been retired. Choose another.', 'areaId')
    throw err
  }
  // Takes back a person's filing of a theme under an area.
  app.delete('/insights/themes/:id/area', withContext, async (c) => {
    requireEditor(c)
    requireLeader(c, 'the platform themes')
    const id = themeId(c)
    c.header('Cache-Control', 'no-store')
    return c.json(await clearThemeArea(getDb(), c.get('ctx'), id).catch(themeErrors))
  })
  // Fills in the area of a theme that has none (the Group by Experience category table). A theme that has one is not changed here.
  app.put('/insights/themes/:id/area', withContext, async (c) => {
    requireEditor(c)
    requireLeader(c, 'the platform themes')
    const id = themeId(c)
    const input = parseBody(z.object({ areaId: z.uuid('Choose an experience category.') }), await readJson(c))
    c.header('Cache-Control', 'no-store')
    return c.json(await assignThemeArea(getDb(), c.get('ctx'), id, input.areaId).catch(themeErrors))
  })
  app.patch('/insights/themes/:id', withContext, async (c) => {
    requireEditor(c)
    requireLeader(c, 'the platform themes')
    const input = parseBody(z.object({ title: z.string().trim().min(3, 'Give the theme a title of at least 3 characters.').max(90, 'Keep the title to 90 characters.') }), await readJson(c))
    c.header('Cache-Control', 'no-store')
    return c.json(await renameTheme(getDb(), c.get('ctx'), themeId(c), input.title).catch(themeErrors))
  })
  app.post('/insights/themes/:id/merge', withContext, async (c) => {
    requireEditor(c)
    requireLeader(c, 'the platform themes')
    const id = themeId(c)
    const input = parseBody(z.object({ intoId: z.string().regex(UUID, 'Choose the theme to merge into.') }), await readJson(c))
    c.header('Cache-Control', 'no-store')
    const merged = await mergeThemes(getDb(), c.get('ctx'), id, input.intoId).catch(themeErrors)
    return c.json({ id: merged.id, title: merged.title })
  })
  // What was merged, newest first, and taking one back. Automatic merges are listed with the person's own so one list answers "what changed?".
  app.get('/insights/merges', withReadContext, async (c) => {
    cacheHeaders(c)
    c.header('Vary', 'Authorization')
    return c.json({ data: await listMerges(getDb(), c.get('ctx').workspaceId) })
  })
  app.post('/insights/merges/:id/undo', withContext, async (c) => {
    requireEditor(c)
    requireLeader(c, 'the platform themes')
    const id = c.req.param('id') ?? ''
    if (!UUID.test(id)) throw new ApiError(404, 'not_found', 'No such merge.')
    c.header('Cache-Control', 'no-store')
    try {
      return c.json(await undoMerge(getDb(), c.get('ctx'), id))
    } catch (err) {
      if (err instanceof MergeHistoryMissing) throw new ApiError(404, 'not_found', 'That merge cannot be undone: it was already undone, or the theme it was folded into is gone.')
      if (err instanceof DuplicateTitle) throw new ApiError(409, 'duplicate_title', `"${err.existing}" is now used by another theme, so this one cannot be brought back under that name.`)
      throw err
    }
  })
  app.post('/insights/merge-suggestions/run', withContext, limited('ai', 30), async (c) => {
    requireEditor(c)
    requireLeader(c, 'the platform themes')
    c.header('Cache-Control', 'no-store')
    return c.json(await findMergeSuggestions(getDb(), ai, c.get('ctx').workspaceId))
  })
  app.post('/insights/merge-suggestions/:id/accept', withContext, async (c) => {
    requireEditor(c)
    requireLeader(c, 'the platform themes')
    c.header('Cache-Control', 'no-store')
    return c.json(await acceptSuggestion(getDb(), c.get('ctx'), themeId(c)).catch(themeErrors))
  })
  app.post('/insights/merge-suggestions/:id/dismiss', withContext, async (c) => {
    requireEditor(c)
    requireLeader(c, 'the platform themes')
    if (!(await dismissSuggestion(getDb(), c.get('ctx').workspaceId, themeId(c)))) throw new ApiError(404, 'not_found', 'No such suggestion.')
    c.header('Cache-Control', 'no-store')
    return c.body(null, 204)
  })
  app.post('/insights/roadmap/rationale', withContext, limited('ai', 30), async (c) => {
    requireEditor(c)
    requireLeader(c, 'the platform themes')
    c.header('Cache-Control', 'no-store')
    return c.json(await writeRankRationales(getDb(), ai, c.get('ctx').workspaceId))
  })
  app.get('/projects/:id/storyboard', withReadContext, async (c) => {
    const board = await getStoryboard(getDb(), c.get('ctx').workspaceId, projectId(c))
    if (!board) throw new ApiError(404, 'not_found', 'No such project.')
    cacheHeaders(c)
    c.header('Vary', 'Authorization')
    return c.json(board)
  })
  app.post('/projects/:id/storyboard/generate', withContext, limited('ai', 30), async (c) => {
    requireEditor(c)
    c.header('Cache-Control', 'no-store')
    try {
      const board = await generateStoryboard(getDb(), ai, c.get('ctx'), projectId(c))
      await afterStoryboard({ db: getDb(), env, mailer, slack: await slackOf(c) }, c.get('ctx'), projectId(c))
      return c.json(board)
    } catch (err) {
      if (err instanceof NoStoryboardProject) throw new ApiError(404, 'not_found', 'No such project.')
      if (err instanceof NoThemesYet) throw new ApiError(409, 'no_themes', 'This project has no themes yet. Add transcripts and run the analysis first.')
      throw err
    }
  })
  app.get('/projects/:id/case-study-brief', withReadContext, async (c) => {
    const id = projectId(c)
    const brief = await getCaseBrief(getDb(), c.get('ctx').workspaceId, id)
    if (!brief) throw new ApiError(404, 'not_found', 'No such project.')
    cacheHeaders(c)
    c.header('Vary', 'Authorization')
    return c.json(brief)
  })
  // A case study as a storyboard-style PDF, the same layout for a project's brief and a case study written by hand. Recorded as an export (what left Signal Flow, and who took it).
  const sendCasePdf = async (c: Context, sheet: Sheet, entity: string, entityId: string) => {
    if (env.PDF_EXPORT === 'false') throw new ApiError(503, 'unavailable', 'PDF export is switched off on this deployment.')
    let file: Buffer
    try {
      file = await pdf(caseStudyHtml(sheet), `${sheet.title}: case study`)
    } catch (err) {
      if (err instanceof PdfError) throw new ApiError(502, 'pdf_failed', err.message)
      throw err
    }
    const ctx = c.get('ctx')
    await getDb()
      .query(`insert into core.audit_log (workspace_id, actor_id, entity, entity_id, verb, before, after) values ($1, $2, $3, $4, 'exported', null, $5)`, [ctx.workspaceId, ctx.anonymous ? null : ctx.userId, entity, entityId, JSON.stringify({ document: 'case study', title: sheet.title })])
      .catch((err) => console.error('export not recorded', err instanceof Error ? err.message : err))
    c.header('Cache-Control', 'private, no-store')
    c.header('Content-Disposition', `attachment; filename="${caseFileName(sheet.title)}"`)
    return c.body(new Uint8Array(file), 200, { 'Content-Type': 'application/pdf' })
  }
  app.get('/projects/:id/case-study.pdf', withReadContext, limited('export', 20), async (c) => {
    const brief = await getCaseBrief(getDb(), c.get('ctx').workspaceId, projectId(c))
    if (!brief) throw new ApiError(404, 'not_found', 'No such project.')
    return sendCasePdf(c, sheetFromBrief(brief), 'core.projects', brief.projectId)
  })
  app.get('/insights/case-studies/:id/pdf', withReadContext, limited('export', 20), async (c) => {
    const id = c.req.param('id') ?? ''
    const found = UUID.test(id) ? (await listCaseStudies(getDb(), c.get('ctx').workspaceId, visibleTeamIds(c.get('ctx')))).find((s) => s.id === id) : undefined
    if (!found) throw new ApiError(404, 'not_found', 'No such case study.')
    return sendCasePdf(c, sheetFromStudy(found), 'insights.case_studies', found.id)
  })
  app.get('/insights/case-briefs', withReadContext, async (c) => {
    const data = await listCaseBriefs(getDb(), c.get('ctx').workspaceId, visibleTeamIds(c.get('ctx')))
    cacheHeaders(c)
    return c.json({ data })
  })
  app.get('/insights/customers', withReadContext, async (c) => {
    const body = await getCustomers(getDb(), c.get('ctx').workspaceId, visibleTeamIds(c.get('ctx')))
    cacheHeaders(c)
    return c.json(body)
  })
  app.get('/insights/journey', withReadContext, async (c) => {
    const workflow = c.req.query('workflow')
    if (workflow && !UUID.test(workflow)) throw new ApiError(404, 'not_found', 'No such workflow.')
    const visible = visibleTeamIds(c.get('ctx'))
    const body = workflow ? await getWorkflowJourney(getDb(), c.get('ctx').workspaceId, workflow, visible) : await getPlatformJourney(getDb(), c.get('ctx').workspaceId, visible)
    if (!body) throw new ApiError(404, 'not_found', 'No such workflow.')
    cacheHeaders(c)
    c.header('Vary', 'Authorization')
    return c.json(body)
  })
  app.get('/insights/case-studies', withReadContext, async (c) => {
    const data = await listCaseStudies(getDb(), c.get('ctx').workspaceId, visibleTeamIds(c.get('ctx')))
    cacheHeaders(c)
    return c.json({ data })
  })

  const storyId = (c: Context) => {
    const id = c.req.param('id') ?? ''
    if (!UUID.test(id)) throw new ApiError(404, 'not_found', 'No such story.')
    return id
  }
  const storyDetail = async (c: Context, id: string) => {
    const story = await getStory(getDb(), c.get('ctx').workspaceId, id)
    if (!story) throw new ApiError(404, 'not_found', 'No such story.')
    return story
  }

  app.get('/stories/:id', withReadContext, async (c) => {
    const story = await storyDetail(c, storyId(c))
    cacheHeaders(c)
    c.header('Vary', 'Authorization')
    c.header('ETag', `"${story.version}"`)
    return c.json(story)
  })

  // What the Create ticket dialog offers: the connected Jira project's issue types, priorities and people (nothing to offer while it is simulated).
  app.get('/integrations/jira', withContext, async (c) => {
    requireEditor(c)
    c.header('Cache-Control', 'no-store')
    const jira = (await integrations(c.get('ctx').workspaceId)).jira
    return c.json(jira ? await jira.status() : NOT_CONNECTED)
  })

  // Makes the Jira ticket for one requirement (a real issue when Jira is connected, else simulated). Once: a story that has a ticket cannot be sent again.
  app.post('/stories/:id/tickets', withContext, limited('jira', 30), async (c) => {
    requireEditor(c)
    const id = storyId(c)
    const input = parseBody(createTicketSchema, await readJson(c))
    c.header('Cache-Control', 'no-store')
    try {
      const ticket = await createTicket(getDb(), c.get('ctx'), id, input, (await integrations(c.get('ctx').workspaceId)).jira)
      await afterFirstTicket({ db: getDb(), env, mailer, slack: await slackOf(c) }, c.get('ctx'), id, ticket.simulated)
      return c.json(ticket, 201)
    } catch (err) {
      if (err instanceof NoStory) throw new ApiError(404, 'not_found', 'No such story.')
      if (err instanceof NotTicketable) throw new ApiError(422, 'not_a_requirement', 'An open question is a decision to make, not a ticket. Decide it first.')
      if (err instanceof AlreadySent) throw new ApiError(409, 'already_sent', `This story was already sent as ${err.jiraKey}.`)
      if (err instanceof RecordFailed) throw new ApiError(502, 'ticket_not_recorded', err.message)
      throw err
    }
  })

  // Send requirements to Confluence: the destination and the page it became last time (no call to Confluence), and sending (a page made the first time, updated after).
  app.get('/specs/:id/confluence', withReadContext, async (c) => {
    const ctx = c.get('ctx')
    const id = specId(c)
    const spec = await getSpec(getDb(), ctx.workspaceId, id)
    if (!spec) throw new ApiError(404, 'not_found', 'No such document.')
    const cf = (await integrations(ctx.workspaceId)).confluence
    c.header('Cache-Control', 'private, no-store')
    return c.json({ connected: !!cf && !ctx.anonymous, siteUrl: cf?.config.baseUrl ?? null, spaceKey: cf?.config.spaceKey ?? null, parentPageId: cf?.config.parentPageId ?? null, page: ctx.anonymous ? null : await lastSent(getDb(), ctx.workspaceId, id) })
  })

  app.post('/specs/:id/confluence', withContext, limited('confluence', 20), async (c) => {
    requireEditor(c)
    const ctx = c.get('ctx')
    const id = specId(c)
    const cf = (await integrations(ctx.workspaceId)).confluence
    if (!cf) throw new ApiError(409, 'not_connected', 'Confluence is not connected for this workspace.')
    const base = await baseUrlFor(getDb(), env, ctx.workspaceId)
    c.header('Cache-Control', 'no-store')
    return c.json(await sendRequirements(getDb(), ctx, id, cf, { appName: 'Signal Flow', sourceUrl: (projectId) => (base ? `${base}/projects/${projectId}/requirements` : null) }))
  })

  app.put('/projects/:id/tasks', withContext, (c) => save(c, saveTasksSchema, (id, v, input) => saveTasks(getDb(), c.get('ctx'), id, v, input)))

  // Notifications. A person's own settings for the daily reminder email (owners and editors receive it; viewers have nothing to be reminded of).
  const canBeReminded = (c: Context) => ['owner', 'editor'].includes(c.get('ctx').role)
  // The bell: the newest messages for the signed-in person (launch events, Pulse alerts and digests) and how many are unread. The read-only demo visitor gets a few samples.
  app.get('/notifications', withContext, async (c) => {
    const ctx = c.get('ctx')
    c.header('Cache-Control', 'private, no-store')
    return c.json(ctx.anonymous || ctx.via === 'open' ? demoInbox() : await listInbox(getDb(), ctx.userId))
  })

  // My notifications: the caller's week in sections, each item as it stands now (?week= the Monday of an older digest). The demo visitor gets Anchor CX's week.
  app.get('/notifications/weekly', withContext, async (c) => {
    const ctx = c.get('ctx')
    c.header('Cache-Control', 'private, no-store')
    return c.json(ctx.anonymous || ctx.via === 'open' ? demoMyNotifications() : await myNotifications(getDb(), ctx, { week: c.req.query('week') ?? null }))
  })

  app.post('/notifications/read', withContext, async (c) => {
    const ctx = c.get('ctx')
    const input = parseBody(notificationsReadSchema, await readJson(c))
    if (!ctx.anonymous && ctx.via !== 'open') await markRead(getDb(), ctx.userId, input)
    c.header('Cache-Control', 'no-store')
    return c.body(null, 204)
  })

  app.get('/notifications/preferences', withContext, async (c) => {
    const ctx = c.get('ctx')
    const row = (
      await getDb().query(
        `select u.time_zone, coalesce(np.enabled, true) as enabled, coalesce(na.enabled, true) as alerts, coalesce(nw.enabled, true) as weekly, coalesce(nv.enabled, true) as verdict from core.users u
           left join core.notification_preferences np on np.user_id = u.id and np.kind = $2 and np.channel = 'email'
           left join core.notification_preferences na on na.user_id = u.id and na.kind = $3 and na.channel = 'email'
           left join core.notification_preferences nw on nw.user_id = u.id and nw.kind = $4 and nw.channel = 'email'
           left join core.notification_preferences nv on nv.user_id = u.id and nv.kind = $5 and nv.channel = 'email' where u.id = $1`,
        [ctx.userId, DIGEST, PULSE_ALERT, PULSE_DIGEST, LAUNCH_VERDICT],
      )
    ).rows[0]
    c.header('Cache-Control', 'private, no-store')
    return c.json({ email: ctx.email, receives: canBeReminded(c), digestEnabled: !!row?.enabled, receivesAlerts: await receivesAlerts(getDb(), { workspaceId: ctx.workspaceId, userId: ctx.userId, role: ctx.role, external: !!ctx.external }), alertsEnabled: !!row?.alerts, weeklyDigestEnabled: !!row?.weekly, launchResultsEnabled: !!row?.verdict, timeZone: row?.time_zone ?? null, mailConfigured: mailer.live })
  })

  app.put('/notifications/preferences', withContext, async (c) => {
    const ctx = c.get('ctx')
    const input = parseBody(notificationPrefsSchema, await readJson(c))
    if (input.timeZone !== undefined && !validTimeZone(input.timeZone)) throw new ApiError(422, 'validation_failed', 'That is not a time zone.', 'timeZone')
    if (input.timeZone !== undefined) await getDb().query(`update core.users set time_zone = $2 where id = $1`, [ctx.userId, input.timeZone])
    if (input.digestEnabled !== undefined) {
      await platformDb().query(
        `insert into core.notification_preferences (user_id, kind, enabled) values ($1, $2, $3)
         on conflict (user_id, kind, channel) do update set enabled = excluded.enabled, updated_at = now()`,
        [ctx.userId, DIGEST, input.digestEnabled],
      )
    }
    if (input.alertsEnabled !== undefined) {
      await platformDb().query(
        `insert into core.notification_preferences (user_id, kind, enabled) values ($1, $2, $3)
         on conflict (user_id, kind, channel) do update set enabled = excluded.enabled, updated_at = now()`,
        [ctx.userId, PULSE_ALERT, input.alertsEnabled],
      )
    }
    if (input.weeklyDigestEnabled !== undefined) {
      await platformDb().query(
        `insert into core.notification_preferences (user_id, kind, enabled) values ($1, $2, $3)
         on conflict (user_id, kind, channel) do update set enabled = excluded.enabled, updated_at = now()`,
        [ctx.userId, PULSE_DIGEST, input.weeklyDigestEnabled],
      )
    }
    if (input.launchResultsEnabled !== undefined) {
      await platformDb().query(
        `insert into core.notification_preferences (user_id, kind, enabled) values ($1, $2, $3)
         on conflict (user_id, kind, channel) do update set enabled = excluded.enabled, updated_at = now()`,
        [ctx.userId, LAUNCH_VERDICT, input.launchResultsEnabled],
      )
    }
    c.header('Cache-Control', 'no-store')
    return c.body(null, 204)
  })

  // The accounts the workspace knows by name, to suggest when a participant is entered. Names only; anyone who can open the app (not an external person) may read them.
  app.get('/accounts', withReadContext, async (c) => {
    c.header('Cache-Control', 'private, no-store')
    return c.json({ data: await knownAccounts(getDb(), c.get('ctx').workspaceId) })
  })
  // The numbers the closed loop's verdicts use for this workspace. Anyone who edits may read them; only an owner changes them (audited).
  app.get('/launch-watch-rules', withContext, async (c) => {
    if (!canBeReminded(c)) throw new ApiError(403, 'forbidden', 'Only an owner or editor can see these settings.')
    c.header('Cache-Control', 'private, no-store')
    return c.json(await getWatchRules(getDb(), c.get('ctx').workspaceId))
  })
  app.put('/launch-watch-rules', withContext, async (c) => {
    requireOwner(c)
    const input = parseBody(watchRulesSchema, await readJson(c))
    const { reset, ...numbers } = input
    c.header('Cache-Control', 'private, no-store')
    return c.json(await saveWatchRules(getDb(), c.get('ctx'), reset ? 'reset' : numbers))
  })

  // "Send me a reminder now": the reminder to this person immediately, for testing and demos.
  app.post('/notifications/digest/test', withContext, async (c) => {
    if (!canBeReminded(c)) throw new ApiError(403, 'forbidden', 'Only an owner or editor receives reminders.')
    c.header('Cache-Control', 'no-store')
    if (!mailer.live) return c.json({ outcome: 'not_configured' })
    const r = await runDigest({ db: getDb(), env, mailer }, { userId: c.get('ctx').userId })
    return c.json({ outcome: r.outcome ?? 'nothing_left', ...(r.error ? { error: r.error } : {}) })
  })

  // "Send me a test alert": one sample Pulse alert to the caller, for checking the email and for demos. Only those the alerts go to.
  app.post('/notifications/alerts/test', withContext, async (c) => {
    const ctx = c.get('ctx')
    if (!(await receivesAlerts(getDb(), { workspaceId: ctx.workspaceId, userId: ctx.userId, role: ctx.role, external: !!ctx.external }))) throw new ApiError(403, 'forbidden', 'Alerts go to owners and to people granted Pulse.')
    c.header('Cache-Control', 'no-store')
    return c.json(await sendTestAlert({ db: getDb(), env, mailer }, { workspaceId: ctx.workspaceId, userId: ctx.userId, email: ctx.email, name: ctx.displayName ?? ctx.email.split('@')[0] }))
  })

  // "Send me a sample digest": the weekly digest as it stands now, to the caller. Everyone signed in gets the weekly digest (notifications slice 2).
  app.post('/notifications/pulse-digest/test', withContext, async (c) => {
    const ctx = c.get('ctx')
    if (ctx.anonymous || ctx.via === 'open') throw new ApiError(403, 'forbidden', 'Sign in to be sent a sample of your weekly digest.')
    c.header('Cache-Control', 'no-store')
    return c.json(await sendSampleDigest({ db: getDb(), env, mailer }, ctx))
  })

  // The one-click link in every reminder. Public (it is opened from an email, signed in or not) and it can only switch the reminder off.
  app.get('/notifications/unsubscribe', async (c) => {
    const u = c.req.query('u') ?? ''
    const kind = c.req.query('k') ?? DIGEST
    const ok = UUID.test(u) && UNSUBSCRIBE_KINDS.includes(kind) && unsubscribeValid(env, u, c.req.query('t') ?? '', kind)
    if (ok) {
      await platformDb().query(
        `insert into core.notification_preferences (user_id, kind, enabled) values ($1, $2, false)
         on conflict (user_id, kind, channel) do update set enabled = false, updated_at = now()`,
        [u, kind],
      )
    }
    c.header('Cache-Control', 'no-store')
    c.header('Content-Type', 'text/html; charset=utf-8')
    return c.html(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Reminders</title><body style="font-family:system-ui,sans-serif;max-width:32rem;margin:4rem auto;padding:0 1rem"><h1>${ok ? 'You are unsubscribed' : 'That link did not work'}</h1><p>${ok ? kind === DIGEST ? 'You will not get the daily reminder any more. You can turn it back on under Settings, Notifications.' : kind === PULSE_DIGEST ? 'You will not get the weekly digest any more.' : kind === LAUNCH_VERDICT ? 'You will not get emails when what customers say about a launch changes. They still show in the bell.' : 'You will not get Pulse alerts any more.' : 'Open Settings, Notifications in the app to change your reminders.'}</p></body>`, ok ? 200 : 400)
  })

  // Connecting Slack: a member asks for a one-time code here and enters it in Slack as /signalflow connect <code>. That link is how a click in Slack is known to be them.
  app.get('/me/slack', withContext, async (c) => {
    c.header('Cache-Control', 'private, no-store')
    return c.json({ ...(await slackStatus(getDb(), c.get('ctx').userId)), configured: !!env.SLACK_SIGNING_SECRET && (await slackOf(c)).live })
  })
  app.post('/me/slack/code', withContext, limited('slackcode', 10), async (c) => {
    c.header('Cache-Control', 'no-store')
    return c.json(await createConnectCode(getDb(), c.get('ctx').userId), 201)
  })
  app.delete('/me/slack', withContext, async (c) => {
    await disconnectSlack(getDb(), c.get('ctx').userId)
    c.header('Cache-Control', 'no-store')
    return c.json({ ...(await slackStatus(getDb(), c.get('ctx').userId)), configured: !!env.SLACK_SIGNING_SECRET && (await slackOf(c)).live })
  })

  // What Slack sends when someone acts there (a click, a form, a message action, the /signalflow command). Slack signs each request: nothing is read or done
  // until the signature checks out against SLACK_SIGNING_SECRET and the request is no older than five minutes, and a request seen before is not acted on again.
  const fromSlack = async (c: Context): Promise<{ raw: string } | Response> => {
    if (!env.SLACK_SIGNING_SECRET) throw new ApiError(503, 'slack_not_configured', 'SLACK_SIGNING_SECRET is not set.')
    const raw = await c.req.text()
    const signature = c.req.header('x-slack-signature')
    const verdict = verifySlackSignature({ secret: env.SLACK_SIGNING_SECRET, timestamp: c.req.header('x-slack-request-timestamp'), signature, body: raw })
    if (verdict !== 'ok') throw new ApiError(401, 'unauthorized', 'This request is not signed by Slack.')
    if (!(await rememberRequest(platformDb(), signature!))) {
      // Slack itself retries a request it thinks was slow: acknowledge it quietly. Anything else is a replay.
      if (c.req.header('x-slack-retry-num')) return c.body(null, 200)
      throw new ApiError(401, 'unauthorized', 'This request was already handled.')
    }
    return { raw }
  }
  app.post('/slack/interactions', async (c) => {
    const got = await fromSlack(c)
    if (got instanceof Response) return got
    let payload: Record<string, any>
    try {
      payload = JSON.parse(new URLSearchParams(got.raw).get('payload') ?? '')
    } catch {
      throw new ApiError(400, 'bad_request', 'Not a Slack interaction.')
    }
    const out = await handleInteraction({ db: platformDb(), env, mailer, slack }, payload)
    return out ? c.json(out) : c.body(null, 200)
  })
  app.post('/slack/commands', async (c) => {
    const got = await fromSlack(c)
    if (got instanceof Response) return got
    return c.json(await handleCommand({ db: platformDb(), env, mailer, slack }, new URLSearchParams(got.raw)))
  })

  const fromScheduler = (c: Context) => {
    const secret = env.CRON_SECRET
    if (!secret) throw new ApiError(503, 'cron_not_configured', 'CRON_SECRET is not set.')
    const got = Buffer.from(c.req.header('authorization') ?? '')
    const want = Buffer.from(`Bearer ${secret}`)
    if (got.length !== want.length || !timingSafeEqual(got, want)) throw new ApiError(401, 'unauthorized', 'Missing or invalid token.')
    c.header('Cache-Control', 'no-store')
  }
  // The weekly page checks (timbre-weekly.ts), a call of their own: a browser check takes seconds, so it does a few pages and says how many are left, and the caller asks again.
  app.get('/cron/monitor', async (c) => {
    fromScheduler(c)
    if (!timbreCheck || env.DESIGN_CAPTURE === 'false') return c.json({ paused: true, remaining: 0 })
    return c.json(await runWeeklyChecks(platformDb(), timbreCheck, { previewUrl: workStore ? env.CURRENT_WORK_PREVIEW_URL : undefined }))
  })

  // The hourly job (vercel.json "crons"). Vercel sends CRON_SECRET as a Bearer token. Without that variable the route is closed.
  app.get('/cron/digest', async (c) => {
    fromScheduler(c)
    const digest = await runDigest({ db: platformDb(), env, mailer })
    // The same hourly run also sends the launch messages that are due: reopened answers, requests that have waited, a step nobody covers.
    const launches = await sweepLaunches({ db: platformDb(), env, mailer, slack, slackFor: async (workspaceId) => (await integrations(workspaceId)).slack })
    // The same run applies the retention rules (the Trash after 90 days, the audit log and AI usage after 12 months). It never fails the reminders.
    const retention = await runRetention(platformDb(), new Date(), async (workspaceId, versionIds) => { if (workStore) await purgeWorkFiles(workStore, workspaceId, versionIds) }).catch((err) => {
      console.error('retention run failed', err instanceof Error ? err.message : err)
      return null
    })
    // And Pulse: new signals attach each hour, everything not edited is regrouped about once a day. PAUSED unless PULSE_SCHEDULED_UPDATES is "true" (it is off by default, so
    // demo data does not change and no model call is made on a schedule); the code stays, and "Update topics" still works by hand. It never fails the reminders either.
    const pulse =
      env.PULSE_SCHEDULED_UPDATES !== 'true'
        ? { paused: true }
        : await runPulseUpdates(platformDb(), async (workspaceId) => (await integrations(workspaceId)).slack, async (workspaceId) => (await integrations(workspaceId)).salesforce, async (workspaceId) => (await integrations(workspaceId)).hubspot, ai).catch((err) => {
            console.error('pulse update failed', err instanceof Error ? err.message : err)
            return null
          })
    // The demo's daily sample signal (PULSE_DEMO_FEED=true): only workspaces that show Pulse in the read-only demo, sorted by the simulation (no model call).
    const demoFeed = env.PULSE_DEMO_FEED !== 'true' ? null : await runDemoFeed(platformDb()).catch((err) => {
      console.error('demo feed failed', err instanceof Error ? err.message : err)
      return null
    })
    // Automatic topic matching: every project not yet watched is matched again with the topics as they are now (new, merged, or with new signals). By the model
    // when TOPIC_MATCHING_AI is on (only what changed, capped per hour), otherwise by shared words at no cost. Before the closed loop, so a launch that goes this hour starts from current links. Never fails the reminders.
    const topicMatching = await runTopicMatching(platformDb(), ai).catch((err) => {
      console.error('topic matching failed', err instanceof Error ? err.message : err)
      return null
    })
    // And the same for Platform Insights themes, so Pulse and Platform Insights give one answer about which topics a theme covers. Never fails the reminders.
    const themeMatching = await runThemeMatching(platformDb(), ai).catch((err) => {
      console.error('theme matching failed', err instanceof Error ? err.message : err)
      return null
    })
    // The closed loop: launches that came from Pulse topics are watched from their go. Never fails the reminders.
    const closedLoop = await runClosedLoop({ db: platformDb(), env, mailer }).catch((err) => {
      console.error('closed loop failed', err instanceof Error ? err.message : err)
      return null
    })
    // Measures that are read from Snowflake on a schedule (slice 3). Never fails the reminders.
    const snowflakeReads = await runSnowflakeSchedule({ db: platformDb(), env, mailer, clientFor: async (workspaceId) => (await integrations(workspaceId)).snowflake }).catch((err) => {
      console.error('snowflake schedule failed', err instanceof Error ? err.message : err)
      return null
    })
    // Last, so what the feed and the updates just changed is what gets checked: event-driven Pulse alerts (a topic entering Top Priorities, rising fast, large ARR, no research). Never fails the reminders.
    const pulseAlerts = await runPulseAlerts({ db: platformDb(), env, mailer }).catch((err) => {
      console.error('pulse alerts failed', err instanceof Error ? err.message : err)
      return null
    })
    // Shared approvals: messages for kinds of item that do not send their own (a stage reached, a retry of a held or failed email). Never fails the reminders.
    const approvals = await runApprovalMessages({ db: platformDb(), env, mailer, slackFor }).catch((err) => {
      console.error('approval messages failed', err instanceof Error ? err.message : err)
      return null
    })
    // And the weekly digest: Monday morning where each owner or leader is, once a week, only when something moved.
    const pulseDigest = await runPulseDigest({ db: platformDb(), env, mailer }).catch((err) => {
      console.error('pulse digest failed', err instanceof Error ? err.message : err)
      return null
    })
    return c.json({ ...digest, launches, ...(retention ? { retention } : {}), ...(pulse ? { pulse } : {}), ...(demoFeed ? { demoFeed } : {}), ...(topicMatching ? { topicMatching } : {}), ...(themeMatching ? { themeMatching } : {}), ...(closedLoop ? { closedLoop } : {}), ...(pulseAlerts ? { pulseAlerts } : {}), ...(pulseDigest ? { pulseDigest } : {}), ...(approvals ? { approvals } : {}), ...(snowflakeReads ? { snowflakeReads } : {}) })
  })

  // Slice 12: the hosted MCP server for Claude on the web and in the desktop app (mcp-hosted.ts). Claude Code uses the local server instead.
  const mcpErrors = async <T,>(run: () => Promise<T>): Promise<T> => {
    try {
      return await run()
    } catch (err) {
      if (err instanceof McpRefused) throw new ApiError(err.status === 401 ? 401 : err.status === 400 ? 422 : err.status, err.code, err.message)
      throw err
    }
  }
  app.get('/mcp/clients', withContext, async (c) => {
    await timbreOnly(c, 'owner')
    c.header('Cache-Control', 'private, no-store')
    return c.json({ clients: await listMcpClients(getDb(), c.get('ctx')) })
  })
  app.post('/mcp/clients', withContext, limited('mcp-client', 10), async (c) => {
    await timbreOnly(c, 'owner')
    const input = parseBody(mcpClientSchema, await readJson(c))
    c.header('Cache-Control', 'private, no-store')
    return c.json(await mcpErrors(() => createMcpClient(getDb(), c.get('ctx'), input.label ?? null)), 201)
  })
  app.delete('/mcp/clients/:id', withContext, async (c) => {
    await timbreOnly(c, 'owner')
    const id = c.req.param('id') ?? ''
    if (!UUID.test(id)) throw new ApiError(404, 'not_found', 'Not found.')
    await mcpErrors(() => revokeMcpClient(getDb(), c.get('ctx'), id))
    return c.body(null, 204)
  })
  // The consent page (the app's /connect/authorize) asks what is being allowed, then answers allow or deny as the signed-in person.
  app.get('/mcp/authorize', withContext, async (c) => {
    await timbreOnly(c)
    c.header('Cache-Control', 'private, no-store')
    return c.json(await mcpErrors(() => describeAuthorization(getDb(), c.get('ctx'), c.req.query('client_id') ?? '', c.req.query('redirect_uri') ?? '', allowedRedirects(env))))
  })
  app.post('/mcp/authorize', withContext, limited('mcp-authorize', 20), async (c) => {
    await timbreOnly(c)
    const input = parseBody(mcpAuthorizeSchema, await readJson(c))
    c.header('Cache-Control', 'private, no-store')
    return c.json(await mcpErrors(() => mcpAuthorize(getDb(), c.get('ctx'), input, allowedRedirects(env), input.decision)))
  })
  // Called by Claude's servers with the connector's credentials, not by a person: the credentials name the workspace. Answers in OAuth's own shape.
  app.post('/mcp/token', async (c) => {
    const form = await c.req.parseBody().catch(() => ({}) as Record<string, string | File>)
    const field = (k: string) => (typeof form[k] === 'string' ? (form[k] as string) : undefined)
    const basic = c.req.header('authorization')?.match(/^Basic\s+(\S+)$/i)?.[1]
    const [bid, bsecret] = basic ? Buffer.from(basic, 'base64').toString().split(/:(.*)/s).map((x) => decodeURIComponent(x ?? '')) : []
    c.header('Cache-Control', 'no-store')
    c.header('Pragma', 'no-cache')
    try {
      const out = await mcpExchange(platformDb(), { grantType: field('grant_type') ?? '', clientId: field('client_id') ?? bid, clientSecret: field('client_secret') ?? bsecret, code: field('code'), redirectUri: field('redirect_uri'), codeVerifier: field('code_verifier'), refreshToken: field('refresh_token') }, allowedRedirects(env))
      return c.json(out)
    } catch (err) {
      if (err instanceof McpRefused) return c.json({ error: err.code, error_description: err.message }, err.status === 401 ? 401 : 400)
      throw err
    }
  })
  const publicOrigin = (c: Context) => {
    const u = new URL(c.req.url)
    const host = c.req.header('x-forwarded-host') ?? c.req.header('host') ?? u.host
    const local = /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host)
    return `${local ? u.protocol.replace(':', '') : 'https'}://${host}`
  }
  // What the connector's publish tool may do for this person: the same limits, allowance, Slack post and check as an upload from the command.
  const publishFor = (c: Context, ctx: RequestContext, access: string, allowed: boolean): Parameters<typeof registerPublishTool>[1] => ({
    db: getDb(),
    ctx,
    store: workStore!,
    refusal: access === 'view' ? 'Not published: you can view Harmonic but not change it. Ask a workspace owner for edit access.'
      : !allowed ? 'Not published: this connection can only read the design system. Disconnect Harmonic in Claude, connect it again and choose Allow, then publish.' : null,
    gate: (upload) => assertUploadAllowed(getDb(), ctx, upload),
    precheck: (files) => precheckFiles(getDb(), ctx, files),
    prepare: async (upload) => {
      await countAgainst(c, ctx, 'current-work-upload', 20)
      await assertRoom(getDb(), ctx.workspaceId, uploadBytes(upload), storageMb)
    },
    published: async (design, added) => {
      const version = design.versions[0]
      // The connector has no signed-in session, so Slack is found by the workspace.
      if (added) await postWorkVersion({ db: getDb(), env, slack: await slackFor(ctx.workspaceId) }, ctx.workspaceId, version.id)
      let check: string | null = null
      if (timbreCheck && env.DESIGN_CAPTURE !== 'false') {
        try {
          const r = await checkVersion(getDb(), ctx, version.id, timbreCheck, env.CURRENT_WORK_PREVIEW_URL!, workStore!)
          const named = r.findings.slice(0, 8).map((f) => `  ${f.severity}  ${f.title ?? f.rule}`)
          check = [`Check: score ${r.score}, ${r.errors} ${r.errors === 1 ? 'error' : 'errors'}, ${r.warnings} ${r.warnings === 1 ? 'warning' : 'warnings'}.`, ...named].join('\n')
        } catch (err) {
          console.error('connector publish check failed', err instanceof Error ? err.name : 'error')
          check = 'Not checked. Check it from its page in Harmonic.'
        }
      }
      const base = await baseUrlFor(getDb(), env, ctx.workspaceId)
      return { address: `${base}/timbre/work/${design.id}`, share: `${base}/timbre/work/${design.id}/view`, check }
    },
  })
  const serveMcp = async (c: Context) => {
    const holder = await mcpHolderOf(platformDb(), c.req.header('authorization'))
    const ctx = holder && (await contextForUser(platformDb(), holder.workspaceId, holder.userId))
    if (!holder || !ctx) {
      c.header('WWW-Authenticate', `Bearer resource_metadata="${publicOrigin(c)}/.well-known/oauth-protected-resource${resourcePath}"`)
      return c.json(envelope('invalid_token', 'Connect this server from Claude, with the credentials a workspace owner made in Harmonic.'), 401)
    }
    return scope.run(ctx.workspaceId, async () => {
      // The person's role now, on every call: a connection never outlives their access to Harmonic.
      const access = await timbreAccess(getDb(), ctx)
      if (!access) throw new ApiError(403, 'forbidden', 'Harmonic is not available to this account.')
      const pack = await packForRepo(getDb(), ctx.workspaceId, null)
      const problems = verifyPack(pack.manifest, pack.files)
      if (problems.length) throw new ApiError(409, 'pack_unavailable', 'The design system pack is not ready.')
      const json = (name: string) => JSON.parse(pack.files[name])
      const folder = (name: string) => Object.keys(pack.files).filter((f) => f.startsWith(`${name}/`) && f.endsWith('.json')).sort().map(json)
      const data = { profile: json('profile.json'), components: json('components.json'), tokens: withColorValues(json('tokens.json'), json('profile.json').tokens.section, await designColors(getDb(), ctx.workspaceId)), patterns: folder('patterns'), localRestricted: [], mappings: folder('mappings'), pagePatterns: folder('page-patterns') }
      // Loaded on use, so a problem with the MCP packages can never stop the rest of the API from starting.
      const [{ createMcpHandler, McpServer }, { registerDesignTools }] = await Promise.all([import('@modelcontextprotocol/server'), import('@higherwave/design-rules-mcp')])
      const handler = createMcpHandler(() => {
        const server = new McpServer({ name: 'harmonic', version: '1.0.0' })
        registerDesignTools(server, () => data as never)
        if (workStore && env.CURRENT_WORK_PREVIEW_URL) registerPublishTool(server, publishFor(c, ctx, access, holder.canPublish))
        return server
      })
      await touchMcpToken(getDb(), holder)
      return handler.fetch(c.req.raw, { authInfo: { token: 'redacted', clientId: holder.clientId, scopes: holder.canPublish ? ['design-system:read', 'current-work:publish'] : ['design-system:read'] } })
    })
  }
  app.post('/mcp', serveMcp)
  // Stateless: there is no stream to open and no session to end, which the protocol allows a server to say with 405.
  const noStream = (c: Context) => {
    c.header('Allow', 'POST')
    return c.json(envelope('method_not_allowed', 'This server answers POST requests only.'), 405)
  }
  app.get('/mcp', noStream)
  app.delete('/mcp', noStream)

  // Discovery documents live at the address's root, outside /api/v1 (the app below wraps this one).
  const discovery = new Hono()
  discovery.get('/.well-known/oauth-protected-resource', (c) => c.json(protectedResourceMetadata(publicOrigin(c))))
  discovery.get(`/.well-known/oauth-protected-resource${resourcePath}`, (c) => c.json(protectedResourceMetadata(publicOrigin(c))))
  discovery.get('/.well-known/oauth-authorization-server', (c) => c.json(authorizationServerMetadata(publicOrigin(c))))
  const root = new Hono()
  root.route('/', discovery)
  root.route('/', app)
  // The wrapper answers what the app would: its error envelope for a failure and for a route that is not there.
  root.onError(onAppError)
  root.notFound(onNotFound)
  return root
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
