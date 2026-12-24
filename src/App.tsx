import { Navigate, Route, Routes, useLocation, useParams } from 'react-router-dom'
import { AppShell } from './shell/AppShell'
import { TourProvider } from './tour/TourProvider'
import { PeekProvider } from './peek/PeekProvider'
import { AuthGate } from './auth/AuthGate'
import { ApprovalChain } from './pages/prototype-test/ApprovalChain'
import { SignInRoute } from './auth/SignInRoute'
import { AreasPage } from './pages/areas/AreasPage'
import { MembersEntry } from './pages/people/PeoplePage'
import { AccessPage } from './pages/settings/AccessPage'
import { AuditLogPage } from './pages/settings/AuditLogPage'
import { DataPage } from './pages/settings/DataPage'
import { TrashPage } from './pages/trash/TrashPage'
import { NotificationsPage } from './pages/settings/NotificationsPage'
import { UsageAndCostsPage } from './pages/settings/UsageAndCostsPage'
import { SetupPage } from './pages/setup/SetupPage'
import { SettingsGate } from './pages/settings/SettingsGate'
import { CustomersPage } from './pages/insights/CustomersPage'
import { CaseStudiesPage } from './pages/insights/CaseStudiesPage'
import { CaseStudyDetailPage } from './pages/insights/CaseStudyDetailPage'
import { InsightThemesPage } from './pages/insights/InsightThemesPage'
import { PlatformJourneyPage } from './pages/insights/PlatformJourneyPage'
import { DesignPage } from './pages/design/DesignPage'
import { MeasurePage } from './pages/measure/MeasurePage'
import { TopicsPage } from './pages/pulse/TopicsPage'
import { TopicDetailPage } from './pages/pulse/TopicDetailPage'
import { DesignSystemPage } from './pages/timbre/DesignSystemPage'
import { PatternsPage } from './pages/timbre/PatternsPage'
import { PatternDetailPage } from './pages/timbre/PatternDetailPage'
import { MyNotificationsPage } from './pages/notifications/MyNotificationsPage'
import { GalleryPage } from './pages/timbre/GalleryPage'
import { MonitoringPage } from './pages/timbre/MonitoringPage'
import { GapsPage } from './pages/timbre/GapsPage'
import { TimbreHome, WorkIndexRedirect } from './pages/timbre/TimbreHome'
import { RulesPage } from './pages/timbre/RulesPage'
import { ChecksPage } from './pages/timbre/ChecksPage'
import { ImportPage } from './pages/timbre/ImportPage'
import { PrototypeDetailPage } from './pages/timbre/PrototypeDetailPage'
import { WorkDesignPage } from './pages/timbre/WorkDesignPage'
import { WorkLogPage } from './pages/timbre/WorkManage'
import { ConnectAuthorizePage } from './pages/timbre/ConnectAuthorize'
import { WorkVersionRedirect } from './pages/timbre/WorkVersionRedirect'
import { WorkViewPage } from './pages/timbre/WorkViewPage'
import { WorkListPage } from './pages/timbre/WorkListPage'
import { AppsPage } from './pages/settings/AppsPage'
import { LaunchPage } from './pages/launch/LaunchPage'
import { LaunchByIdPage } from './pages/launch/LaunchByIdPage'
import { LaunchesPage } from './pages/launch/LaunchesPage'
import { MeasureOfProject } from './pages/measure/MeasureOfProject'
import { StoriesPage } from './pages/stories/StoriesPage'
import { Placeholder } from './pages/Placeholder'
import { ProjectsPage } from './pages/projects/ProjectsPage'
import { ParticipantsPage } from './pages/project/ParticipantsPage'
import { RequirementsEntryPage } from './pages/requirements/RequirementsEntryPage'
import { WriterPage } from './pages/requirements/WriterPage'
import { StoryboardPage } from './pages/storyboard/StoryboardPage'
import { PrioritiesPage } from './pages/themes/PrioritiesPage'
import { ThemesPage } from './pages/themes/ThemesPage'
import { TestPlanTabsPage } from './pages/project/TestPlanTabsPage'
import { TranscriptsPage } from './pages/transcripts/TranscriptsPage'
import { NewTestPlanPage } from './pages/testplan/NewTestPlanPage'

// Routes follow the prototype's handoff. Each placeholder is replaced by a real screen in its slice.
// The project step that used to be the Journey Map is the Storyboard; old addresses and bookmarks lead there.
// Case studies moved from Platform Insights to Resonance (2026-12-12): old links keep their project and grouping.
// Personas and Journeys moved to Resonance (2026-12-18); the old address keeps its query (a chosen workflow).
function OldJourney() {
  const { search } = useLocation()
  return <Navigate to={`/measure/journeys${search}`} replace />
}
function OldCaseStudies() {
  const { search } = useLocation()
  return <Navigate to={`/measure/case-studies${search}`} replace />
}

function JourneyRedirect() {
  const { projectId = '' } = useParams()
  return <Navigate to={`/projects/${projectId}/storyboard`} replace />
}

// The Task List is now the Test Plan's second tab.
function TasksRedirect() {
  const { projectId = '' } = useParams()
  return <Navigate to={`/projects/${projectId}/plan`} replace />
}

// An import's old address (/timbre/import/<id>) now lives under Settings, Apps; the step in the address goes with it.
function ImportRedirect() {
  const { id = '' } = useParams()
  const { search } = useLocation()
  return <Navigate to={`/settings/apps/import/${id}${search}`} replace />
}

export function App() {
  // TEMPORARY dev-only route for the prototype conversion test. Not to be committed.
  if (import.meta.env.DEV && window.location.pathname === '/prototype-test') return <ApprovalChain />
  return (
    <AuthGate>
    <Routes>
      <Route path="sign-in" element={<SignInRoute />} />
      {/* A design's full view has the tab to itself: no app header or menu around it. */}
      <Route path="timbre/work/:id/view" element={<WorkViewPage />} />
      <Route path="timbre/work/versions/:versionId/view" element={<WorkViewPage />} />
      <Route element={<TourProvider><PeekProvider><AppShell /></PeekProvider></TourProvider>}>
        <Route index element={<Navigate to="/insights/themes" replace />} />
        <Route path="projects" element={<ProjectsPage />} />
        <Route path="projects/new" element={<NewTestPlanPage />} />
        <Route path="projects/:projectId/plan/*" element={<TestPlanTabsPage />} />
        <Route path="projects/:projectId/participants" element={<ParticipantsPage />} />
        <Route path="projects/:projectId/tasks" element={<TasksRedirect />} />
        <Route path="projects/:projectId/transcripts" element={<TranscriptsPage />} />
        <Route path="projects/:projectId/themes" element={<ThemesPage />} />
        <Route path="projects/:projectId/storyboard" element={<StoryboardPage />} />
        <Route path="projects/:projectId/journey" element={<JourneyRedirect />} />
        <Route path="projects/:projectId/prio" element={<PrioritiesPage />} />
        <Route path="projects/:projectId/requirements" element={<RequirementsEntryPage />} />
        <Route path="projects/:projectId/requirements/:specId" element={<WriterPage />} />
        <Route path="requirements/:specId" element={<WriterPage />} />
        <Route path="projects/:projectId/design" element={<DesignPage />} />
        <Route path="projects/:projectId/stories" element={<StoriesPage />} />
        <Route path="projects/:projectId/launch" element={<LaunchPage />} />
        <Route path="launches" element={<LaunchesPage />} />
        <Route path="my-notifications" element={<MyNotificationsPage />} />
        <Route path="approvals" element={<Navigate to="/my-notifications" replace />} />
        <Route path="deleted" element={<TrashPage />} />
        <Route path="launches/:launchId" element={<LaunchByIdPage />} />
        <Route path="projects/:projectId/measure" element={<MeasureOfProject />} />
        <Route path="measure" element={<MeasurePage />} />
        <Route path="measure/case-studies" element={<CaseStudiesPage />} />
        <Route path="measure/case-studies/:kind/:id" element={<CaseStudyDetailPage />} />
        <Route path="pulse" element={<TopicsPage />} />
        <Route path="pulse/topics/:id" element={<TopicDetailPage />} />
        <Route path="pulse/signals" element={<Navigate to="/pulse?tab=all" replace />} />
        <Route path="timbre" element={<TimbreHome />} />
        <Route path="timbre/system" element={<DesignSystemPage />} />
        <Route path="timbre/patterns" element={<PatternsPage />} />
        <Route path="timbre/patterns/:id" element={<PatternDetailPage />} />
        <Route path="timbre/versions" element={<DesignSystemPage />} />
        <Route path="timbre/rules" element={<RulesPage />} />
        <Route path="timbre/checks" element={<ChecksPage />} />
        <Route path="timbre/sources" element={<Navigate to="/settings/apps?tab=timbre" replace />} />
        <Route path="timbre/import" element={<Navigate to="/settings/apps/import" replace />} />
        <Route path="timbre/import/:id" element={<ImportRedirect />} />
        <Route path="timbre/monitoring" element={<MonitoringPage />} />
        <Route path="timbre/gaps" element={<GapsPage />} />
        <Route path="timbre/gallery" element={<GalleryPage />} />
        <Route path="timbre/gallery/:id" element={<PrototypeDetailPage />} />
        <Route path="timbre/work" element={<WorkIndexRedirect />} />
        <Route path="timbre/work/log" element={<WorkLogPage />} />
        <Route path="connect/authorize" element={<ConnectAuthorizePage />} />
        <Route path="timbre/work/:id" element={<WorkDesignPage />} />
        <Route path="timbre/work/versions/:versionId" element={<WorkVersionRedirect />} />
        <Route path="projects/:projectId/:section" element={<Placeholder />} />
        <Route path="members" element={<Navigate to="/settings/access?tab=people" replace />} />
        <Route path="insights/themes" element={<InsightThemesPage />} />
        <Route path="measure/personas" element={<CustomersPage />} />
        <Route path="measure/journeys" element={<PlatformJourneyPage />} />
        <Route path="insights/personas" element={<Navigate to="/measure/personas" replace />} />
        <Route path="insights/customers" element={<Navigate to="/measure/personas" replace />} />
        <Route path="insights/case-studies" element={<OldCaseStudies />} />
        <Route path="insights/journey" element={<OldJourney />} />
        <Route path="insights/areas" element={<Navigate to="/settings/categories" replace />} />
        <Route path="notifications" element={<NotificationsPage standalone />} />
        <Route path="setup" element={<SetupPage />} />
        <Route path="settings" element={<SettingsGate />}>
          <Route index element={<Navigate to="/settings/categories" replace />} />
          <Route path="areas" element={<Navigate to="/settings/categories" replace />} />
          <Route path="categories" element={<AreasPage />} />
          <Route path="notifications" element={<NotificationsPage />} />
          <Route path="pulse" element={<Navigate to="/settings/apps" replace />} />
          <Route path="apps" element={<AppsPage />} />
          <Route path="apps/import" element={<ImportPage />} />
          <Route path="apps/import/:id" element={<ImportPage />} />
          <Route path="preview" element={<Navigate to="/settings/apps" replace />} />
          <Route path="usage" element={<UsageAndCostsPage />} />
          <Route path="status" element={<Navigate to="/settings/usage?tab=ai" replace />} />
          <Route path="teams" element={<Navigate to="/settings/access?tab=teams" replace />} />
          <Route path="access" element={<AccessPage />} />
          <Route path="members" element={<MembersEntry />} />
          <Route path="people" element={<Navigate to="/settings/access?tab=people" replace />} />
          <Route path="approvals" element={<Navigate to="/settings/access?tab=approvals" replace />} />
          <Route path="data" element={<DataPage />} />
          <Route path="audit" element={<AuditLogPage />} />
        </Route>
        <Route path="insights/onboarding" element={<Navigate to="/measure/journeys" replace />} />
        <Route path="insights/:section" element={<Placeholder />} />
        <Route path="*" element={<Placeholder title="Page not found" />} />
      </Route>
    </Routes>
    </AuthGate>
  )
}
