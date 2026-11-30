import { InlineNotification, Tag } from '@carbon/react'
import { friendlyMessage } from '../../api/client'
import { useMe, useTimbreRules } from '../../api/hooks'
import { SkeletonCard, SkeletonRegion } from '../../components/Skeletons'
import { PageHero } from '../../shell/PageHero'
import { TimbreNotFound } from './TimbreNotFound'
import styles from './Timbre.module.scss'

// The core rules, read only: what every prototype is checked against, each with the reason it exists and how to fix a finding. Owners' own rules arrive in the next release.
export function RulesPage() {
  const me = useMe()
  const access = me.data?.timbre ?? null
  const rules = useTimbreRules(!!access)
  if (!me.data) return null
  if (!access) return <TimbreNotFound />
  const data = rules.data
  return (
    <div className={styles.page}>
      <PageHero title="Rules" description="What every prototype is checked against. These core rules are the same for every team and cannot be switched off. Each says why it exists and how to fix a finding." variant="wave" />
      {rules.isError && <InlineNotification hideCloseButton lowContrast kind="error" title="Could not load" subtitle={friendlyMessage(rules.error)} />}
      {!data && !rules.isError && <SkeletonRegion label="Loading the rules"><SkeletonCard lines={3} /><SkeletonCard lines={3} /></SkeletonRegion>}
      {data && (
        <section aria-label="Core rules" className={styles.group}>
          <h3 className={styles.groupTitle}>Core rules, version {data.pack}</h3>
          <p className={styles.itemText}>They help find problems that matter for accessibility and consistency. Passing them is evidence, never a claim that a page is compliant.</p>
          <ul className={styles.rules} data-testid="timbre-rules">
            {data.rules.map((r) => (
              <li key={r.id} className={styles.item} data-testid={`rule-${r.id}`}>
                <div>
                  <div className={styles.itemHead}>
                    <h4 className={styles.itemName}>{r.title}</h4>
                    <Tag type={r.severity === 'error' ? 'red' : 'warm-gray'} size="sm">{r.severity === 'error' ? 'Error' : 'Warning'}</Tag>
                  </div>
                  <p className={styles.itemText}><strong>Why:</strong> {r.reason}</p>
                  <p className={styles.itemText}><strong>To fix:</strong> {r.fix}</p>
                </div>
                <p className={styles.itemText}>Applies to: {r.appliesTo}</p>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}
