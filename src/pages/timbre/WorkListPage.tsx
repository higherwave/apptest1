import { useState } from 'react'
import { Button, InlineNotification, Search, Select, SelectItem, Table, TableBody, TableCell, TableContainer, TableHead, TableHeader, TableRow, Tag } from '@carbon/react'
import { Link, useSearchParams } from 'react-router-dom'
import { friendlyMessage, type WorkFilter } from '../../api/client'
import { useMe, useWorkDesigns } from '../../api/hooks'
import { SkeletonList, SkeletonRegion } from '../../components/Skeletons'
import { PatternsHeader } from './DesignSystemHeader'
import { TimbreNotFound } from './TimbreNotFound'
import { WORK_STATUS_LABEL, WORK_STATUS_TAG, WORK_STATUSES } from './workStatus'
import { PublishDialog } from './WorkPublish'
import { StorageLine } from './WorkManage'
import { HandoffSetting } from './WorkHandoff'
import { ConnectClaudeDialog } from './ConnectClaude'
import base from './Timbre.module.scss'
import styles from './CurrentWork.module.scss'

// Current work, slice 3 (the Current work tab of Patterns and prototypes): every design in progress, newest upload first. Search covers names,
// owners, tags and version notes; status, owner and tag narrow the list. Set-aside designs stay out of the working list until asked for. The
// filters live in the address, so a filtered view can be shared or reloaded. Designs arrive from Claude Code through the design-rules publish
// command; owners and editors make their own publish token here (slice 4).

const KEYS = ['q', 'status', 'owner', 'tag'] as const
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : '')

export function WorkListPage() {
  const me = useMe()
  const access = me.data?.timbre ?? null
  const on = !!access && !!me.data?.currentWork
  const [params, setParams] = useSearchParams()
  // The search box keeps its own text: the address follows each key, and a box driven only by the address can drop letters typed in between.
  const [text, setText] = useState(params.get('q') ?? '')
  const [publishing, setPublishing] = useState(false)
  const [connecting, setConnecting] = useState(false)
  const filter: WorkFilter = Object.fromEntries(KEYS.map((k) => [k, params.get(k) ?? undefined]))
  const list = useWorkDesigns(filter, on)
  const set = (k: (typeof KEYS)[number], v: string) => {
    const next = new URLSearchParams(params)
    if (v) next.set(k, v)
    else next.delete(k)
    setParams(next, { replace: true })
  }
  if (!me.data) return null
  if (!on) return <TimbreNotFound />
  const data = list.data
  const facets = data?.facets
  const filtered = KEYS.some((k) => params.get(k))
  const canEdit = access === 'owner' || access === 'edit'
  const showingAside = params.get('status') === 'set_aside' || params.get('status') === 'all'
  return (
    <div className={base.page}>
      <PatternsHeader />
      <div className={styles.listIntro}>
        <p className={base.intro}>Designs in progress, from the first exploration to the version the team settles on. Open one to switch between its versions, compare two side by side, or download it.</p>
        {canEdit && <Button kind="tertiary" size="md" data-testid="work-publish-open" onClick={() => setPublishing(true)}>Publish from Claude Code</Button>}
        {access === 'owner' && <Button kind="tertiary" size="md" data-testid="mcp-connect-open" onClick={() => setConnecting(true)}>Connect Claude</Button>}
        {access === 'owner' && <Button kind="ghost" size="md" as={Link} to="/timbre/work/log" data-testid="work-log-open">Log</Button>}
      </div>
      <StorageLine />
      {access === 'owner' && <HandoffSetting />}
      <div className={styles.listFilters}>
        <Search id="work-q" labelText="Search Current work" placeholder="Search names, owners, tags and notes" size="md" value={text} onChange={(e) => { setText(e.target.value); set('q', e.target.value) }} data-testid="work-q" />
        <Select id="work-status" labelText="Status" size="md" value={params.get('status') ?? ''} onChange={(e) => set('status', e.target.value)} data-testid="work-status">
          <SelectItem value="" text="Working list" />
          {WORK_STATUSES.map((s) => <SelectItem key={s} value={s} text={WORK_STATUS_LABEL[s]} />)}
          <SelectItem value="all" text="All, with set aside" />
        </Select>
        <Select id="work-owner" labelText="Owner" size="md" value={params.get('owner') ?? ''} onChange={(e) => set('owner', e.target.value)} data-testid="work-owner">
          <SelectItem value="" text="Anyone" />
          {(facets?.owners ?? []).map((o) => <SelectItem key={o.id} value={o.id} text={o.name} />)}
        </Select>
      </div>
      {!!facets?.tags.length && (
        <div className={base.tagRow} aria-label="Tags">
          {facets.tags.map((t) => <Tag key={t} type={params.get('tag') === t ? 'blue' : 'outline'} size="md" onClick={() => set('tag', params.get('tag') === t ? '' : t)} data-testid={`work-tag-${t}`}>{t}</Tag>)}
        </div>
      )}
      {list.isError && <InlineNotification hideCloseButton lowContrast kind="error" title="Could not load" subtitle={friendlyMessage(list.error)} />}
      {!data && !list.isError && <SkeletonRegion label="Loading Current work"><SkeletonList cards={0} rows={4} /></SkeletonRegion>}
      {data && data.designs.length === 0 && (
        <p className={base.empty} data-testid="work-empty">
          {filtered ? 'No design matches these filters.' : 'Nothing in progress yet. Designs appear here when Claude Code publishes them with the design-rules publish command.'}
        </p>
      )}
      {data && data.designs.length > 0 && (
        <TableContainer>
          <Table size="md" aria-label="Designs in progress" data-testid="work-table">
            <TableHead>
              <TableRow>
                <TableHeader>Design</TableHeader>
                <TableHeader>Status</TableHeader>
                <TableHeader>Owner</TableHeader>
                <TableHeader>Latest version</TableHeader>
                <TableHeader>Design system</TableHeader>
                <TableHeader>Tags</TableHeader>
              </TableRow>
            </TableHead>
            <TableBody>
              {data.designs.map((d) => (
                <TableRow key={d.id} data-testid={`work-design-${d.id}`}>
                  <TableCell>
                    <Link to={`/timbre/work/${d.id}`} className={styles.designLink}>{d.name}</Link>
                    {d.latestNote && <span className={styles.rowNote}>{d.latestNote}</span>}
                  </TableCell>
                  <TableCell><Tag type={WORK_STATUS_TAG[d.status]} size="sm">{WORK_STATUS_LABEL[d.status]}</Tag></TableCell>
                  <TableCell>{d.owner?.name ?? 'Nobody'}</TableCell>
                  <TableCell>
                    {d.latestVersion ? `Version ${d.latestVersion}, ${when(d.latestAt)}` : ''}
                    {d.finalVersion !== null && <span className={styles.rowNote}>{d.finalVersion === d.latestVersion ? 'Final' : `Version ${d.finalVersion} is final`}</span>}
                  </TableCell>
                  <TableCell>{d.harmonicVersion === null ? 'Not pinned' : `Version ${d.harmonicVersion}`}</TableCell>
                  <TableCell><span className={styles.rowTags}>{d.tags.map((t) => <Tag key={t} type="outline" size="sm">{t}</Tag>)}</span></TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
      )}
      {data && data.setAside > 0 && !showingAside && (
        <div>
          <Button kind="ghost" size="md" data-testid="work-show-aside" onClick={() => set('status', 'set_aside')}>
            Show {data.setAside === 1 ? 'the design' : `the ${data.setAside} designs`} set aside
          </Button>
        </div>
      )}
      {publishing && <PublishDialog onClose={() => setPublishing(false)} />}
      {connecting && <ConnectClaudeDialog onClose={() => setConnecting(false)} />}
    </div>
  )
}
