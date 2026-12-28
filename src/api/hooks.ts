import { keepPreviousData, useInfiniteQuery, useMutation, useMutationState, useQuery, useQueryClient } from '@tanstack/react-query'
import { useSyncExternalStore } from 'react'
import {
  getAiStatus, getNotificationPreferences, saveNotificationPreferences, sendReminderNow, sendTestAlert, listNotifications, markNotificationsRead, getMyNotifications, sendSampleDigest, getStoryboard, generateStoryboard, listCaseBriefs, getCustomers, getPlatformJourney, getInsightsThemes, getPlatformTheme, listCaseStudies, markThemeReviewed, listMerges, undoMerge, assignPlatformThemeArea, clearPlatformThemeArea, renamePlatformTheme, mergePlatformTheme, findMergeSuggestions, acceptMergeSuggestion, dismissMergeSuggestion, writeRankRationales,
  getMySlack, createSlackConnectCode, disconnectMySlack, requestLaunchAnswers, startLaunchSlackThread, getProjectLaunch, getProjectLock, createLaunch, getLaunch, getLaunchSuccess, getTopicLinks, setTopicLink, saveLaunchMeasures, saveLaunchReading, previewReadingsFile, importReadingsFile, getLaunchSnowflake, saveMeasureSourceName, previewSnowflakeReadings, importSnowflakeReadings, setLaunchAutoRead, confirmScheduledReadings, connectSnowflake, getSetup, markSetup, listLaunches, setUpLaunch, answerLaunchStep, addLaunchLink, removeLaunchLink, getBoard, listTickets, createTicket, getJiraStatus, getDesign, saveDesignItem, captureDesignImage, getMeasureResults, getStory, 
  addSampleWorkflows, createWorkflow, deleteWorkflow, getProjectBlueprint, listWorkflows, mapProjectStage, saveWorkflow, setProjectWorkflow,
  changeMember, getApprovals, saveApprovalStep, setApproverAway, inviteMember, listAudit, listUsage, listMembers, removeMember, listTeams, createTeam, saveTeam, deleteTeam,
  createProject, listAreaProposals, acceptAreaProposal, dismissAreaProposal, deleteProject, listHolds, placeHold, releaseHold, listTrash, restoreFromTrash, deleteFromTrash, listAreas, createArea, updateArea, mergeArea, retireArea, getMe, getSignInOptions, getProject, getSpec, listSpecs, getProjectStage, getTranscripts, listProjects, listTemplates, saveStudy, saveTasks, saveTranscripts, startAnalysis,
  type AuditGroup, type DismissReason, type LaunchAnswerInput, type LaunchDetail, type SetUpLaunchInput, type WorkflowRequest, type DesignRequest, type MemberRole, type CreateProjectRequest, type ProjectDetail, 
  getConfluence, sendToConfluence, listAccounts, setWatchRollout, getWatchRules, saveWatchRules, connectConfluence, getPulsePreview, setPulsePreview, getPulseDemo, setPulseDemo, listPulseSignals, addPulseSignal, importPulseNotes, updatePulseSignal, listPulseTopics, updatePulseTopics, renamePulseTopic, mergePulseTopic, dismissPulseTopic, getPulseWeights, setPulseWeights, getPulseSalesforce, syncPulseSalesforce, getConnections, type Connections, connectSlack, connectJira, connectSalesforce, disconnectConnection, getPulseHubspot, checkPulseHubspot, connectPulseHubspot, disconnectPulseHubspot, addPulseTicketSource, listPulseViewers, setPulseViewer, listPulseSources, addPulseSource, addPulseOpportunitySource, updatePulseSource, removePulseSource, checkPulseSource, getPulseTopic, suggestPulseQuestions, createPulseProject, getPulseOrigin, type PulseWeights, type SignalOrigin, type NewPulseSignal, type PulseSignal, type PulseStatus,
  createTimbreRule, getTimbreHome, searchTimbre, setTimbreItems, updateTimbreRule, deleteTimbreRule, dryRunTimbreRule, timbreCheckImage, workVersionPicture, getTimbreRules, setTimbreRuleFlag, getTimbreGaps, listTimbreRepos, createTimbreRepoToken, revokeTimbreRepoToken, removeRevokedTimbreRepoToken, listTimbreRuns, getTimbreRun, checkTimbrePrototype, listMonitorPages, getMonitorPage, setMonitorWeekly, setMonitorDarkChecks, addMonitorPage, removeMonitorPage, checkMonitorPage, listTimbreChecks, getTimbrePreview, setTimbrePreview, getTimbreDemo, setTimbreDemo, getTimbreDesignSystem, setTimbreItem, clearTimbreItem, discardTimbreDraft, releaseTimbre, getTimbreApproval, answerTimbreApproval, withdrawTimbreApproval, getApprovalsWaiting, getApprovalSettings, setStageReviewers, type TimbreAnswer, listTimbreVersions, compareTimbreVersions, listTimbreSources, addTimbreStorybook, removeTimbreSource, uploadTimbreImport, getTimbreImport, submitTimbreImport, restoreTimbreVersion, getWorkDesign, listWorkDesigns, updateWorkDesign, checkWorkVersion, markWorkFinal, unmarkWorkFinal, getWorkStorage, recordWorkFigma, listMcpClients, createMcpClient, revokeMcpClient, describeMcpAuthorization, answerMcpAuthorization, getWorkSettings, updateWorkSettings, getWorkLog, type WorkLogFilter, deleteWorkDesign, askWorkApproval, answerWorkApproval, withdrawWorkApproval, getWorkVersion, type WorkApprovalKind, listWorkFinals, chooseDesignWork, listWorkPublishTokens, createWorkPublishToken, revokeWorkPublishToken, listTimbrePrototypes, getTimbrePrototype, createTimbrePrototype, updateTimbrePrototype, deleteTimbrePrototype, type TimbreFilter,
} from './client'
import { getToken, subscribeToken } from './token'

// One hook per operation. Pages bind to these, never to fetch.
export const useToken = () => useSyncExternalStore(subscribeToken, getToken)

export const useProjects = () => useQuery({ queryKey: ['projects'], queryFn: listProjects })
export const useTemplates = () => useQuery({ queryKey: ['templates'], queryFn: listTemplates, staleTime: 5 * 60_000 })
// The role depends on whether the tab holds a token, so the token is part of the key.
export const useMe = () => {
  const token = useToken()
  return useQuery({ queryKey: ['me', token], queryFn: () => getMe() })
}

// The workspace's experience categories. Every change refetches the list: usage counts and aliases move together.
export const useAreas = () => useQuery({ queryKey: ['areas'], queryFn: listAreas, staleTime: 60_000 })
export const useCreateArea = () => {
  const queryClient = useQueryClient()
  return useMutation({ mutationFn: (body: Parameters<typeof createArea>[0]) => createArea(body), onSuccess: () => queryClient.invalidateQueries({ queryKey: ['areas'] }) })
}
export const useAreaProposals = (enabled = true) => useQuery({ queryKey: ['areas', 'proposals'], queryFn: listAreaProposals, enabled })
// Accepting adds an area and files themes under it, so every list that shows either is refreshed.
export const useAcceptAreaProposal = () => {
  const queryClient = useQueryClient()
  return useMutation({ mutationFn: (v: { key: string; name?: string }) => acceptAreaProposal(v.key, v.name), onSuccess: () => queryClient.invalidateQueries() })
}
export const useDismissAreaProposal = () => {
  const queryClient = useQueryClient()
  return useMutation({ mutationFn: (key: string) => dismissAreaProposal(key), onSuccess: () => queryClient.invalidateQueries({ queryKey: ['areas'] }) })
}
export const useUpdateArea = () => {
  const queryClient = useQueryClient()
  return useMutation({ mutationFn: (v: { id: string; version: number; body: Parameters<typeof updateArea>[2] }) => updateArea(v.id, v.version, v.body), onSuccess: () => queryClient.invalidateQueries({ queryKey: ['areas'] }) })
}
export const useMergeArea = () => {
  const queryClient = useQueryClient()
  return useMutation({ mutationFn: (v: { id: string; intoId: string }) => mergeArea(v.id, v.intoId), onSuccess: () => queryClient.invalidateQueries({ queryKey: ['areas'] }) })
}
export const useRetireArea = () => {
  const queryClient = useQueryClient()
  return useMutation({ mutationFn: (id: string) => retireArea(id), onSuccess: () => queryClient.invalidateQueries({ queryKey: ['areas'] }) })
}

// Which ways to sign in this deployment offers (public, so it works before anyone is signed in).
export const useSignInOptions = () => useQuery({ queryKey: ['sign-in-options'], queryFn: getSignInOptions, staleTime: 5 * 60_000 })

export const useUsage = () => useQuery({ queryKey: ['usage'], queryFn: listUsage })
export const useAudit = (group?: AuditGroup, teamId?: string, since?: string) =>
  useInfiniteQuery({
    queryKey: ['audit', group ?? 'all', teamId ?? 'all', since ?? 'all'],
    queryFn: ({ pageParam }) => listAudit({ group, teamId, since, cursor: pageParam }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  })
export const useMembers = () => useQuery({ queryKey: ['members'], queryFn: listMembers })
// People: every change can move a person between teams or end approvals, so each refreshes members, teams, approvals, the audit log and who I am.
const PEOPLE_KEYS = ['members', 'teams', 'approvals', 'audit', 'me', 'projects']
function usePeopleMutation<T, R>(fn: (input: T) => Promise<R>) {
  const queryClient = useQueryClient()
  return useMutation({ mutationFn: fn, onSuccess: () => Promise.all(PEOPLE_KEYS.map((key) => queryClient.invalidateQueries({ queryKey: [key] }))) })
}
export const useInviteMember = () => usePeopleMutation((input: Parameters<typeof inviteMember>[0]) => inviteMember(input))
export const useChangeMember = () => usePeopleMutation(({ id, body }: { id: string; body: Parameters<typeof changeMember>[1] }) => changeMember(id, body))
export const useRemoveMember = () => usePeopleMutation((id: string) => removeMember(id))

// Teams. Every change can move people and projects between teams, so each refreshes the teams, the project list and who I am.
// A launch (one per project). A mutation returns the launch as the caller now sees it, which replaces the cached copy.
/** Whether the project is locked because its requirements are published, and whether the caller may return them to draft. */
/** Workspace setup (the guided onboarding), owners only. */
export const useSetup = (enabled = true) => useQuery({ queryKey: ['setup'], queryFn: getSetup, enabled })
export const useMarkSetup = () => {
  const queryClient = useQueryClient()
  return useMutation({ mutationFn: ({ step, status, acknowledged }: { step: string; status: 'done' | 'skipped'; acknowledged?: boolean[] }) => markSetup(step, status, acknowledged), onSuccess: (data) => queryClient.setQueryData(['setup'], data) })
}
/** The launch's "How will we know it worked?" view (read-only). */
export const useSetWatchRollout = (launchId: string) => {
  const queryClient = useQueryClient()
  return useMutation({ mutationFn: (accounts: string[] | null) => setWatchRollout(launchId, accounts), onSuccess: (data) => queryClient.setQueryData(['launch-success', launchId], data) })
}
export const useSaveLaunchMeasures = (launchId: string) => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (v: { version: number; body: Parameters<typeof saveLaunchMeasures>[2] }) => saveLaunchMeasures(launchId, v.version, v.body),
    onSuccess: (data) => queryClient.setQueryData(['launch-success', launchId], data),
  })
}
export const useMeasureResults = () => useQuery({ queryKey: ['measure-results'], queryFn: getMeasureResults })
export const usePreviewReadings = (launchId: string) => useMutation({ mutationFn: (csv: string) => previewReadingsFile(launchId, csv) })
export const useImportReadings = (launchId: string) => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (v: { csv: string; keep: string[] }) => importReadingsFile(launchId, v.csv, v.keep),
    onSuccess: (data) => {
      queryClient.setQueryData(['launch-success', launchId], data)
      return queryClient.invalidateQueries({ queryKey: ['measure-results'] })
    },
  })
}
export const useLaunchSnowflake = (launchId: string, enabled: boolean) => useQuery({ queryKey: ['launch-snowflake', launchId], queryFn: () => getLaunchSnowflake(launchId), enabled, retry: false, staleTime: 60_000, refetchOnWindowFocus: false })
export const useSaveSourceName = (launchId: string) => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (v: { measureId: string; name: string | null }) => saveMeasureSourceName(launchId, v.measureId, v.name),
    onSuccess: (data) => {
      queryClient.setQueryData(['launch-success', launchId], data)
      return queryClient.invalidateQueries({ queryKey: ['launch-snowflake', launchId] })
    },
  })
}
export const useSetAutoRead = (launchId: string) => {
  const queryClient = useQueryClient()
  return useMutation({ mutationFn: (on: boolean) => setLaunchAutoRead(launchId, on), onSuccess: () => queryClient.invalidateQueries({ queryKey: ['launch-snowflake', launchId] }) })
}
export const useConfirmReadings = (launchId: string) => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (v: { seen: string[]; accept: string[] }) => confirmScheduledReadings(launchId, v.seen, v.accept),
    onSuccess: (data) => {
      queryClient.setQueryData(['launch-success', launchId], data)
      return queryClient.invalidateQueries({ queryKey: ['launch-snowflake', launchId] })
    },
  })
}
// Read afresh each time the panel opens: what was shown is what gets saved.
export const useSnowflakePreview = (launchId: string, enabled: boolean) => useQuery({ queryKey: ['snowflake-preview', launchId], queryFn: () => previewSnowflakeReadings(launchId), enabled, retry: false, gcTime: 0, refetchOnWindowFocus: false, refetchOnReconnect: false })
export const useImportSnowflake = (launchId: string) => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (v: { stamp: string; keep: string[] }) => importSnowflakeReadings(launchId, v.stamp, v.keep),
    onSuccess: (data) => {
      queryClient.setQueryData(['launch-success', launchId], data)
      return queryClient.invalidateQueries({ queryKey: ['measure-results'] })
    },
  })
}
export const useSaveLaunchReading = (launchId: string) => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (v: { measureId: string; body: Parameters<typeof saveLaunchReading>[2] }) => saveLaunchReading(launchId, v.measureId, v.body),
    onSuccess: (data) => {
      queryClient.setQueryData(['launch-success', launchId], data)
      return queryClient.invalidateQueries({ queryKey: ['measure-results'] })
    },
  })
}
export const useTopicLinks = (projectId: string | undefined) => useQuery({ queryKey: ['topic-links', projectId], queryFn: () => getTopicLinks(projectId!), enabled: !!projectId })
export const useSetTopicLink = (projectId: string) => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (body: Parameters<typeof setTopicLink>[1]) => setTopicLink(projectId, body),
    onSuccess: (data) => queryClient.setQueryData(['topic-links', projectId], data),
  })
}
export const useLaunchSuccess = (launchId: string | undefined) => useQuery({ queryKey: ['launch-success', launchId], queryFn: () => getLaunchSuccess(launchId!), enabled: !!launchId })
export const useProjectLock = (projectId: string | undefined) => useQuery({ queryKey: ['project-lock', projectId], queryFn: () => getProjectLock(projectId!), enabled: !!projectId })
export const useProjectLaunch = (projectId: string | undefined) => useQuery({ queryKey: ['project-launch', projectId], queryFn: () => getProjectLaunch(projectId!), enabled: !!projectId })
export const useLaunch = (id: string | undefined) => useQuery({ queryKey: ['launch', id], queryFn: () => getLaunch(id!), enabled: !!id, retry: false })
export const useLaunches = (enabled = true) => useQuery({ queryKey: ['launches'], queryFn: listLaunches, enabled })
function useLaunchMutation<T>(fn: (input: T) => Promise<LaunchDetail>) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: fn,
    onSuccess: (launch) => {
      queryClient.setQueryData(['launch', launch.id], launch)
      return Promise.all(['launches', 'project-launch', 'audit'].map((key) => queryClient.invalidateQueries({ queryKey: [key] })))
    },
  })
}
export const useCreateLaunch = (projectId: string) => useLaunchMutation((body: { name?: string; targetDate?: string | null }) => createLaunch(projectId, body))
export const useSetUpLaunch = () => useLaunchMutation(({ id, body }: { id: string; body: SetUpLaunchInput }) => setUpLaunch(id, body))
export const useAnswerLaunchStep = () => useLaunchMutation(({ id, step, body }: { id: string; step: string; body: LaunchAnswerInput }) => answerLaunchStep(id, step, body))
export const useAddLaunchLink = () => useLaunchMutation(({ id, step, body }: { id: string; step: string; body: { title?: string; url: string } }) => addLaunchLink(id, step, body))
// Asks the reviewers of the steps still waiting, by email. Nothing in the launch itself changes, so nothing is refreshed.
export const useRequestLaunchAnswers = () => useMutation({ mutationFn: (id: string) => requestLaunchAnswers(id) })
// Opens the launch's Slack thread; the launch is refreshed so its link shows.
export const useStartLaunchSlackThread = () => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => startLaunchSlackThread(id),
    onSuccess: () => Promise.all(['launch', 'launches', 'project-launch'].map((key) => queryClient.invalidateQueries({ queryKey: [key] }))),
  })
}
// The caller's Slack connection (for the account panel), the one-time code to connect it, and undoing it.
export const useMySlack = () => useQuery({ queryKey: ['my-slack'], queryFn: getMySlack, staleTime: 60_000 })
export const useCreateSlackConnectCode = () => useMutation({ mutationFn: createSlackConnectCode })
export const useDisconnectMySlack = () => {
  const queryClient = useQueryClient()
  return useMutation({ mutationFn: disconnectMySlack, onSuccess: (data) => queryClient.setQueryData(['my-slack'], data) })
}
export const useRemoveLaunchLink = () => useLaunchMutation(({ id, linkId }: { id: string; linkId: string }) => removeLaunchLink(id, linkId))

// Launch approvers (owners only): who approves which step; each change returns the new grid.
export const useApprovals = (enabled = true) => useQuery({ queryKey: ['approvals'], queryFn: getApprovals, enabled })
function useApprovalMutation<T>(fn: (input: T) => Promise<unknown>) {
  const queryClient = useQueryClient()
  return useMutation({ mutationFn: fn, onSuccess: () => Promise.all(['approvals', 'members', 'audit'].map((key) => queryClient.invalidateQueries({ queryKey: [key] }))) })
}
export const useSaveApprovalStep = () => useApprovalMutation(({ step, input }: { step: string; input: Parameters<typeof saveApprovalStep>[1] }) => saveApprovalStep(step, input))
export const useSetApproverAway = () => useApprovalMutation(({ userId, unavailable }: { userId: string; unavailable: boolean }) => setApproverAway(userId, unavailable))

export const useTeams = () => useQuery({ queryKey: ['teams'], queryFn: listTeams })
function useTeamMutation<T>(fn: (input: T) => Promise<unknown>) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: fn,
    onSuccess: () => Promise.all(['teams', 'projects', 'me', 'members', 'approvals', 'audit'].map((key) => queryClient.invalidateQueries({ queryKey: [key] }))),
  })
}
export const useCreateTeam = () => useTeamMutation((input: Parameters<typeof createTeam>[0]) => createTeam(input))
export const useSaveTeam = () => useTeamMutation(({ id, body }: { id: string; body: Parameters<typeof saveTeam>[1] }) => saveTeam(id, body))
export const useDeleteTeam = () => useTeamMutation((id: string) => deleteTeam(id))

export const useAiStatus = () => {
  const token = useToken()
  return useQuery({ queryKey: ['ai-status', token], queryFn: getAiStatus, staleTime: 60_000 })
}

export const useCreateProject = () => {
  const queryClient = useQueryClient()
  return useMutation({ mutationFn: (input: CreateProjectRequest) => createProject(input), onSuccess: () => queryClient.invalidateQueries({ queryKey: ['projects'] }) })
}

export const useDeleteProject = () => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ id, permanent }: { id: string; permanent?: boolean }) => deleteProject(id, permanent),
    onSuccess: () => Promise.all(['projects', 'trash'].map((key) => queryClient.invalidateQueries({ queryKey: [key] }))),
  })
}

export const useProject = (id: string | undefined) => useQuery({ queryKey: ['project', id], queryFn: () => getProject(id!), enabled: !!id })
export const useProjectStage = (id: string | undefined) => useQuery({ queryKey: ['stage', id], queryFn: () => getProjectStage(id!), enabled: !!id })

// A save returns the project as it is now; it replaces the cached copy, so the next save uses the new version.
type SaveVars<B> = { version: number; body: B }
function useSave<B>(id: string, save: (id: string, version: number, body: B) => Promise<ProjectDetail>) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ version, body }: SaveVars<B>) => save(id, version, body),
    onSuccess: (detail) => {
      queryClient.setQueryData(['project', id], detail)
      queryClient.invalidateQueries({ queryKey: ['projects'] })
      // A save matches the project to its customer topics again (server/topic-links.ts), so the Customer topics card reads them afresh.
      queryClient.invalidateQueries({ queryKey: ['topic-links', id] })
    },
  })
}
export const useSaveStudy = (id: string) => useSave(id, saveStudy)
export const useSaveTasks = (id: string) => useSave(id, saveTasks)

export const useTranscripts = (id: string | undefined) => useQuery({ queryKey: ['transcripts', id], queryFn: () => getTranscripts(id!), enabled: !!id })
// Transcript and analysis calls change the project's version, so the caller reads the project again afterwards.
export const transcriptApi = { save: saveTranscripts, analyze: startAnalysis, project: getProject }

export const useSpecs = (filter: { projectId?: string; standalone?: boolean }) => useQuery({ queryKey: ['specs', filter], queryFn: () => listSpecs(filter) })
export const useSpec = (id: string | undefined) => useQuery({ queryKey: ['spec', id], queryFn: () => getSpec(id!), enabled: !!id })

// Where requirements go in Confluence: whether it is connected, and the page sent last time. Sending changes it, so the answer replaces the old one.
export const useConfluence = (specId: string | undefined, enabled: boolean) => useQuery({ queryKey: ['confluence', specId], queryFn: () => getConfluence(specId!), enabled: !!specId && enabled, retry: false })
export const useSendToConfluence = (specId: string) => {
  const queryClient = useQueryClient()
  return useMutation({ mutationFn: () => sendToConfluence(specId), onSuccess: () => queryClient.invalidateQueries({ queryKey: ['confluence', specId] }) })
}

// The Stories board.
export const useBoard = (projectId: string | undefined) => useQuery({ queryKey: ['board', projectId], queryFn: () => getBoard(projectId!), enabled: !!projectId, retry: false })
export const useTickets = (projectId: string | undefined) => useQuery({ queryKey: ['tickets', projectId], queryFn: () => listTickets(projectId!), enabled: !!projectId })
// What the Create ticket dialog offers; only owners and editors may ask, and it is read from Jira at most every five minutes by the server.
export const useJiraStatus = (enabled: boolean) => useQuery({ queryKey: ['jira-status'], queryFn: getJiraStatus, enabled, staleTime: 5 * 60_000, retry: false })
export const useCreateTicket = (projectId: string) => {
  const queryClient = useQueryClient()
  return useMutation({ mutationFn: (v: { storyId: string; input: import('./client').CreateTicketInput }) => createTicket(v.storyId, v.input), onSuccess: () => queryClient.invalidateQueries({ queryKey: ['tickets', projectId] }) })
}
export const useStory = (id: string | null) => useQuery({ queryKey: ['story', id], queryFn: () => getStory(id!), enabled: !!id })

// Platform Insights: read-only, so plain queries.
export const useInsightsThemes = (enabled = true) => useQuery({ queryKey: ['insights', 'themes'], queryFn: getInsightsThemes, enabled })
export const usePlatformTheme = (id: string | null) => useQuery({ queryKey: ['insights', 'theme', id], queryFn: () => getPlatformTheme(id!), enabled: !!id })
export const useMarkThemeReviewed = () => {
  const queryClient = useQueryClient()
  return useMutation({ mutationFn: (id: string) => markThemeReviewed(id), onSuccess: () => queryClient.invalidateQueries({ queryKey: ['insights'] }) })
}
// Keeping platform themes tidy: each action changes the themes, so every Platform Insights query is refreshed afterwards.
export const useThemeCuration = () => {
  const queryClient = useQueryClient()
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['insights'] })
  return {
    rename: useMutation({ mutationFn: (v: { id: string; title: string }) => renamePlatformTheme(v.id, v.title), onSuccess: refresh }),
    merge: useMutation({ mutationFn: (v: { id: string; intoId: string }) => mergePlatformTheme(v.id, v.intoId), onSuccess: refresh }),
    find: useMutation({ mutationFn: () => findMergeSuggestions(), onSuccess: refresh }),
    accept: useMutation({ mutationFn: (id: string) => acceptMergeSuggestion(id), onSuccess: refresh }),
    dismiss: useMutation({ mutationFn: (id: string) => dismissMergeSuggestion(id), onSuccess: refresh }),
    assignArea: useMutation({ mutationFn: (v: { themeId: string; areaId: string }) => assignPlatformThemeArea(v.themeId, v.areaId), onSuccess: () => queryClient.invalidateQueries() }),
    clearArea: useMutation({ mutationFn: (id: string) => clearPlatformThemeArea(id), onSuccess: () => queryClient.invalidateQueries() }),
    undo: useMutation({ mutationFn: (id: string) => undoMerge(id), onSuccess: refresh }),
    rationale: useMutation({ mutationFn: () => writeRankRationales(), onSuccess: refresh }),
  }
}
export const useMerges = () => useQuery({ queryKey: ['insights', 'merges'], queryFn: listMerges })
export const useCustomers = () => useQuery({ queryKey: ['insights', 'customers'], queryFn: getCustomers })
export const usePlatformJourney = (workflowId?: string) => useQuery({ queryKey: ['insights', 'journey', workflowId ?? 'all'], queryFn: () => getPlatformJourney(workflowId) })

// Workflows (the service blueprint) and a project's place on one. Anything that changes one refreshes the others that read it.
export const useWorkflows = () => useQuery({ queryKey: ['workflows'], queryFn: listWorkflows })
const refreshBlueprints = (queryClient: ReturnType<typeof useQueryClient>) =>
  Promise.all([queryClient.invalidateQueries({ queryKey: ['workflows'] }), queryClient.invalidateQueries({ queryKey: ['insights', 'journey'] }), queryClient.invalidateQueries({ queryKey: ['blueprint'] }), queryClient.invalidateQueries({ queryKey: ['audit'] })])
export const useAddSampleWorkflows = () => {
  const queryClient = useQueryClient()
  return useMutation({ mutationFn: () => addSampleWorkflows(), onSuccess: () => refreshBlueprints(queryClient) })
}
export const useCreateWorkflow = () => {
  const queryClient = useQueryClient()
  return useMutation({ mutationFn: (body: WorkflowRequest) => createWorkflow(body), onSuccess: () => refreshBlueprints(queryClient) })
}
export const useSaveWorkflow = () => {
  const queryClient = useQueryClient()
  return useMutation({ mutationFn: ({ id, version, body }: { id: string; version: number; body: WorkflowRequest }) => saveWorkflow(id, version, body), onSuccess: () => refreshBlueprints(queryClient) })
}
export const useDeleteWorkflow = () => {
  const queryClient = useQueryClient()
  return useMutation({ mutationFn: (id: string) => deleteWorkflow(id), onSuccess: () => Promise.all([refreshBlueprints(queryClient), queryClient.invalidateQueries({ queryKey: ['trash'] })]) })
}
export const useProjectBlueprint = (projectId: string | undefined) => useQuery({ queryKey: ['blueprint', projectId], queryFn: () => getProjectBlueprint(projectId!), enabled: !!projectId })
export const useSetProjectWorkflow = (projectId: string) => {
  const queryClient = useQueryClient()
  return useMutation({ mutationFn: (workflowId: string | null) => setProjectWorkflow(projectId, workflowId), onSuccess: () => refreshBlueprints(queryClient) })
}
export const useMapProjectStage = (projectId: string) => {
  const queryClient = useQueryClient()
  return useMutation({ mutationFn: ({ position, workflowStageId }: { position: number; workflowStageId: string | null }) => mapProjectStage(projectId, position, workflowStageId), onSuccess: () => refreshBlueprints(queryClient) })
}
// The header counts them on every Platform Insights tab, so they are kept for half a minute instead of being rebuilt on each tab.
export const useStoryboard = (projectId: string) => useQuery({ queryKey: ['storyboard', projectId], queryFn: () => getStoryboard(projectId) })
export const useGenerateStoryboard = (projectId: string) => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: () => generateStoryboard(projectId),
    onSuccess: (board) => {
      queryClient.setQueryData(['storyboard', projectId], board)
      return queryClient.invalidateQueries({ queryKey: ['ai-status'] })
    },
  })
}
export const useCaseBriefs = (enabled = true) => useQuery({ queryKey: ['insights', 'briefs'], queryFn: listCaseBriefs, staleTime: 30_000, enabled })
export const useCaseStudies = () => useQuery({ queryKey: ['insights', 'case-studies'], queryFn: listCaseStudies })

// The Design table of a project. A save returns the row as it is now and is merged into the cached table.
export const useDesign = (projectId: string | undefined) => useQuery({ queryKey: ['design', projectId], queryFn: () => getDesign(projectId!), enabled: !!projectId })
export const useSaveDesign = (projectId: string) => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (v: { storyId: string; version: number; body: DesignRequest }) => saveDesignItem(v.storyId, v.version, v.body),
    onSuccess: (item) => {
      queryClient.setQueryData(['design', projectId], (d: Awaited<ReturnType<typeof getDesign>> | undefined) => (d ? { ...d, items: d.items.map((i) => (i.storyId === item.storyId ? item : i)) } : d))
    },
  })
}

// A thumbnail taken from the prototype link; the cached table takes the row it returns, like a save.
export const useCaptureDesign = (projectId: string) => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (v: { storyId: string; replace: boolean }) => captureDesignImage(v.storyId, v.replace),
    onSuccess: (item) => {
      queryClient.setQueryData(['design', projectId], (d: Awaited<ReturnType<typeof getDesign>> | undefined) => (d ? { ...d, items: d.items.map((i) => (i.storyId === item.storyId ? item : i)) } : d))
    },
  })
}

// The Measure table of a project. A save returns the row as it is now; the cached table takes it and counts the results again.
// Measure is a place of its own: the requirements of every project the person can see. Saving one row refreshes the list.

// The signed-in person's reminder settings. Saving refreshes them; sending a test reminder changes nothing here.
export const useNotificationPreferences = (enabled = true) => useQuery({ queryKey: ['notification-preferences'], queryFn: getNotificationPreferences, enabled })
export const useSaveNotificationPreferences = () => {
  const queryClient = useQueryClient()
  return useMutation({ mutationFn: (body: Parameters<typeof saveNotificationPreferences>[0]) => saveNotificationPreferences(body), onSuccess: () => queryClient.invalidateQueries({ queryKey: ['notification-preferences'] }) })
}
export const useSendReminderNow = () => useMutation({ mutationFn: () => sendReminderNow() })
// The bell: asked again every minute and when the window is focused, so a new alert shows without a reload.
export const useNotifications = () => useQuery({ queryKey: ['notifications'], queryFn: listNotifications, refetchInterval: 60_000, refetchOnWindowFocus: true })
export const useMyNotifications = (week: string | null) => useQuery({ queryKey: ['my-notifications', week], queryFn: () => getMyNotifications(week), retry: false })
export const useMarkNotificationsRead = () => {
  const queryClient = useQueryClient()
  return useMutation({ mutationFn: (body: Parameters<typeof markNotificationsRead>[0]) => markNotificationsRead(body), onSuccess: () => queryClient.invalidateQueries({ queryKey: ['notifications'] }) })
}
export const useSendTestAlert = () => useMutation({ mutationFn: () => sendTestAlert() })
export const useSendSampleDigest = () => useMutation({ mutationFn: () => sendSampleDigest() })


// The Trash: what the signed-in person may put back (owners see everything, an editor what they deleted).
export const useTrash = () => useQuery({ queryKey: ['trash'], queryFn: listTrash })
const TRASH_REFRESH = ['trash', 'projects', 'workflows', 'specs', 'insights', 'launches', 'measure']
export const useRestoreFromTrash = () => {
  const queryClient = useQueryClient()
  return useMutation({ mutationFn: (id: string) => restoreFromTrash(id), onSuccess: () => Promise.all(TRASH_REFRESH.map((key) => queryClient.invalidateQueries({ queryKey: [key] }))) })
}
export const useDeleteFromTrash = () => {
  const queryClient = useQueryClient()
  return useMutation({ mutationFn: (id: string) => deleteFromTrash(id), onSuccess: () => queryClient.invalidateQueries({ queryKey: ['trash'] }) })
}

// Legal holds (owners).
export const useHolds = () => useQuery({ queryKey: ['holds'], queryFn: listHolds })
export const usePlaceHold = () => {
  const queryClient = useQueryClient()
  return useMutation({ mutationFn: placeHold, onSuccess: () => Promise.all(['holds', 'audit'].map((key) => queryClient.invalidateQueries({ queryKey: [key] }))) })
}
export const useReleaseHold = () => {
  const queryClient = useQueryClient()
  return useMutation({ mutationFn: (id: string) => releaseHold(id), onSuccess: () => Promise.all(['holds', 'audit'].map((key) => queryClient.invalidateQueries({ queryKey: [key] }))) })
}

/** Pulse (preview, owners only). The switch is read in Settings; the signals only load where the menu already showed Pulse. */
export const useAccounts = () => useQuery({ queryKey: ['accounts'], queryFn: listAccounts, staleTime: 60_000 })
export const useWatchRules = (enabled = true) => useQuery({ queryKey: ['watch-rules'], queryFn: getWatchRules, enabled })
export const useSaveWatchRules = () => {
  const queryClient = useQueryClient()
  return useMutation({ mutationFn: (body: Record<string, number | boolean>) => saveWatchRules(body), onSuccess: () => queryClient.invalidateQueries({ queryKey: ['watch-rules'] }) })
}
export const usePulseDemo = (enabled = true) => useQuery({ queryKey: ['pulse', 'demo'], queryFn: getPulseDemo, enabled })
export const useSetPulseDemo = () => {
  const queryClient = useQueryClient()
  return useMutation({ mutationFn: (enabled: boolean) => setPulseDemo(enabled), onSuccess: () => queryClient.invalidateQueries() })
}
export const usePulsePreview = (enabled = true) => useQuery({ queryKey: ['pulse', 'preview'], queryFn: getPulsePreview, enabled })
export const useSetPulsePreview = () => {
  const queryClient = useQueryClient()
  return useMutation({ mutationFn: (enabled: boolean) => setPulsePreview(enabled), onSuccess: () => queryClient.invalidateQueries() })
}
export const usePulseSignals = (status?: PulseStatus, origin?: SignalOrigin) => useQuery({ queryKey: ['pulse', 'signals', status ?? 'all', origin ?? 'any'], queryFn: () => listPulseSignals(status, origin), retry: false })
const refreshPulse = (queryClient: ReturnType<typeof useQueryClient>) => queryClient.invalidateQueries({ queryKey: ['pulse', 'signals'] })
export const useAddPulseSignal = () => {
  const queryClient = useQueryClient()
  return useMutation({ mutationFn: (body: NewPulseSignal) => addPulseSignal(body), onSuccess: () => refreshPulse(queryClient) })
}
export const useImportPulseNotes = () => {
  const queryClient = useQueryClient()
  return useMutation({ mutationFn: (body: Parameters<typeof importPulseNotes>[0]) => importPulseNotes(body), onSuccess: () => refreshPulse(queryClient) })
}
export const useUpdatePulseSignal = () => {
  const queryClient = useQueryClient()
  return useMutation({ mutationFn: (v: { id: string; status?: PulseStatus; kind?: PulseSignal['kind'] }) => updatePulseSignal(v.id, { status: v.status, kind: v.kind }), onSuccess: () => refreshPulse(queryClient) })
}

/** Pulse topics: ranked, with every number computed on the server from the kept signals and the channel weights. */
export const usePulseTopics = (enabled = true, origin?: SignalOrigin) => useQuery({ queryKey: origin ? ['pulse', 'topics', origin] : ['pulse', 'topics'], queryFn: () => listPulseTopics(origin), enabled, retry: false })
const setTopics = (queryClient: ReturnType<typeof useQueryClient>) => (data: Awaited<ReturnType<typeof listPulseTopics>>) => {
  queryClient.setQueryData(['pulse', 'topics'], data)
  void queryClient.invalidateQueries({ queryKey: ['pulse', 'signals'] })
}
export const useUpdatePulseTopics = () => {
  const queryClient = useQueryClient()
  return useMutation({ mutationFn: (mode: 'attach' | 'regroup' = 'attach') => updatePulseTopics(mode), onSuccess: setTopics(queryClient) })
}
export const useRenamePulseTopic = () => {
  const queryClient = useQueryClient()
  return useMutation({ mutationFn: (v: { id: string; title: string }) => renamePulseTopic(v.id, v.title), onSuccess: setTopics(queryClient) })
}
export const useDismissPulseTopic = () => {
  const queryClient = useQueryClient()
  return useMutation({ mutationFn: (v: { id: string; reason: DismissReason; comment?: string | null }) => dismissPulseTopic(v.id, { reason: v.reason, comment: v.comment }), onSuccess: setTopics(queryClient) })
}
export const useMergePulseTopic = () => {
  const queryClient = useQueryClient()
  return useMutation({ mutationFn: (v: { id: string; intoId: string }) => mergePulseTopic(v.id, v.intoId), onSuccess: setTopics(queryClient) })
}
export const usePulseWeights = (enabled = true) => useQuery({ queryKey: ['pulse', 'weights'], queryFn: getPulseWeights, enabled, retry: false })
export const useSetPulseWeights = () => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (weights: Partial<PulseWeights>) => setPulseWeights(weights),
    onSuccess: (data) => {
      queryClient.setQueryData(['pulse', 'weights'], data)
      void queryClient.invalidateQueries({ queryKey: ['pulse', 'topics'] })
    },
  })
}

export const usePulseViewers = (enabled = true) => useQuery({ queryKey: ['pulse', 'viewers'], queryFn: listPulseViewers, enabled, retry: false })
export const useSetPulseViewer = () => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (v: { userId: string; canView: boolean }) => setPulseViewer(v.userId, v.canView),
    onSuccess: (data) => queryClient.setQueryData(['pulse', 'viewers'], data),
  })
}
export const usePulseSalesforce = (enabled = true) => useQuery({ queryKey: ['pulse', 'salesforce'], queryFn: getPulseSalesforce, enabled, retry: false })
export const useSyncPulseSalesforce = () => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: () => syncPulseSalesforce(),
    onSuccess: (data) => {
      queryClient.setQueryData(['pulse', 'salesforce'], data)
      void queryClient.invalidateQueries({ queryKey: ['pulse', 'topics'] })
      void queryClient.invalidateQueries({ queryKey: ['pulse', 'topic'] })
    },
  })
}
export const usePulseSources = (enabled = true) => useQuery({ queryKey: ['pulse', 'sources'], queryFn: listPulseSources, enabled, retry: false })
// Any change to a source, or reading one, may add signals, so the signal and topic lists are refreshed with it.
const useSourceMutation = <V,>(fn: (v: V) => Promise<unknown>) => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: fn,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['pulse'] })
    },
  })
}
export const useAddPulseSource = () => useSourceMutation((v: Parameters<typeof addPulseSource>[0]) => addPulseSource(v))
export const useAddPulseOpportunitySource = () => useSourceMutation((v: Parameters<typeof addPulseOpportunitySource>[0]) => addPulseOpportunitySource(v))
export const useAddPulseTicketSource = () => useSourceMutation((v: Parameters<typeof addPulseTicketSource>[0]) => addPulseTicketSource(v))
export const usePulseHubspot = (enabled = true) => useQuery({ queryKey: ['pulse', 'hubspot'], queryFn: getPulseHubspot, enabled, retry: false })
export const useConnections = (enabled = true) => useQuery({ queryKey: ['connections'], queryFn: getConnections, enabled, retry: false })
// Connecting or removing one changes what several screens show (the Pulse cards, Jira buttons, notifications), so everything is asked again.
const useConnectionChange = <V,>(fn: (v: V) => Promise<Connections>) => {
  const queryClient = useQueryClient()
  return useMutation({ mutationFn: fn, onSuccess: (data) => { queryClient.setQueryData(['connections'], data); void queryClient.invalidateQueries({ queryKey: ['pulse'] }); void queryClient.invalidateQueries({ queryKey: ['integrations'] }) } })
}
export const useConnectSlack = () => useConnectionChange((v: Parameters<typeof connectSlack>[0]) => connectSlack(v))
export const useConnectJira = () => useConnectionChange((v: Parameters<typeof connectJira>[0]) => connectJira(v))
export const useConnectSalesforce = () => useConnectionChange((v: Parameters<typeof connectSalesforce>[0]) => connectSalesforce(v))
export const useConnectConfluence = () => useConnectionChange((v: Parameters<typeof connectConfluence>[0]) => connectConfluence(v))
export const useConnectSnowflake = () => useConnectionChange((v: Parameters<typeof connectSnowflake>[0]) => connectSnowflake(v))
export const useDisconnect = () => useConnectionChange((kind: 'slack' | 'jira' | 'salesforce' | 'confluence' | 'snowflake') => disconnectConnection(kind))
export const useConnectPulseHubspot = () => {
  const queryClient = useQueryClient()
  return useMutation({ mutationFn: (v: Parameters<typeof connectPulseHubspot>[0]) => connectPulseHubspot(v), onSuccess: (data) => { queryClient.setQueryData(['pulse', 'hubspot'], data); void queryClient.invalidateQueries({ queryKey: ['pulse', 'sources'] }) } })
}
export const useDisconnectPulseHubspot = () => {
  const queryClient = useQueryClient()
  return useMutation({ mutationFn: () => disconnectPulseHubspot(), onSuccess: (data) => queryClient.setQueryData(['pulse', 'hubspot'], data) })
}
export const useCheckPulseHubspot = () => {
  const queryClient = useQueryClient()
  return useMutation({ mutationFn: () => checkPulseHubspot(), onSuccess: (data) => queryClient.setQueryData(['pulse', 'hubspot'], data) })
}
export const useUpdatePulseSource = () => useSourceMutation((v: { id: string; patch: Parameters<typeof updatePulseSource>[1] }) => updatePulseSource(v.id, v.patch))
export const useRemovePulseSource = () => useSourceMutation((id: string) => removePulseSource(id))
export const useCheckPulseSource = () => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => checkPulseSource(id),
    onSettled: () => void queryClient.invalidateQueries({ queryKey: ['pulse'] }),
  })
}

export const usePulseTopic = (id: string | undefined, origin?: SignalOrigin, enabled = true) => useQuery({ queryKey: ['pulse', 'topic', id, origin ?? 'any'], queryFn: () => getPulseTopic(id!, origin), enabled: !!id && enabled, retry: false })
export const useSuggestPulseQuestions = () => useMutation({ mutationFn: (v: { topicIds: string[]; method: string }) => suggestPulseQuestions(v.topicIds, v.method) })
export const useCreatePulseProject = () => {
  const queryClient = useQueryClient()
  return useMutation({ mutationFn: (body: Parameters<typeof createPulseProject>[0]) => createPulseProject(body), onSuccess: () => queryClient.invalidateQueries({ queryKey: ['projects'] }) })
}
/** Where a project came from, when it was started from Pulse topics (only asked for people who can see Pulse). */
export const usePulseOrigin = (projectId: string | undefined, enabled: boolean) => useQuery({ queryKey: ['pulse', 'origin', projectId], queryFn: () => getPulseOrigin(projectId!), enabled: enabled && !!projectId, retry: false })

// Harmonic is shared by a whole team, so what others changed shows when a page opens (no one-minute freshness). Every change to the draft or to a version returns the design system as it now is, which replaces the cached copy; versions and compare lists are refetched after a release.
export const useTimbreDemo = (enabled = true) => useQuery({ queryKey: ['timbre', 'demo'], queryFn: getTimbreDemo, enabled })
export const useSetTimbreDemo = () => {
  const queryClient = useQueryClient()
  return useMutation({ mutationFn: (enabled: boolean) => setTimbreDemo(enabled), onSuccess: () => queryClient.invalidateQueries() })
}
export const useTimbrePreview = (enabled = true) => useQuery({ queryKey: ['timbre', 'preview'], queryFn: getTimbrePreview, enabled })
export const useSetTimbrePreview = () => {
  const queryClient = useQueryClient()
  return useMutation({ mutationFn: (enabled: boolean) => setTimbrePreview(enabled), onSuccess: () => queryClient.invalidateQueries() })
}
export const useTimbreDesignSystem = (enabled = true) => useQuery({ queryKey: ['timbre', 'system'], queryFn: getTimbreDesignSystem, enabled, retry: false, staleTime: 0 })
function useTimbreSystemMutation<T>(fn: (input: T) => Promise<import('./client').TimbreDesignSystem>, alsoVersions = false) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: fn,
    onSuccess: (system) => {
      queryClient.setQueryData(['timbre', 'system'], system)
      // A draft edit can reopen or withdraw a waiting approval; asking or answering changes it.
      if ('approval' in system) queryClient.setQueryData(['timbre', 'approval'], { approval: system.approval })
      else queryClient.invalidateQueries({ queryKey: ['timbre', 'approval'] })
      queryClient.invalidateQueries({ queryKey: ['approvals-waiting'] })
      if (alsoVersions) {
        queryClient.invalidateQueries({ queryKey: ['timbre', 'versions'] })
        queryClient.invalidateQueries({ queryKey: ['timbre', 'compare'] })
      }
    },
  })
}
export const useSetTimbreItem = () => useTimbreSystemMutation((v: { id: string; value: string }) => setTimbreItem(v.id, v.value))
export const useSetTimbreItems = () => useTimbreSystemMutation((changes: Record<string, string>) => setTimbreItems(changes))
export const useClearTimbreItem = () => useTimbreSystemMutation((id: string) => clearTimbreItem(id))
export const useDiscardTimbreDraft = () => useTimbreSystemMutation(() => discardTimbreDraft())
export const useReleaseTimbre = () => useTimbreSystemMutation((note: string | null) => releaseTimbre(note), true)
export const useRestoreTimbreVersion = () => useTimbreSystemMutation((n: number) => restoreTimbreVersion(n), true)
export const useTimbreApproval = (enabled = true) => useQuery({ queryKey: ['timbre', 'approval'], queryFn: getTimbreApproval, enabled, retry: false, staleTime: 0 })
export const useAnswerTimbreApproval = () => useTimbreSystemMutation((a: TimbreAnswer) => answerTimbreApproval(a), true)
export const useWithdrawTimbreApproval = () => useTimbreSystemMutation(() => withdrawTimbreApproval(), true)
// What waits on me across every kind of item (the Approvals page and the bell's link). Refreshed every minute while a page shows it.
export const useApprovalsWaiting = (enabled = true) => useQuery({ queryKey: ['approvals-waiting'], queryFn: getApprovalsWaiting, enabled, retry: false, refetchInterval: 60_000 })
export const useApprovalSettings = (type: string, enabled = true) => useQuery({ queryKey: ['approval-settings', type], queryFn: () => getApprovalSettings(type), enabled, retry: false })
export const useSetStageReviewers = (type: string) => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (v: { stage: string; teamId: string | null; approvers: string[]; backups: string[] }) => setStageReviewers(type, v.stage, { teamId: v.teamId, approvers: v.approvers, backups: v.backups }),
    onSuccess: (settings) => {
      queryClient.setQueryData(['approval-settings', type], settings)
      queryClient.invalidateQueries({ queryKey: ['audit'] })
      queryClient.invalidateQueries({ queryKey: ['approvals-waiting'] })
    },
  })
}
// The release part of the home data, for the banner under every Harmonic title region: kept for half a minute, and refreshed at once when a release changes ('timbre', 'home' is invalidated).
export const useTimbreRelease = (enabled = true) => useQuery({ queryKey: ['timbre', 'home'], queryFn: getTimbreHome, enabled, retry: false, staleTime: 30_000, select: (d) => d.release })
export const useTimbreVersions = (enabled = true) => useQuery({ queryKey: ['timbre', 'versions'], queryFn: listTimbreVersions, enabled, retry: false, staleTime: 0 })
export const useTimbreCompare = (from: number, to: number | 'draft', enabled = true) => useQuery({ queryKey: ['timbre', 'compare', from, to], queryFn: () => compareTimbreVersions(from, to), enabled, retry: false })
export const useTimbrePrototypes = (filter: TimbreFilter, enabled = true) => useQuery({ queryKey: ['timbre', 'prototypes', filter], queryFn: () => listTimbrePrototypes(filter), enabled, retry: false, staleTime: 0, placeholderData: (prev) => prev })
export const useTimbrePrototype = (id: string | undefined, enabled = true) => useQuery({ queryKey: ['timbre', 'prototype', id], queryFn: () => getTimbrePrototype(id!), enabled: !!id && enabled, retry: false, staleTime: 0 })
export const useCreateTimbrePrototype = () => {
  const queryClient = useQueryClient()
  return useMutation({ mutationFn: (body: Partial<import('./client').TimbrePrototypeInput>) => createTimbrePrototype(body), onSuccess: () => queryClient.invalidateQueries({ queryKey: ['timbre'] }) })
}
export const useUpdateTimbrePrototype = () => {
  const queryClient = useQueryClient()
  return useMutation({ mutationFn: (v: { id: string; body: Partial<import('./client').TimbrePrototypeInput> }) => updateTimbrePrototype(v.id, v.body), onSuccess: () => queryClient.invalidateQueries({ queryKey: ['timbre'] }) })
}
export const useTimbreCheckImage = (id: string, checkId: string | undefined, enabled = true) => useQuery({ queryKey: ['timbre', 'check-image', id, checkId], queryFn: () => timbreCheckImage(id, checkId!), enabled: !!checkId && enabled, retry: false, staleTime: Infinity, gcTime: 600_000 })
// Kept by version id and refreshed when a check replaces it (the key carries when it was checked).
export const useWorkPicture = (versionId: string | undefined, has: boolean, checkedAt?: string) => useQuery({ queryKey: ['current-work', 'picture', versionId, checkedAt ?? ''], queryFn: () => workVersionPicture(versionId!), enabled: !!versionId && has, retry: false, staleTime: Infinity, gcTime: 600_000 })
export const useTimbreSources = (enabled = true) => useQuery({ queryKey: ['timbre', 'sources'], queryFn: listTimbreSources, enabled, retry: false, staleTime: 0 })
export const useTimbreImport = (id: string | undefined, enabled = true) => useQuery({ queryKey: ['timbre', 'import', id], queryFn: () => getTimbreImport(id!), enabled: !!id && enabled, retry: false, staleTime: 0 })
export const useTimbreGaps = (enabled = true) => useQuery({ queryKey: ['timbre', 'gaps'], queryFn: getTimbreGaps, enabled, retry: false })
export const useTimbreRules = (enabled = true) => useQuery({ queryKey: ['timbre', 'rules'], queryFn: getTimbreRules, enabled, retry: false })
const useTimbreWrite = <T,>(fn: (input: T) => Promise<unknown>) => {
  const queryClient = useQueryClient()
  return useMutation({ mutationFn: fn, onSuccess: () => queryClient.invalidateQueries({ queryKey: ['timbre'] }) })
}
export const useCreateTimbreRule = () => useTimbreWrite((body: import('./client').TimbreRuleInput) => createTimbreRule(body))
export const useUpdateTimbreRule = () => useTimbreWrite((v: { id: string; body: import('./client').TimbreRuleInput }) => updateTimbreRule(v.id, v.body))
export const useSetTimbreRuleFlag = () => useTimbreWrite((v: { rule: string; flag: import('./client').RuleFlag }) => setTimbreRuleFlag(v.rule, v.flag))
export const useTimbreRepos = () => useQuery({ queryKey: ['timbre', 'repos'], queryFn: listTimbreRepos, retry: false })
export const useCreateTimbreRepoToken = () => useTimbreWrite((v: { repo: string; system: 'carbon' | 'shadcn' | null }) => createTimbreRepoToken(v.repo, v.system))
export const useRevokeTimbreRepoToken = () => useTimbreWrite((id: string) => revokeTimbreRepoToken(id))
export const useRemoveRevokedTimbreRepoToken = () => useTimbreWrite((id: string) => removeRevokedTimbreRepoToken(id))
export const useTimbreRuns = () => useQuery({ queryKey: ['timbre', 'runs'], queryFn: listTimbreRuns, retry: false, staleTime: 0 })
export const useTimbreRun = (id: string | null) => useQuery({ queryKey: ['timbre', 'runs', id], queryFn: () => getTimbreRun(id!), enabled: !!id, retry: false })
export const useDeleteTimbreRule = () => useTimbreWrite((id: string) => deleteTimbreRule(id))
export const useAddTimbreStorybook = () => useTimbreWrite((body: { name: string; url: string }) => addTimbreStorybook(body))
export const useRemoveTimbreSource = () => useTimbreWrite((id: string) => removeTimbreSource(id))
export const useUploadTimbreImport = () => useTimbreWrite((file: unknown) => uploadTimbreImport(file))
export const useSubmitTimbreImport = () => useTimbreWrite((id: string) => submitTimbreImport(id))
export const useDryRunTimbreRule = () => useMutation({ mutationFn: (body: import('./client').TimbreRuleInput) => dryRunTimbreRule(body) })
export const useTimbreChecks = (id: string | undefined, enabled = true) => useQuery({ queryKey: ['timbre', 'checks', id], queryFn: () => listTimbreChecks(id!), enabled: !!id && enabled, retry: false, staleTime: 0 })
export const useCheckTimbrePrototype = () => {
  const queryClient = useQueryClient()
  return useMutation({ mutationKey: CHECK_KEY, mutationFn: (id: string) => checkTimbrePrototype(id), onSuccess: () => queryClient.invalidateQueries({ queryKey: ['timbre'] }) })
}
const CHECK_KEY = ['timbre-check'] as const
export const useMonitorPages = (enabled = true) => useQuery({ queryKey: ['timbre', 'monitor'], queryFn: listMonitorPages, enabled, retry: false, staleTime: 0 })
export const useMonitorPage = (id: string | null, enabled = true) => useQuery({ queryKey: ['timbre', 'monitor', id], queryFn: () => getMonitorPage(id!), enabled: enabled && !!id, retry: false, staleTime: 0 })
export const useSetMonitorDarkChecks = () => useTimbreWrite((enabled: boolean) => setMonitorDarkChecks(enabled))
export const useSetMonitorWeekly = () => useTimbreWrite((enabled: boolean) => setMonitorWeekly(enabled))
export const useAddMonitorPage = () => useTimbreWrite((body: Parameters<typeof addMonitorPage>[0]) => addMonitorPage(body))
export const useRemoveMonitorPage = () => useTimbreWrite((id: string) => removeMonitorPage(id))
export const useCheckMonitorPage = () => {
  const queryClient = useQueryClient()
  return useMutation({ mutationFn: (id: string) => checkMonitorPage(id), onSettled: () => queryClient.invalidateQueries({ queryKey: ['timbre', 'monitor'] }) })
}
/** The newest check of this prototype started in this tab, wherever it was started from (saving its link starts one): whether it is running, and why it failed. */
export const useTimbreCheckState = (id: string) =>
  useMutationState({ filters: { mutationKey: CHECK_KEY, predicate: (m) => m.state.variables === id }, select: (m) => ({ running: m.state.status === 'pending', error: m.state.error }) }).at(-1)
export const useDeleteTimbrePrototype = () => {
  const queryClient = useQueryClient()
  return useMutation({ mutationFn: (id: string) => deleteTimbrePrototype(id), onSuccess: () => queryClient.invalidateQueries({ queryKey: ['timbre'] }) })
}

// Current work. A version is opened through its own expiring link (an hour), made once and kept for most of that hour, never on every render.
export const useWorkDesign = (id: string | undefined, enabled = true) => useQuery({ queryKey: ['current-work', 'design', id], queryFn: () => getWorkDesign(id!), enabled: !!id && enabled, retry: false, staleTime: 0 })
export const useWorkDesigns = (f: import('./client').WorkFilter, enabled = true) => useQuery({ queryKey: ['current-work', 'list', f], queryFn: () => listWorkDesigns(f), enabled, retry: false, staleTime: 0, placeholderData: (prev) => prev })
export const useUpdateWorkDesign = () => {
  const queryClient = useQueryClient()
  return useMutation({ mutationFn: (v: { id: string; body: import('./client').WorkDesignChange }) => updateWorkDesign(v.id, v.body), onSuccess: () => queryClient.invalidateQueries({ queryKey: ['current-work'] }) })
}
// Slice 4: the rendered check of a version (slow: our browser opens it), and a person's own publish tokens for the publish command.
export const useCheckWorkVersion = () => {
  const queryClient = useQueryClient()
  return useMutation({ mutationFn: (versionId: string) => checkWorkVersion(versionId), onSuccess: () => queryClient.invalidateQueries({ queryKey: ['current-work', 'design'] }) })
}
// Slice 6: flag a version final (or not); the finals to choose a requirement's design from; and that choice in the Design step.
export const useWorkFinal = () => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (v: { versionId: string; final: boolean }) => (v.final ? markWorkFinal(v.versionId) : unmarkWorkFinal(v.versionId)),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['current-work'] }),
  })
}
// Slice 7: approvals change the design, the Approvals list, the bell and (a gallery approval) the gallery.
const workApprovalDone = (queryClient: ReturnType<typeof useQueryClient>) => {
  void queryClient.invalidateQueries({ queryKey: ['current-work'] })
  void queryClient.invalidateQueries({ queryKey: ['approvals-waiting'] })
  void queryClient.invalidateQueries({ queryKey: ['timbre', 'prototypes'] })
  void queryClient.invalidateQueries({ queryKey: ['timbre', 'home'] })
}
export const useWorkApproval = () => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (v: { versionId: string; kind: WorkApprovalKind; action: 'ask' | 'withdraw' | { outcome: 'approve' | 'request_changes' | 'reject'; reason?: string } }) =>
      v.action === 'ask' ? askWorkApproval(v.versionId, v.kind) : v.action === 'withdraw' ? withdrawWorkApproval(v.versionId, v.kind) : answerWorkApproval(v.versionId, v.kind, v.action),
    onSuccess: () => workApprovalDone(queryClient),
  })
}
export const useWorkStorage = (enabled = true) => useQuery({ queryKey: ['current-work', 'storage'], queryFn: getWorkStorage, enabled, retry: false, staleTime: 0 })
export const useWorkSettings = (enabled = true) => useQuery({ queryKey: ['current-work', 'settings'], queryFn: getWorkSettings, enabled, retry: false, staleTime: 0 })
export const useUpdateWorkSettings = () => {
  const queryClient = useQueryClient()
  return useMutation({ mutationFn: updateWorkSettings, onSuccess: () => queryClient.invalidateQueries({ queryKey: ['current-work'] }) })
}
export const useRecordWorkFigma = () => {
  const queryClient = useQueryClient()
  return useMutation({ mutationFn: (v: { versionId: string; url: string | null }) => recordWorkFigma(v.versionId, v.url), onSuccess: () => queryClient.invalidateQueries({ queryKey: ['current-work'] }) })
}
export const useMcpClients = (enabled = true) => useQuery({ queryKey: ['mcp', 'clients'], queryFn: listMcpClients, enabled, retry: false, staleTime: 0 })
export const useCreateMcpClient = () => {
  const queryClient = useQueryClient()
  return useMutation({ mutationFn: (label: string | null) => createMcpClient(label), onSuccess: () => queryClient.invalidateQueries({ queryKey: ['mcp'] }) })
}
export const useRevokeMcpClient = () => {
  const queryClient = useQueryClient()
  return useMutation({ mutationFn: (id: string) => revokeMcpClient(id), onSuccess: () => queryClient.invalidateQueries({ queryKey: ['mcp'] }) })
}
export const useMcpAuthorization = (clientId: string, redirectUri: string, enabled: boolean) => useQuery({ queryKey: ['mcp', 'authorize', clientId, redirectUri], queryFn: () => describeMcpAuthorization(clientId, redirectUri), enabled, retry: false })
export const useAnswerMcpAuthorization = () => useMutation({ mutationFn: answerMcpAuthorization })
export const useWorkLog = (filter: WorkLogFilter, enabled = true) => useQuery({ queryKey: ['current-work', 'log', filter], queryFn: () => getWorkLog(filter), enabled, retry: false, staleTime: 0, placeholderData: keepPreviousData })
export const useDeleteWorkDesign = () => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => deleteWorkDesign(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['current-work'] })
      void queryClient.invalidateQueries({ queryKey: ['trash'] })
      void queryClient.invalidateQueries({ queryKey: ['timbre'] })
    },
  })
}
export const useWorkVersion = (versionId: string | undefined) => useQuery({ queryKey: ['current-work', 'version', versionId], queryFn: () => getWorkVersion(versionId!), enabled: !!versionId, retry: false })
export const useWorkFinals = (enabled = true) => useQuery({ queryKey: ['current-work', 'finals'], queryFn: listWorkFinals, enabled, retry: false, staleTime: 0 })
export const useChooseDesignWork = (projectId: string) => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (v: { storyId: string; versionId: string | null }) => chooseDesignWork(v.storyId, v.versionId),
    onSuccess: (item) => {
      queryClient.setQueryData(['design', projectId], (d: Awaited<ReturnType<typeof getDesign>> | undefined) => (d ? { ...d, items: d.items.map((i) => (i.storyId === item.storyId ? item : i)) } : d))
      void queryClient.invalidateQueries({ queryKey: ['current-work'] })
    },
  })
}
export const useWorkPublishTokens = (enabled = true) => useQuery({ queryKey: ['current-work', 'publish-tokens'], queryFn: listWorkPublishTokens, enabled, retry: false })
export const useCreateWorkPublishToken = () => {
  const queryClient = useQueryClient()
  return useMutation({ mutationFn: (label: string | null) => createWorkPublishToken(label), onSuccess: () => queryClient.invalidateQueries({ queryKey: ['current-work', 'publish-tokens'] }) })
}
export const useRevokeWorkPublishToken = () => {
  const queryClient = useQueryClient()
  return useMutation({ mutationFn: (id: string) => revokeWorkPublishToken(id), onSuccess: () => queryClient.invalidateQueries({ queryKey: ['current-work', 'publish-tokens'] }) })
}
