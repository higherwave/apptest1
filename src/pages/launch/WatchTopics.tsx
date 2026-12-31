import { Button, Dropdown, InlineNotification, Tag } from '@carbon/react'
import { useState } from 'react'
import { friendlyMessage, type TopicLinks } from '../../api/client'
import { useSetTopicLink, useTopicLinks } from '../../api/hooks'
import { LifecycleStrip } from '../../components/LifecycleStrip'
import { reasonText } from '../project/topicCard'
import styles from './WatchTopics.module.scss'
import { EmptyNote } from '../../components/EmptyState'
import { LoadingSkeleton } from '../../components/Skeletons'

type Link = TopicLinks['links'][number]
type Choice = TopicLinks['available'][number]

const originLabel = (l: Link) => (l.origin === 'started_from' ? 'Started from this topic' : l.origin === 'added' ? 'Added by a person' : l.counts ? 'Matched, counts' : 'Suggested, needs your confirmation')
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

// The Pulse topics this release is about: the ones the project was started from, ones a person adds, and suggestions the system finds by the words they share.
// What customers say about them is read automatically once the launch has its go (see "What customers are saying"). A person can confirm or remove any of them until then.
export function WatchTopics({ projectId, canEdit, launched, goOn, verdict }: { projectId: string; canEdit: boolean; launched: boolean; goOn: string | null; verdict: string | null }) {
  const q = useTopicLinks(projectId)
  const set = useSetTopicLink(projectId)
  const [adding, setAdding] = useState<Choice | null>(null)
  const [error, setError] = useState<string | undefined>()
  if (q.isPending) return <LoadingSkeleton label="Loading" shape="panel" rows={2} />
  const data = q.data
  // Nothing to show when Pulse is off, or has no topics for this project and none to add.
  if (q.isError || !data || (data.links.length === 0 && data.available.length === 0)) return null
  // Links stay open after the go (automatic matching, slice 5): a link made then is marked, and counts only when a person makes or confirms it.
  const editable = canEdit
  const change = async (topicId: string, state: 'confirmed' | 'removed') => {
    setError(undefined)
    try {
      await set.mutateAsync({ topicId, state })
      setAdding(null)
    } catch (err) {
      setError(friendlyMessage(err))
    }
  }
  return (
    <section className={styles.section} aria-labelledby="topics-heading" data-testid="watch-topics">
      <p className={styles.group}>Customer signals</p>
      <h2 id="topics-heading" className={styles.heading}>The customer signals we will watch</h2>
      <p className={styles.meta}>
        {data.locked
          ? 'The launch has its go. Changing the topics here changes what is watched from now on; a topic linked now is marked as added after launch and counts once a person confirms it.'
          : 'What customers say about these topics is read automatically after the final go. Suggestions are found automatically. A strong match counts at once; a weaker one waits for you. You can change this until the go.'}
      </p>
      <LifecycleStrip label="Where this release is" stage={launched ? 'launched' : 'launch'} signals={data.links.filter((l) => l.counts).reduce((a, l) => a + l.signals, 0)} goOn={goOn} verdict={verdict} />
      {data.links.length === 0 && <EmptyNote testId="watch-topics-empty">No topic is linked yet.</EmptyNote>}
      {data.links.length > 0 && (
        <ul className={styles.list} aria-label="Topics">
          {data.links.map((l) => (
            <li key={l.id} className={styles.row} data-testid={`watch-topic-${l.topicId}`} data-counts={l.counts}>
              <div className={styles.what}>
                <p className={styles.title}>{l.title}</p>
                <p className={styles.meta}>{plural(l.signals, 'signal', 'signals')} · {originLabel(l)}{reasonText(l) ? ` · ${reasonText(l)}` : ''}</p>
              </div>
              <span className={styles.tags}>
                <Tag size="sm" type={l.counts ? 'green' : 'outline'}>{l.counts ? 'Watched' : 'Not watched yet'}</Tag>
                {l.afterLaunch && <Tag size="sm" type="outline">Added after launch</Tag>}
              </span>
              {editable && (
                <span className={styles.actions}>
                  {l.state === 'suggested' && !l.counts && (
                    <Button kind="tertiary" size="sm" data-testid={`topic-confirm-${l.topicId}`} disabled={set.isPending} onClick={() => void change(l.topicId, 'confirmed')}>Confirm<span className={styles.srOnly}> {l.title}</span></Button>
                  )}
                  <Button kind="ghost" size="sm" data-testid={`topic-remove-${l.topicId}`} disabled={set.isPending} onClick={() => void change(l.topicId, 'removed')}>Remove<span className={styles.srOnly}> {l.title}</span></Button>
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
      {editable && data.available.length > 0 && (
        <div className={styles.add}>
          <Dropdown id="topic-add" className={styles.pick} size="md" titleText="Add a topic" label="Choose a topic" items={data.available} itemToString={(t: Choice | null) => (t ? `${t.title} (${plural(t.signals, 'signal', 'signals')})` : '')} selectedItem={adding} onChange={({ selectedItem }: { selectedItem?: Choice | null }) => setAdding(selectedItem ?? null)} />
          <Button kind="tertiary" size="md" data-testid="topic-add-button" disabled={!adding || set.isPending} onClick={() => adding && void change(adding.id, 'confirmed')}>Add</Button>
        </div>
      )}
      {error && <InlineNotification kind="error" lowContrast hideCloseButton title="Not saved" subtitle={error} data-testid="watch-topics-error" />}
    </section>
  )
}
