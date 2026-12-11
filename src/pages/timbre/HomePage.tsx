import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { Button, ClickableTile, InlineNotification, Search, Tag } from '@carbon/react'
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom'
import { friendlyMessage, type TimbreHome, type TimbreSearchResult } from '../../api/client'
import { useMe, useTimbreHome, useTimbreSearch } from '../../api/hooks'
import { SkeletonCard, SkeletonRegion } from '../../components/Skeletons'
import { ago } from '../../resume/recent'
import { PrototypeThumb } from './PrototypeThumb'
import { scoreTag } from './scoreTag'
import { STATUS_LABEL } from './statusLabels'
import { TimbreNotFound, TimbreOff } from './TimbreNotFound'
import { STARTER_PATTERNS } from '@higherwave/design-rules'
import styles from './Home.module.scss'

// Harmonic's home (2026-12-11, from David's "Harmonic Launchpad"): a search over everything in Harmonic, with jobs to start from; where the design system's
// release stands; the newest prototypes; the page patterns; and what happened lately. Each app's pages are its own: this is Harmonic's first page, while
// Platform Insights stays the page everyone lands on after signing in.
//
// Links made before Home existed (/timbre?item=..., ?slot=..., ?panel=approval in an approval email) meant the design system: they go on to it.
const DESIGN_SYSTEM_PARAMS = ['item', 'slot', 'pattern', 'panel', 'tab', 'group', 'component', 'system', 'state']

const JOBS = ['Find and compare', 'Understand', 'Decide and approve', 'Create and edit']
const KIND_LABEL: Record<TimbreSearchResult['kind'], string> = { slot: 'Slots', pattern: 'Page patterns', token: 'Tokens', prototype: 'Prototypes', rule: 'Rules' }
const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
const when = (iso: string) => {
  const t = ago(new Date(iso).getTime())
  return t.charAt(0).toUpperCase() + t.slice(1)
}
const isColor = (v: string) => /^#[0-9a-f]{3,8}$/i.test(v)
const list = (names: string[]) => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`)

function Swatch({ value }: { value: string }) {
  return (
    <svg className={styles.swatch} viewBox="0 0 24 24" aria-hidden focusable="false">
      <rect x="0.5" y="0.5" width="23" height="23" rx="5" fill={value} stroke="currentColor" strokeOpacity="0.4" />
    </svg>
  )
}

function Value({ v }: { v: string }) {
  return <span className={styles.value}>{isColor(v) && <Swatch value={v} />}{v}</span>
}

function Changes({ release }: { release: TimbreHome['release'] }) {
  if (!release.changes.length) return null
  return (
    <ul className={styles.changes} aria-label="What changed" data-testid="home-changes">
      {release.changes.map((c) => (
        <li key={c.id}>
          <span>{c.name}</span>
          <span className={styles.change}><Value v={c.from} /><span className={styles.to}>to</span><Value v={c.to} /></span>
        </li>
      ))}
    </ul>
  )
}

// Where the release stands. The strong panel is kept for an approval waiting on this person; every other state is a quiet card.
function ReleaseCard({ release, canEdit }: { release: TimbreHome['release']; canEdit: boolean }) {
  const navigate = useNavigate()
  const more = release.changeCount > release.changes.length ? `All ${release.changeCount} changes` : null
  const a = release.approval
  if (a) {
    const approved = a.stages.filter((s) => s.state === 'approved').map((s) => s.name)
    const yours = a.stages.filter((s) => s.yours).map((s) => s.name)
    const others = a.stages.filter((s) => s.state === 'open' && !s.yours).map((s) => s.name)
    const where = [
      approved.length ? `${list(approved)} ${approved.length === 1 ? 'has' : 'have'} approved.` : '',
      yours.length ? `${list(yours)} ${yours.length === 1 ? 'is' : 'are'} waiting on you.` : '',
      others.length ? `Waiting on ${list(others)}.` : '',
    ].filter(Boolean).join(' ')
    const mine = release.state === 'waiting_on_you'
    return (
      <section className={styles.release} data-strong={mine} aria-labelledby="home-release" data-testid="home-release" data-state={release.state}>
        <p className={styles.eyebrow}>Design system, {a.title.toLowerCase()}</p>
        <h2 id="home-release" className={styles.releaseTitle}>{mine ? `${a.title} needs your approval` : `${a.title} is waiting for approval`}</h2>
        <p className={styles.releaseText}>{a.askedBy ? `${a.askedBy} asked ${ago(new Date(a.askedAt).getTime())}.` : `Asked ${ago(new Date(a.askedAt).getTime())}.`} {where}</p>
        <Changes release={release} />
        <div className={styles.releaseActions}>
          {mine ? <Button kind="primary" size="md" className={styles.onStrong} data-testid="home-review" onClick={() => navigate('/timbre/system?panel=approval')}>Review {a.title.toLowerCase()}</Button> : <Link to="/timbre/system?panel=approval">See the approval</Link>}
          {more && <Link to="/timbre/system?panel=approval">{more}</Link>}
        </div>
      </section>
    )
  }
  const latest = release.latest
  if (release.state === 'draft') {
    return (
      <section className={styles.release} aria-labelledby="home-release" data-testid="home-release" data-state="draft">
        <p className={styles.eyebrow}>{latest ? `Design system, version ${latest.number} is in use` : 'Design system, nothing released yet'}</p>
        <h2 id="home-release" className={styles.releaseTitle}>{release.changeCount === 1 ? '1 change is not released yet' : `${release.changeCount} changes are not released yet`}</h2>
        <p className={styles.releaseText}>They are saved in the draft. Nothing in use changes until a version is approved.</p>
        <Changes release={release} />
        <div className={styles.releaseActions}>
          {canEdit ? <Button kind="primary" size="md" data-testid="home-open-draft" onClick={() => navigate('/timbre/system')}>Open the draft</Button> : <Link to="/timbre/system">See the draft</Link>}
          {latest && <Link to="/timbre/versions">Version history</Link>}
        </div>
      </section>
    )
  }
  if (latest) {
    return (
      <section className={styles.release} aria-labelledby="home-release" data-testid="home-release" data-state="latest">
        <p className={styles.eyebrow}>Design system, latest release</p>
        <h2 id="home-release" className={styles.releaseTitle}>Version {latest.number}</h2>
        <p className={styles.releaseText}>Released {day(latest.publishedAt)}{latest.publishedBy ? ` by ${latest.publishedBy}` : ''}.{latest.note ? ` ${latest.note}` : ''}</p>
        <Changes release={release} />
        <div className={styles.releaseActions}>
          {more && <Link to="/timbre/versions">{more}</Link>}
          <Link to="/timbre/versions">Version history</Link>
        </div>
      </section>
    )
  }
  return (
    <section className={styles.release} aria-labelledby="home-release" data-testid="home-release" data-state="none">
      <p className={styles.eyebrow}>Design system</p>
      <h2 id="home-release" className={styles.releaseTitle}>Nothing is released yet</h2>
      <p className={styles.releaseText}>The design system starts as the core release. Make it your own, then ask for version 1 to be approved.</p>
      <div className={styles.releaseActions}><Link to="/timbre/system">Open the design system</Link></div>
    </section>
  )
}

// One search over Harmonic. The results are a list of links under the box: Down moves into them, Up and Down move between them, Escape closes them and
// returns to the box. How many were found is announced as the words change.
function HomeSearch() {
  const [text, setText] = useState('')
  const [q, setQ] = useState('')
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLInputElement>(null)
  // Escape closes the list and puts focus back in the box: that focus must not open the list again.
  const closing = useRef(false)
  const search = useTimbreSearch(q)
  useEffect(() => {
    const t = setTimeout(() => setQ(text.trim()), 200)
    return () => clearTimeout(t)
  }, [text])
  useEffect(() => {
    const key = (e: globalThis.KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); input.current?.focus(); setOpen(true) }
    }
    const away = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false) }
    window.addEventListener('keydown', key)
    document.addEventListener('mousedown', away)
    return () => { window.removeEventListener('keydown', key); document.removeEventListener('mousedown', away) }
  }, [])
  const results = search.data?.results ?? []
  const shown = open && !!text.trim()
  const links = () => [...(box.current?.querySelectorAll<HTMLAnchorElement>('[data-result]') ?? [])]
  const move = (e: KeyboardEvent<HTMLElement>) => {
    const all = links()
    const at = all.indexOf(document.activeElement as HTMLAnchorElement)
    if (e.key === 'ArrowDown') { e.preventDefault(); all[Math.min(at + 1, all.length - 1)]?.focus() }
    else if (e.key === 'ArrowUp') { e.preventDefault(); if (at <= 0) input.current?.focus(); else all[at - 1]?.focus() }
    else if (e.key === 'Escape') { e.preventDefault(); setOpen(false); closing.current = true; input.current?.focus(); closing.current = false }
  }
  const pick = (job: string) => { setText(job); setQ(job); setOpen(true); input.current?.focus() }
  const groups = (Object.keys(KIND_LABEL) as TimbreSearchResult['kind'][]).map((k) => ({ kind: k, items: results.filter((r) => r.kind === k) })).filter((g) => g.items.length)
  const settled = !search.isFetching && q === text.trim()
  return (
    <>
      <div className={styles.searchWrap} ref={box} onKeyDown={move}>
        <Search
          id="home-search"
          ref={input}
          size="lg"
          labelText="Search Harmonic"
          placeholder="Search tokens, slots, patterns, prototypes and rules"
          value={text}
          autoComplete="off"
          aria-controls="home-results"
          aria-expanded={shown}
          onFocus={() => { if (!closing.current) setOpen(true) }}
          onChange={(e) => { setText(e.target.value); setOpen(true) }}
          onClear={() => { setText(''); setQ('') }}
          data-testid="home-search"
        />
        <p className={styles.srOnly} aria-live="polite">{shown && settled ? (results.length ? `${results.length} found. Press Down to go through them.` : 'Nothing found.') : ''}</p>
        {shown && (
          <div id="home-results" className={styles.results} data-testid="home-results">
            {search.isError && <p className={styles.resultEmpty}>{friendlyMessage(search.error)}</p>}
            {!search.isError && settled && !results.length && <p className={styles.resultEmpty} data-testid="home-no-results">Nothing matches. Try a job, such as “compare”, or a token name.</p>}
            {groups.map((g) => (
              <div key={g.kind}>
                <h2 className={styles.resultGroup}>{KIND_LABEL[g.kind]}</h2>
                <ul className={styles.resultList}>
                  {g.items.map((r) => (
                    <li key={`${r.kind}:${r.id}`}>
                      <Link to={r.to} className={styles.result} data-result data-testid={`home-result-${r.kind}-${r.id}`} onClick={() => setOpen(false)}>
                        <span className={styles.resultName}>{r.name}</span>
                        <span className={styles.resultDetail}>{r.detail}</span>
                        {r.value && <Value v={r.value} />}
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        )}
      </div>
      <div className={styles.jobs} role="group" aria-labelledby="home-jobs">
        <span id="home-jobs" className={styles.jobsLabel}>Start from a job:</span>
        {JOBS.map((j) => <Button key={j} kind="tertiary" size="sm" className={styles.job} data-testid={`home-job-${j.toLowerCase().replace(/ /g, '-')}`} onClick={() => pick(j)}>{j}</Button>)}
      </div>
    </>
  )
}

// A small drawing of each page pattern's layout, so the card shows what kind of page it is. Decorative: the card's title names it.
function PatternSketch({ id }: { id: string }) {
  if (id === 'monitor-performance') {
    return (
      <span className={styles.sketch} aria-hidden="true">
        <span className={styles.sketchFigures}><span /><span /><span /><span /></span>
        <svg className={styles.sketchLine} viewBox="0 0 200 50" preserveAspectRatio="none" focusable="false"><path d="M0 42 40 34 80 37 120 20 160 23 200 8" /></svg>
      </span>
    )
  }
  return (
    <span className={styles.sketch} aria-hidden="true">
      <span className={styles.sketchList}><span className={styles.sketchRail} /><span className={styles.sketchRows}><span /><span /><span /><span /></span><span className={styles.sketchRail} /></span>
    </span>
  )
}

export function HomePage() {
  const me = useMe()
  const access = me.data?.timbre ?? null
  const { search } = useLocation()
  const navigate = useNavigate()
  const home = useTimbreHome(!!access)
  if (!me.data) return null
  const params = new URLSearchParams(search)
  if (DESIGN_SYSTEM_PARAMS.some((k) => params.has(k))) return <Navigate to={`/timbre/system${search}`} replace />
  if (!access) return me.data.role === 'owner' && me.data.via !== 'anonymous' ? <TimbreOff /> : <TimbreNotFound />
  const canEdit = access === 'owner' || access === 'edit'
  const data = home.data
  return (
    <div className={styles.home} data-testid="timbre-home">
      <section className={styles.hero} aria-labelledby="home-title">
        <h1 id="home-title" className={styles.title}>What are you building?</h1>
        <HomeSearch />
      </section>
      {home.isError && <InlineNotification hideCloseButton lowContrast kind="error" title="Could not load" subtitle={friendlyMessage(home.error)} />}
      {!data && !home.isError && <SkeletonRegion label="Loading Harmonic"><SkeletonCard lines={4} /><SkeletonCard lines={3} /></SkeletonRegion>}
      {data && (
        <div className={styles.grid}>
          <div className={styles.lead}>
            <ReleaseCard release={data.release} canEdit={canEdit} />
            <section className={styles.column} aria-labelledby="home-activity">
              <h2 id="home-activity" className={styles.columnTitle}>Activity</h2>
              {data.activity.length ? (
                <ul className={styles.activity} data-testid="home-activity">
                  {data.activity.map((a) => (
                    <li key={a.id}>
                      {a.to ? <Link to={a.to} className={styles.activityLink}>{a.text}</Link> : <span>{a.text}</span>}
                      <time dateTime={a.at} className={styles.when}>{when(a.at)}</time>
                    </li>
                  ))}
                </ul>
              ) : <p className={styles.empty}>Nothing has happened in Harmonic yet.</p>}
            </section>
          </div>
          <section className={styles.column} aria-labelledby="home-prototypes">
            <div className={styles.columnHead}><h2 id="home-prototypes" className={styles.columnTitle}>Recent prototypes</h2><Link to="/timbre/gallery">All prototypes</Link></div>
            {data.prototypes.length ? data.prototypes.map((p) => (
              <ClickableTile key={p.id} href={`/timbre/gallery/${p.id}`} className={styles.tile} data-testid={`home-prototype-${p.id}`} onClick={(e) => { e.preventDefault(); navigate(`/timbre/gallery/${p.id}`) }}>
                <PrototypeThumb p={p} className={styles.homeThumb} />
                <span className={styles.tileText}>
                  <span className={styles.flags}>
                    {p.check && <Tag type={scoreTag(p.check.score)} size="sm">Score {p.check.score}</Tag>}
                    <Tag type="gray" size="sm">{STATUS_LABEL[p.status]}</Tag>
                  </span>
                  <span className={styles.tileTitle}>{p.title}</span>
                  <span className={styles.tileMeta}>{[p.ownerName, p.check ? `checked ${ago(new Date(p.check.checkedAt).getTime())}` : `added ${ago(new Date(p.createdAt).getTime())}`].filter(Boolean).join(', ')}</span>
                </span>
              </ClickableTile>
            )) : <p className={styles.empty}>{canEdit ? <>No prototypes yet. <Link to="/timbre/gallery">Add one in the gallery</Link>.</> : 'No prototypes yet.'}</p>}
          </section>
          <section className={styles.column} aria-labelledby="home-patterns">
            <div className={styles.columnHead}><h2 id="home-patterns" className={styles.columnTitle}>Page patterns</h2><Link to="/timbre/patterns">All patterns</Link></div>
            {STARTER_PATTERNS.map((p) => (
              <ClickableTile key={p.id} href={`/timbre/patterns?pattern=${p.id}`} className={styles.tile} data-testid={`home-pattern-${p.id}`} onClick={(e) => { e.preventDefault(); navigate(`/timbre/patterns?pattern=${p.id}`) }}>
                <span className={styles.sketchFrame}><PatternSketch id={p.id} /></span>
                <span className={styles.tileText}>
                  <span className={styles.tileTitle}>{p.title}</span>
                  <span className={styles.tileMeta}>{p.job}</span>
                </span>
              </ClickableTile>
            ))}
          </section>
        </div>
      )}
    </div>
  )
}
