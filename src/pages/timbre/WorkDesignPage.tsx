import { useState, type ReactNode } from 'react'
import { Button, Dropdown, InlineNotification, Table, TableBody, TableCell, TableContainer, TableHead, TableHeader, TableRow, Tag } from '@carbon/react'
import { ChevronLeft, Download, Launch } from '@carbon/icons-react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { downloadWorkVersion, friendlyMessage, type WorkDesign, type WorkVersion } from '../../api/client'
import { useMe, useWorkDesign } from '../../api/hooks'
import { SkeletonCard, SkeletonRegion } from '../../components/Skeletons'
import { TimbreNotFound } from './TimbreNotFound'
import { pinNotice } from './workPin'
import { WorkDetailsForm } from './WorkDetailsForm'
import { CheckTag, DataFlagsNotice, VersionChecks } from './WorkChecks'
import { ApprovalError, WorkApprovals } from './WorkApprovals'
import { FinalButton, FinalError, FinalTag, RequirementsLine } from './WorkFinal'
import { WorkCopyLink } from './WorkCopyLink'
import { WorkPicture } from './WorkPicture'
import { DeleteDesign } from './WorkManage'
import { HandoffButton, HandoffLine } from './WorkHandoff'
import { FigmaButton, FigmaLine } from './WorkFigma'
import { checkLine } from './workCheckText'
import { WORK_STATUS_LABEL, WORK_STATUS_TAG } from './workStatus'
import base from './Timbre.module.scss'
import styles from './CurrentWork.module.scss'

// Current work, slice 2: one design and its versions, laid out like a prototype's page (2026-12-17): title and three actions, three cards (this
// version, sign-off, where it is used), the picture, the checks, then the versions. A version switcher, a side-by-side compare of two versions, each version's pinned design
// system version with a warning when a newer one is released, in review or in the draft, the version history, and (owners and editors) a zip
// download. A version is shown here as the picture its check kept, and runs only in the full view (WorkViewPage.tsx), one click away; Copy link
// gives the lasting addresses (WorkCopyLink.tsx). An older version says that a newer one exists. Slice 3 added the status, owner and tags,
// Change details, and the list it returns to. Slice 4 added the checks: the personal-data warning, the score in the header, and the Checks
// section with its findings. Slice 6 added final (WorkFinal.tsx) and the requirements a version is the design of.

const when = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })
const label = (v: WorkVersion) => `Version ${v.number}`
// A choice made in the versions list changes what is shown at the top of the page.
const toTop = () => window.scrollTo({ top: 0 })
const card = (id: string, title: string, body: ReactNode) => (
  <section className={base.protoCard} aria-labelledby={id} data-testid={id}>
    <h2 id={id} className={base.protoCardTitle}>{title}</h2>
    {body}
  </section>
)

function PinLine({ design, version }: { design: WorkDesign; version: WorkVersion }) {
  const notice = pinNotice(version.harmonicVersion, design.designSystem)
  if (!notice) return null
  return <InlineNotification hideCloseButton lowContrast kind={notice.kind} title={notice.title} subtitle={notice.text} data-testid={`work-pin-${version.number}`} />
}

export function WorkDesignPage() {
  const { id } = useParams()
  const me = useMe()
  const access = me.data?.timbre ?? null
  const design = useWorkDesign(id, !!access)
  const [params, setParams] = useSearchParams()
  const [downloadError, setDownloadError] = useState<string | null>(null)
  const [downloading, setDownloading] = useState(false)
  const [editing, setEditing] = useState(false)
  const [finalError, setFinalError] = useState<string | null>(null)
  const [approvalError, setApprovalError] = useState<string | null>(null)
  if (!me.data) return null
  if (!access || !me.data.currentWork || design.isError) return <TimbreNotFound />
  const d = design.data
  const canEdit = access === 'owner' || access === 'edit'
  // The version shown (?v=), the newest by default; and the one beside it while comparing (?compare=).
  const pick = (n: string | null) => (n && d ? d.versions.find((v) => String(v.number) === n) : undefined)
  const shown = pick(params.get('v')) ?? d?.versions[0]
  const other = pick(params.get('compare'))
  const comparing = !!other && !!shown && other.id !== shown.id
  const set = (next: Record<string, string | null>) => {
    const p = new URLSearchParams(params)
    for (const [k, v] of Object.entries(next)) if (v === null) p.delete(k); else p.set(k, v)
    setParams(p, { replace: true })
  }
  const startCompare = () => {
    if (!d || !shown) return
    const previous = d.versions.find((v) => v.number < shown.number) ?? d.versions.find((v) => v.id !== shown.id)
    if (previous) set({ compare: String(previous.number) })
  }
  const switcher = (id: string, title: string, value: WorkVersion, onPick: (v: WorkVersion) => void) => (
    <Dropdown
      id={id}
      titleText={title}
      hideLabel
      label={label(value)}
      size="md"
      items={d!.versions}
      itemToString={(v) => (v ? `${label(v)}, ${when(v.createdAt)}` : '')}
      selectedItem={value}
      onChange={({ selectedItem }) => selectedItem && onPick(selectedItem)}
    />
  )
  const download = async (v: WorkVersion) => {
    setDownloadError(null)
    setDownloading(true)
    try {
      await downloadWorkVersion(v.id)
    } catch (err) {
      setDownloadError(friendlyMessage(err))
    } finally {
      setDownloading(false)
    }
  }
  return (
    <div className={base.page}>
      <div><Link to="/timbre/work" className={base.protoBack} data-testid="work-back"><ChevronLeft size={20} aria-hidden />Current work</Link></div>
      {!d && <SkeletonRegion label="Loading the design"><SkeletonCard lines={4} /></SkeletonRegion>}
      {d && shown && (
        <>
          <header className={base.protoHead}>
            <div className={base.protoHeadText}>
              <h1 className={base.protoTitle}>{d.name}</h1>
              <p className={base.protoSummary} data-testid="work-note">{shown.note ?? `${label(shown)} has no note.`}</p>
            </div>
            <div className={base.protoBar}>
              <div className={base.protoMeta} data-testid="work-meta">
                <Tag type={WORK_STATUS_TAG[d.status]} size="sm" data-testid="work-status-tag">{WORK_STATUS_LABEL[d.status]}</Tag>
                <FinalTag version={shown} />
                <span>Owner: {d.owner?.name ?? 'nobody'}</span>
                {d.tags.map((t) => <Tag key={t} type="outline" size="sm">{t}</Tag>)}
              </div>
              <div className={base.actions}>
                {canEdit && <Button kind="tertiary" size="md" data-testid="work-edit" onClick={() => setEditing(true)}>Change details</Button>}
                {!comparing && <WorkCopyLink designId={d.id} versionId={shown.id} number={shown.number} />}
                <Button kind="primary" size="md" renderIcon={Launch} as={Link} to={shown.number === d.versions[0].number ? `/timbre/work/${d.id}/view` : `/timbre/work/versions/${shown.id}/view`} target="_blank" data-testid="work-open">
                  Open in a new tab<span className="cds--visually-hidden"> ({label(shown)})</span>
                </Button>
              </div>
            </div>
          </header>
          {downloadError && <InlineNotification lowContrast kind="error" title="Not downloaded" subtitle={downloadError} onCloseButtonClick={() => setDownloadError(null)} />}
          <FinalError message={finalError} onClose={() => setFinalError(null)} />
          <ApprovalError message={approvalError} onClose={() => setApprovalError(null)} />
          {!comparing && shown.number < d.versions[0].number && (
            <div className={styles.viewNotice} data-testid="work-superseded">
              <InlineNotification hideCloseButton lowContrast kind="warning" title="This is not the latest version" subtitle={`You are looking at version ${shown.number}; version ${d.versions[0].number} is newer.`} />
              <Button kind="tertiary" size="md" onClick={() => set({ v: null })}>Show the latest</Button>
            </div>
          )}
          {!comparing && <PinLine design={d} version={shown} />}
          {!comparing && <DataFlagsNotice version={shown} />}
          {!comparing && (
            <div className={base.protoCards}>
              {card('work-card-version', 'This version', (
                <>
                  <p className={base.protoText}>Version {shown.number} of {d.versions.length}</p>
                  <p className={base.protoEmpty}>Uploaded {when(shown.createdAt)}{shown.uploadedBy ? ` by ${shown.uploadedBy}` : ''}</p>
                  <div className={styles.cardTags}>
                    <Tag type={shown.harmonicVersion === null ? 'gray' : 'blue'} size="sm">{shown.harmonicVersion === null ? 'Not pinned' : `Design system version ${shown.harmonicVersion}`}</Tag>
                    <CheckTag version={shown} />
                  </div>
                  {shown.source && <p className={base.protoEmpty} data-testid="work-source-tag">Source: {shown.source.fileCount} {shown.source.fileCount === 1 ? 'file' : 'files'}, in the download</p>}
                </>
              ))}
              {card('work-card-signoff', 'Sign-off', (
                <>
                  <p className={base.protoText}>{shown.final ? 'Final' : 'Not final'}</p>
                  {canEdit && <div><FinalButton key={shown.id} version={shown} onError={setFinalError} /></div>}
                  {!shown.final && !shown.approvals.production && !shown.approvals.gallery && <p className={base.protoEmpty}>Mark a version final to send it for production or gallery approval.</p>}
                  <WorkApprovals version={shown} canEdit={canEdit} focus={params.get('panel') === 'production' || params.get('panel') === 'gallery' ? (params.get('panel') as 'production' | 'gallery') : null} onError={setApprovalError} />
                </>
              ))}
              {card('work-card-used', "Where it's used", (
                <>
                  {shown.requirements.length + shown.hiddenRequirements > 0 ? <RequirementsLine version={shown} /> : <p className={base.protoEmpty}>No requirement uses this version yet.</p>}
                  <HandoffLine version={shown} />
                  <FigmaLine version={shown} />
                  <div className={base.actions}>
                    {canEdit && shown.final && <HandoffButton key={shown.id} version={shown} />}
                    {canEdit && shown.final && <FigmaButton key={`figma-${shown.id}`} design={d} version={shown} />}
                    {canEdit && <Button kind="tertiary" size="sm" renderIcon={Download} disabled={downloading} data-testid="work-download" onClick={() => download(shown)}>{downloading ? 'Preparing…' : 'Download'}</Button>}
                    {shown.slackThread && <Button kind="ghost" size="sm" renderIcon={Launch} href={shown.slackThread} target="_blank" rel="noreferrer" data-testid="work-slack-thread">Comments in Slack</Button>}
                  </div>
                </>
              ))}
            </div>
          )}
          {comparing && other ? (
            <div className={styles.compare} data-testid="work-compare-view">
              {[{ v: other, key: 'compare', id: 'work-left' }, { v: shown, key: 'v', id: 'work-right' }].map((side) => (
                <section key={side.key} className={styles.side} aria-label={label(side.v)}>
                  <div className={styles.sideHead}>
                    {switcher(side.id, side.key === 'v' ? 'Version on the right' : 'Version on the left', side.v, (v) => set({ [side.key]: String(v.number) }))}
                    <Tag type={side.v.harmonicVersion === null ? 'gray' : 'blue'} size="sm">{side.v.harmonicVersion === null ? 'Not pinned' : `Design system version ${side.v.harmonicVersion}`}</Tag>
                  </div>
                  <PinLine design={d} version={side.v} />
                  <DataFlagsNotice version={side.v} />
                  <div className={styles.pictureScroll}><WorkPicture versionId={side.v.id} has={side.v.picture} checkedAt={side.v.check?.checkedAt} className={styles.picture} alt={`${d.name}, ${label(side.v)}`} /></div>
                  <div><Button kind="ghost" size="md" renderIcon={Launch} as={Link} to={`/timbre/work/versions/${side.v.id}/view`} target="_blank">Open {label(side.v).toLowerCase()} in a new tab</Button></div>
                </section>
              ))}
            </div>
          ) : (
            <>
              <WorkPicture versionId={shown.id} has={shown.picture} checkedAt={shown.check?.checkedAt} className={styles.picture} alt={`${d.name}, ${label(shown)}`} />
              <VersionChecks key={shown.id} version={shown} canEdit={canEdit} />
            </>
          )}
          <section className={styles.history} aria-labelledby="work-history">
            <div className={styles.checksHead}>
              <h2 id="work-history" className={base.groupTitle}>Versions</h2>
              <div className={styles.historyTools}>
                {!comparing && <div className={styles.switcher}>{switcher('work-version', 'Version', shown, (v) => set({ v: String(v.number) }))}</div>}
                {d.versions.length > 1 && (comparing
                  ? <Button kind="tertiary" size="md" data-testid="work-compare-stop" onClick={() => set({ compare: null })}>Stop comparing</Button>
                  : <Button kind="tertiary" size="md" data-testid="work-compare" onClick={() => { startCompare(); toTop() }}>Compare versions</Button>)}
              </div>
            </div>
            <TableContainer>
              <Table size="md" aria-labelledby="work-history" data-testid="work-history-table">
                <TableHead>
                  <TableRow>
                    <TableHeader>Version</TableHeader>
                    <TableHeader>Uploaded</TableHeader>
                    <TableHeader>Design system</TableHeader>
                    <TableHeader>Check</TableHeader>
                    <TableHeader>Note</TableHeader>
                    <TableHeader><span className="cds--visually-hidden">Actions</span></TableHeader>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {d.versions.map((v) => (
                    <TableRow key={v.id} data-testid={`work-row-${v.number}`}>
                      <TableCell>{label(v)}{v.final ? ', final' : ''}{v.id === shown.id ? ' (shown)' : ''}</TableCell>
                      <TableCell>{when(v.createdAt)}{v.uploadedBy ? `, ${v.uploadedBy}` : ''}</TableCell>
                      <TableCell>{v.harmonicVersion === null ? 'Not pinned' : `Version ${v.harmonicVersion}`}</TableCell>
                      <TableCell>{checkLine(v.check)}{v.dataFlags?.length ? '. May hold real data' : ''}</TableCell>
                      <TableCell>{v.note ?? ''}</TableCell>
                      <TableCell>
                        {v.id !== shown.id && <Button kind="ghost" size="sm" onClick={() => { set({ v: String(v.number), compare: null }); toTop() }}>View<span className="cds--visually-hidden"> {label(v)}</span></Button>}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableContainer>
          </section>
          {access === 'owner' && !comparing && <div><DeleteDesign design={d} /></div>}
        </>
      )}
      {d && editing && <WorkDetailsForm design={d} meId={me.data.userId} onClose={() => setEditing(false)} />}
    </div>
  )
}
