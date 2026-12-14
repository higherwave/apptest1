import { Button, Dropdown, InlineNotification, Tag } from '@carbon/react'
import { useState } from 'react'
import { friendlyMessage, type TopicLinks } from '../../api/client'
import { useSetTopicLink, useTopicLinks } from '../../api/hooks'
import styles from './CustomerTopics.module.scss'
import { knowsMore, projectStatus, readingTag, readingText, reasonText, splitLinks } from './topicCard'
import { PeekLink } from '../../peek/PeekLink'

type Link = TopicLinks['links'][number]
type Choice = TopicLinks['available'][number]
type Known = TopicLinks['known'][number]

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`
const madeBy = (l: Link) => (l.origin === 'started_from' ? 'Started from this topic' : l.origin === 'added' ? 'Added by a person' : l.state === 'confirmed' ? 'Confirmed by a person' : 'Matched automatically')

// The Pulse topics a project is about, on its Test Plan, so the people running it see what customers are already saying, whether or not it was started from Pulse.
// Links are found automatically; a strong one counts at once, and a weaker one is a question ("Is this the same problem?") for an owner or editor, who is wearing the
// product manager's hat. Readers see the same list without the buttons. Nothing shows when Pulse is off for the caller.
export function CustomerTopics({ projectId, canEdit }: { projectId: string; canEdit: boolean }) {
  const q = useTopicLinks(projectId)
  const set = useSetTopicLink(projectId)
  const [adding, setAdding] = useState<Choice | null>(null)
  const [error, setError] = useState<string | undefined>()
  const data = q.data
  if (q.isPending || q.isError || !data || (data.links.length === 0 && data.available.length === 0)) return null
  // Links stay open after the launch's go (slice 5): a link made then is marked, and counts only when a person makes or confirms it.
  const editable = canEdit
  const { linked, questions, more } = splitLinks(data.links)
  const change = async (topicId: string, state: 'confirmed' | 'removed') => {
    setError(undefined)
    try {
      await set.mutateAsync({ topicId, state })
      setAdding(null)
    } catch (err) {
      setError(friendlyMessage(err))
    }
  }
  const known = new Map(data.known.map((k) => [k.topicId, k]))
  // What we already know (slice 6): who raised it, other projects on it and how they went, and themes that already cover it, so research does not start from nothing.
  const knownLine = (l: Link) => {
    const k: Known | undefined = known.get(l.topicId)
    if (!knowsMore(k)) return null
    return (
      <div className={styles.known} data-testid={`customer-topic-known-${l.topicId}`}>
        <p className={styles.knownTitle}>What we already know</p>
        <ul className={styles.knownList}>
          {k!.accounts > 0 && <li>Raised by {plural(k!.accounts, 'account', 'accounts')}</li>}
          {k!.projects.length > 0 && (
            <li>
              Also worked on in{' '}
              {k!.projects.map((p, i) => (
                <span key={p.id}>
                  {i > 0 ? ', ' : ''}
                  <PeekLink target={{ kind: 'project', id: p.id }} data-testid="known-project">{p.name}</PeekLink> ({projectStatus(p)})
                </span>
              ))}
            </li>
          )}
          {k!.themes.length > 0 && (
            <li>
              Already researched in{' '}
              {k!.themes.map((t, i) => (
                <span key={t.id}>
                  {i > 0 ? ', ' : ''}
                  <PeekLink target={{ kind: 'theme', id: t.id }} data-testid="known-theme">{t.title}</PeekLink>
                </span>
              ))}
            </li>
          )}
        </ul>
      </div>
    )
  }
  const title = (l: Link) => (
    <PeekLink target={{ kind: 'topic', id: l.topicId }} className={styles.topicTitle} data-testid="customer-topic-title">
      {l.title}
    </PeekLink>
  )
  return (
    <section className={styles.section} aria-labelledby="customer-topics-heading" data-testid="customer-topics">
      <h2 id="customer-topics-heading" className={styles.heading}>Customer topics</h2>
      <p className={styles.meta}>
        {data.locked
          ? 'The launch has its go and customers are listened to on the linked topics. A topic linked from now on is marked as added after launch.'
          : 'What customers are raising in Pulse that this project is about, found automatically. Linked topics are what customers are listened to on after launch.'}
      </p>
      {linked.length === 0 && questions.length === 0 && <p className={styles.empty} data-testid="customer-topics-empty">No customer topic matches this project yet.</p>}
      {linked.length > 0 && (
        <ul className={styles.list} aria-label="Linked topics">
          {linked.map((l) => (
            <li key={l.id} className={styles.row} data-testid={`customer-topic-${l.topicId}`}>
              <div className={styles.what}>
                {title(l)}
                <p className={styles.meta}>
                  {plural(l.signals, 'signal', 'signals')} · {madeBy(l)}
                  {reasonText(l) ? ` · ${reasonText(l)}` : ''}
                </p>
                {knownLine(l)}
              </div>
              {(() => {
                // The topic's verdict now, the same one Pulse shows (the shared verdict), when a launch is watching it.
                const r = known.get(l.topicId)?.reading
                return r ? (
                  <Tag size="sm" type={readingTag(r)} data-testid={`customer-topic-reading-${l.topicId}`} data-direction={r.direction}>
                    {readingText(r)}
                  </Tag>
                ) : null
              })()}
              <Tag size="sm" type="green">Linked</Tag>
              {l.afterLaunch && <Tag size="sm" type="outline" data-testid={`customer-topic-late-${l.topicId}`}>Added after launch</Tag>}
              {editable && (
                <Button kind="ghost" size="sm" data-testid={`customer-topic-remove-${l.topicId}`} disabled={set.isPending} onClick={() => void change(l.topicId, 'removed')}>
                  Remove<span className={styles.srOnly}> {l.title}</span>
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      {questions.length > 0 && (
        <div className={styles.ask} data-testid="customer-topic-questions">
          <h3 className={styles.subheading}>Is this the same problem?</h3>
          <p className={styles.meta}>{editable ? 'These might be what this project is about. Yes links the topic; no removes it for good.' : 'These might be what this project is about. An owner or editor decides.'}</p>
          <ul className={styles.list} aria-label="Possible topics">
            {questions.map((l) => (
              <li key={l.id} className={styles.row} data-testid={`customer-topic-question-${l.topicId}`}>
                <div className={styles.what}>
                  {title(l)}
                  <p className={styles.meta}>
                    {plural(l.signals, 'signal', 'signals')}
                    {reasonText(l) ? ` · ${reasonText(l)}` : ''}
                  </p>
                  {knownLine(l)}
                </div>
                {editable && (
                  <span className={styles.actions}>
                    <Button kind="tertiary" size="sm" data-testid={`customer-topic-yes-${l.topicId}`} disabled={set.isPending} onClick={() => void change(l.topicId, 'confirmed')}>
                      Yes<span className={styles.srOnly}>, {l.title} is the same problem</span>
                    </Button>
                    <Button kind="ghost" size="sm" data-testid={`customer-topic-no-${l.topicId}`} disabled={set.isPending} onClick={() => void change(l.topicId, 'removed')}>
                      No<span className={styles.srOnly}>, {l.title} is a different problem</span>
                    </Button>
                  </span>
                )}
              </li>
            ))}
          </ul>
          {more > 0 && <p className={styles.meta}>{plural(more, 'more possible topic waits', 'more possible topics wait')} until these are answered.</p>}
        </div>
      )}
      {editable && data.available.length > 0 && (
        <div className={styles.add}>
          <Dropdown
            id="customer-topic-add"
            className={styles.pick}
            size="md"
            titleText="Add a topic"
            label="Choose a topic"
            items={data.available}
            itemToString={(t: Choice | null) => (t ? `${t.title} (${plural(t.signals, 'signal', 'signals')})` : '')}
            selectedItem={adding}
            onChange={({ selectedItem }: { selectedItem?: Choice | null }) => setAdding(selectedItem ?? null)}
          />
          <Button kind="tertiary" size="md" data-testid="customer-topic-add" disabled={!adding || set.isPending} onClick={() => adding && void change(adding.id, 'confirmed')}>
            Add
          </Button>
        </div>
      )}
      {error && <InlineNotification kind="error" lowContrast hideCloseButton title="Not saved" subtitle={error} data-testid="customer-topics-error" />}
    </section>
  )
}
