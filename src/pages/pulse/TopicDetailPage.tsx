import { addressedNote, confidenceLabel, disagreeNote, solvedNote, sourceLabel, sourceLines, timeToValueNote } from './addressed'
import { LifecycleStrip } from '../../components/LifecycleStrip'
import { useState } from 'react'
import { ArrowLeft } from '@carbon/icons-react'
import { Select, SelectItem, Tab, TabList, TabPanel, TabPanels, Tabs, Tag } from '@carbon/react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import type { PulseChannel } from '../../api/client'
import { useMe, usePulseTopic, usePulseTopics } from '../../api/hooks'
import { SkeletonCard, SkeletonQuotes, SkeletonRegion } from '../../components/Skeletons'
import { PeekLink } from '../../peek/PeekLink'
import { PageHero } from '../../shell/PageHero'
import { activeChannels, CHANNEL_LABEL, CHANNELS } from './channels'
import { PulseNotFound } from './PulseNotFound'
import { moneyFull, oppLine } from './money'
import styles from './TopicDetailPage.module.scss'

const plural = (n: number, one: string) => `${n} ${n === 1 ? one : one + 's'}`
const TREND = { new: 'New', rising: 'Rising', steady: 'Steady', fading: 'Fading' } as const

// One topic, for reference: the customer words behind it, who raised it, and why it ranks where it does. Starting a Signal Flow project is done from the list of topics, where the choice is made in context.
export function TopicDetailPage() {
  const { id } = useParams()
  const me = useMe()
  const topic = usePulseTopic(id)
  const all = usePulseTopics()
  const [channel, setChannel] = useState<'all' | PulseChannel>('all')
  // The two tabs (2026-12-24): the summary opens first; the customers' words are always one click away, however far down they used to sit. The tab is in the address.
  const [params, setParams] = useSearchParams()
  const tab = params.get('tab') === 'quotes' ? 'quotes' : 'summary'
  const chooseTab = (next: 'summary' | 'quotes') => {
    const to = new URLSearchParams(params)
    if (next === 'quotes') to.set('tab', 'quotes')
    else to.delete('tab')
    setParams(to, { replace: true })
  }

  if (!me.data) return null
  if (!me.data.features.pulse) return <PulseNotFound />
  if (topic.isError) return <PulseNotFound />
  const t = topic.data
  const quotes = t ? t.quotes.filter((q) => channel === 'all' || q.channel === channel) : []

  return (
    <div className={styles.page}>
      <PageHero title={t?.title ?? 'Topic'} description={t ? `${plural(t.signals, 'kept signal')} from ${plural(t.reach, 'account')}, heard in ${t.channelCount} of ${activeChannels(all.data?.topics ?? [t]).length} channels${t.arr !== null ? ` · ${moneyFull(t.arr)} ARR${t.arrUnmatched ? ` (${t.arrUnmatched} of ${t.arrMatched + t.arrUnmatched} accounts not found in Salesforce)` : ''}` : ''}` : 'Loading…'} glow="left" variant="wave">
        {t && (
          <Tag type="purple" size="md">
            Rank #{t.rank} · score {t.score}
          </Tag>
        )}
      </PageHero>

      <Link to="/pulse" className={styles.back} data-testid="topic-back">
        <ArrowLeft size={16} aria-hidden />
        All topics
      </Link>

      {!t && (
        <SkeletonRegion label="Loading the topic">
          <SkeletonCard lines={2} headingWidth="24%" />
          <SkeletonCard lines={3} headingWidth="28%" />
          <SkeletonQuotes count={3} />
        </SkeletonRegion>
      )}

      {t && (
        <Tabs selectedIndex={tab === 'quotes' ? 1 : 0} onChange={({ selectedIndex }) => chooseTab(selectedIndex === 1 ? 'quotes' : 'summary')}>
          <TabList aria-label="Topic views">
            <Tab data-testid="tab-summary">Topic summary</Tab>
            <Tab data-testid="tab-quotes">What customers said</Tab>
          </TabList>
          <TabPanels>
            <TabPanel className={styles.panel} data-testid="panel-summary">
          {t.inPlay && (
            <section className={styles.card} aria-label="What is at stake" data-testid="topic-in-play">
              <h2 className={styles.head}>What is at stake</h2>
              <p className={styles.note}>
                {t.inPlay.open.count > 0
                  ? `Mentioned in ${t.inPlay.open.count} open ${t.inPlay.open.count === 1 ? 'opportunity' : 'opportunities'} worth ${moneyFull(t.inPlay.open.amount)}${t.inPlay.open.closingSoon ? `, ${t.inPlay.open.closingSoon} closing within 90 days` : ''}.`
                  : 'Not mentioned in any open opportunity.'}
                {t.inPlay.lost.count > 0 && ` Also in ${t.inPlay.lost.count} ${t.inPlay.lost.count === 1 ? 'opportunity' : 'opportunities'} lost in the last 90 days, worth ${moneyFull(t.inPlay.lost.amount)}.`}
              </p>
              <p className={styles.note}>An estimate of what is riding on it, from the amounts on the opportunities whose notes raised it. It is not a forecast: a deal amount is not always annual revenue.</p>
            </section>
          )}

          <section className={styles.card} aria-label="In Signal Flow" data-testid="topic-links">
            <h2 className={styles.head}>In Signal Flow</h2>
            {t.researched.length > 0 ? (
              <p className={styles.note}>
                Signal Flow match:{' '}
                {t.researched.map((r, i) => (
                  <span key={r.id}>
                    {i > 0 && ', '}
                    <PeekLink target={{ kind: 'theme', id: r.id }} data-testid="researched-link">
                      {r.title}
                    </PeekLink>
                  </span>
                ))}
                . Check what was learned before asking again.
              </p>
            ) : (
              <p className={styles.note}>No Signal Flow match: no theme in Platform Insights covers this.</p>
            )}
            {t.addressed && (
              <>
                <p className={styles.note} data-testid="topic-addressed">
                  {addressedNote(t.addressed)}
                </p>
                {t.addressed.sources.length > 0 && (
                  <div className={styles.note} data-testid="topic-sources">
                    <p>
                      {confidenceLabel(t.addressed)}, by source:
                    </p>
                    <ul className={styles.sources}>
                      {sourceLines(t.addressed, sourceLabel).map((s) => (
                        <li key={s.channel} data-testid={`topic-source-${s.channel}`}>
                          {s.text}
                        </li>
                      ))}
                    </ul>
                    {t.addressed.disagree && <p data-testid="topic-sources-disagree">{disagreeNote}</p>}
                    {t.addressed.confidence === 'early' && <p data-testid="topic-time-to-value">{timeToValueNote}</p>}
                    {t.addressed.solved && <p data-testid="topic-solved">{solvedNote(t.addressed, sourceLabel)}</p>}
                  </div>
                )}
              </>
            )}
            {t.projects.length > 0 && (
              <p className={styles.note}>
                Projects started from it:{' '}
                {t.projects.map((p, i) => (
                  <span key={p.id}>
                    {i > 0 && ', '}
                    <PeekLink target={{ kind: 'project', id: p.id }} data-testid="project-link">
                      {p.name}
                    </PeekLink>
                  </span>
                ))}
                .
              </p>
            )}
          </section>

          {t.lifecycle.length > 0 && (
            <section className={styles.card} aria-label="Projects and launches" data-testid="topic-lifecycle">
              <h2 className={styles.head}>Projects and launches</h2>
              <p className={styles.note}>Every project linked to this topic, whether it was started from here or matched by the words it shares, and how far each has come. A launch stays here so signals that keep arriving are read against it.</p>
              <ul className={styles.list}>
                {t.lifecycle.map((e) => (
                  <li key={e.projectId} data-testid={`lifecycle-${e.projectId}`}>
                    <p className={styles.note}>
                      <PeekLink target={{ kind: 'project', id: e.projectId }}>{e.projectName}</PeekLink>
                      {e.origin === 'started_from' ? ' · started from this topic' : e.origin === 'added' ? ' · added by a person' : e.counts ? ' · matched by shared words' : ' · possibly related, not counted yet'}
                    </p>
                    <LifecycleStrip label={`Where ${e.projectName} is`} stage={e.stage} signals={t.signals} goOn={e.goOn} verdict={e.verdict} />
                  </li>
                ))}
              </ul>
            </section>
          )}

          <section className={styles.cols}>
            <div className={styles.card} data-testid="topic-accounts">
              <h2 className={styles.head}>Accounts</h2>
              {t.accounts.length ? (
                <ul className={styles.list}>
                  {t.accounts.map((a) => (
                    <li key={a.name}>
                      <span>{a.name}</span>
                      <span className={styles.muted}>
                        {a.arr !== null ? `${moneyFull(a.arr)} ARR · ` : ''}
                        {plural(a.signals, 'signal')}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className={styles.muted}>No account is named on these signals.</p>
              )}
            </div>
            <div className={styles.card} data-testid="topic-people">
              <h2 className={styles.head}>People who raised it</h2>
              {t.people.length ? (
                <ul className={styles.list}>
                  {t.people.map((p) => (
                    <li key={p.name}>
                      <span>{p.name}</span>
                      <span className={styles.muted}>{plural(p.signals, 'signal')}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className={styles.muted}>Nobody is named on these signals.</p>
              )}
              <p className={styles.note}>People and accounts here are possible research participants. Add them under Participants once the project exists.</p>
            </div>
            <div className={styles.card} data-testid="topic-why">
              <h2 className={styles.head}>Why it ranks here</h2>
              <p className={styles.muted}>Trend: {TREND[t.trend]}</p>
              <dl className={styles.sum}>
                {t.breakdown.map((b) => (
                  <div key={b.channel} className={styles.sumRow}>
                    <dt>{CHANNEL_LABEL[b.channel]}</dt>
                    <dd>
                      {b.count} × {b.weight} = {b.subtotal}
                    </dd>
                  </div>
                ))}
                <div className={styles.sumTotal}>
                  <dt>Score</dt>
                  <dd>{t.score}</dd>
                </div>
              </dl>
            </div>
          </section>
            </TabPanel>
            <TabPanel className={styles.panel} data-testid="panel-quotes">
          <section className={styles.quotes} aria-label="What customers said" data-testid="topic-quotes">
            <div className={styles.quotesHead}>
              <h2 className={styles.head}>What customers said ({quotes.length})</h2>
              <Select id="quote-channel" data-testid="quote-channel" labelText="Channel" size="sm" inline value={channel} onChange={(e) => setChannel(e.target.value as 'all' | PulseChannel)}>
                <SelectItem value="all" text="All channels" />
                {CHANNELS.filter((c) => t.channels[c.key]).map((c) => (
                  <SelectItem key={c.key} value={c.key} text={`${c.label} (${t.channels[c.key]})`} />
                ))}
              </Select>
            </div>
            <ul className={styles.quoteList}>
              {quotes.map((q) => (
                <li key={q.id} className={styles.quote} data-testid="quote">
                  <p className={styles.words}>“{q.body}”</p>
                  <p className={styles.meta}>
                    {[CHANNEL_LABEL[q.channel], q.sourceLabel, q.saidBy, q.account, q.occurredOn].filter(Boolean).join(' · ')}
                    {q.opportunity && <span data-testid="quote-opportunity"> · {oppLine(q.opportunity)}</span>}
                  </p>
                </li>
              ))}
            </ul>
          </section>
            </TabPanel>
          </TabPanels>
        </Tabs>
      )}
    </div>
  )
}
