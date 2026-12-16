import { ApprovalsPage } from '../approvals/ApprovalsPage'
import { DesignSystemApprovals } from '../approvals/DesignSystemApprovals'
import { useMe } from '../../api/hooks'
import { PeoplePage } from '../people/PeoplePage'
import { TeamsPage } from '../teams/TeamsPage'
import { SettingsTabs } from './SettingsTabs'
import styles from './SettingsSection.module.scss'
import { T } from '../../../shared/terms.mjs'

// Settings, User Access: who is in the workspace (People), how they are grouped (Teams) and who approves each launch step (Approvals), and, while Harmonic is
// on, each stage of a design system version. Owners only.
export function AccessPage() {
  const me = useMe()
  return (
    <div className={styles.page}>
      <SettingsTabs
        tabs={[
          { key: 'people', label: 'People', testId: 'tab-people', content: <PeoplePage /> },
          { key: 'teams', label: 'Teams', testId: 'tab-teams', content: <TeamsPage /> },
          { key: 'approvals', label: `${T.Approvals}`, testId: 'tab-approvals', content: <>{<ApprovalsPage />}{me.data?.timbre && <><DesignSystemApprovals /><DesignSystemApprovals type="design_rule_mode" />{me.data?.currentWork && <><DesignSystemApprovals type="work_production" /><DesignSystemApprovals type="work_gallery" /></>}</>}</> },
        ]}
      />
    </div>
  )
}
