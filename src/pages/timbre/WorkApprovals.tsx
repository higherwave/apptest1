import { useRef, useState, useEffect, type ReactNode } from 'react'
import { Button, InlineNotification, Modal, Tag, TextArea } from '@carbon/react'
import { Link } from 'react-router-dom'
import { friendlyMessage, type WorkApproval, type WorkApprovalKind, type WorkVersion } from '../../api/client'
import { useWorkApproval } from '../../api/hooks'
import { T } from '../../../shared/terms.mjs'
import base from './Timbre.module.scss'
import styles from './CurrentWork.module.scss'

// Current work, slice 7 (David, 2026-12-16): production approval and gallery approval of a final version, asked for and answered here on the design's
// page, so a team using Harmonic without Signal Flow has everything it needs. Two independent questions: "approved for this release?" (product) and
// "should it become a team-wide pattern?" (design leadership; an approval adds the design to the Prototype gallery, pointing at this version).

const KINDS: { kind: WorkApprovalKind; title: string; question: string; ask: string }[] = [
  { kind: 'production', title: 'Production approval', question: 'Is this design approved for this release?', ask: 'Send for production approval' },
  { kind: 'gallery', title: 'Gallery approval', question: 'Should this become a team-wide, reusable pattern? Approving adds it to the Prototype gallery.', ask: 'Send for gallery approval' },
]
const TAG: Record<string, { label: string; type: 'green' | 'red' | 'magenta' | 'blue' | 'gray' }> = {
  open: { label: 'Waiting', type: 'blue' },
  approved: { label: 'Approved', type: 'green' },
  changes_requested: { label: 'Changes requested', type: 'magenta' },
  rejected: { label: 'Rejected', type: 'red' },
  unassigned: { label: `No ${T.approver}`, type: 'gray' },
}
const ANSWERS = [
  { outcome: 'approve', label: 'Approve', kind: 'primary' },
  { outcome: 'request_changes', label: 'Request changes', kind: 'tertiary' },
  { outcome: 'reject', label: 'Reject', kind: 'danger--tertiary' },
] as const
const when = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
const names = (xs: string[]) => (xs.length ? xs.join(', ') : 'nobody')

function Standing({ a }: { a: WorkApproval }) {
  const state = a.status === 'withdrawn' ? { label: 'Withdrawn', type: 'gray' as const } : (TAG[a.status === 'open' ? a.state : a.status] ?? TAG.open)
  return <Tag type={state.type} size="sm">{state.label}</Tag>
}

/** The two approvals of the shown version. `focus` scrolls to one (the link in an email or the Approvals page: ?panel=production|gallery). */
export function WorkApprovals({ version, canEdit, focus, onError, beside }: { version: WorkVersion; canEdit: boolean; focus: WorkApprovalKind | null; onError: (message: string | null) => void; beside?: ReactNode }) {
  const act = useWorkApproval()
  const [answering, setAnswering] = useState<{ kind: WorkApprovalKind; outcome: (typeof ANSWERS)[number]['outcome'] } | null>(null)
  const [reason, setReason] = useState('')
  const [withdrawing, setWithdrawing] = useState<WorkApprovalKind | null>(null)
  const focused = useRef<HTMLElement>(null)
  useEffect(() => {
    if (focus && focused.current) focused.current.scrollIntoView({ block: 'start' })
  }, [focus, version.id])

  const run = async (kind: WorkApprovalKind, action: Parameters<typeof act.mutateAsync>[0]['action']) => {
    onError(null)
    try {
      await act.mutateAsync({ versionId: version.id, kind, action })
      return true
    } catch (err) {
      onError(friendlyMessage(err))
      return false
    }
  }
  const mine = answering ? KINDS.find((k) => k.kind === answering.kind)! : null
  const needsReason = answering?.outcome !== 'approve'

  if (!version.final && !version.approvals.production && !version.approvals.gallery) return null
  return (
    <section className={styles.approvals} aria-label={T.Approvals} data-testid="work-approvals">
      {KINDS.map((k) => {
        const a = version.approvals[k.kind]
        const open = a?.status === 'open'
        const canAsk = canEdit && version.final && (!a || a.status !== 'open') && a?.status !== 'approved'
        // Gallery approval is asked for from the page's menu; its section appears once there is a request.
        if (!a && (k.kind === 'gallery' || !canAsk)) return null
        return (
          <section key={k.kind} ref={focus === k.kind ? focused : undefined} className={styles.approvalCard} aria-label={k.title} data-testid={`work-approval-${k.kind}`}>
            <div className={styles.approvalHead}>
              <h3 className={styles.approvalTitle}>{k.title}</h3>
              {a && <Standing a={a} />}
              {k.kind === 'gallery' && version.galleryEntry && <Link to={`/timbre/gallery/${version.galleryEntry}`} data-testid="work-gallery-entry">In the Prototype gallery</Link>}
            </div>
            {!a && <p className={base.protoEmpty}>{k.question}</p>}
            {a && (
              <p className={styles.muted}>
                {a.askedBy ?? 'Someone'} asked on {when(a.askedAt)}. {open ? `${T.Approvers}: ${names(a.approvers)}${a.backups.length ? `. ${T.Backups}: ${names(a.backups)}` : ''}.` : a.closedAt ? `Closed ${when(a.closedAt)}.` : ''}
              </p>
            )}
            {a && a.answers.length > 0 && (
              <ul className={styles.approvalAnswers} data-testid={`work-approval-${k.kind}-answers`}>
                {a.answers.map((x, i) => <li key={i}>{x.by}: {x.answer}{x.reason && `, “${x.reason}”`} <span className={styles.muted}>{when(x.at)}</span></li>)}
              </ul>
            )}
            <div className={styles.approvalActions}>
              {canAsk && <Button kind={a ? 'tertiary' : 'secondary'} size="sm" disabled={act.isPending} data-testid={`work-ask-${k.kind}`} onClick={() => void run(k.kind, 'ask')}>{a && a.status !== 'open' ? `Ask again for ${k.title.toLowerCase()}` : k.ask}</Button>}
              {open && a.canAnswer && ANSWERS.map((x) => (
                <Button key={x.outcome} kind={x.kind} size="sm" data-testid={`work-answer-${k.kind}-${x.outcome}`} onClick={() => { setReason(''); setAnswering({ kind: k.kind, outcome: x.outcome }) }}>{x.label}</Button>
              ))}
              {open && a.canWithdraw && <Button kind="ghost" size="sm" data-testid={`work-withdraw-${k.kind}`} onClick={() => setWithdrawing(k.kind)}>Withdraw</Button>}
              {k.kind === 'production' && beside}
            </div>
          </section>
        )
      })}
      <Modal
        open={!!answering}
        size="sm"
        modalHeading={answering && mine ? `${ANSWERS.find((x) => x.outcome === answering.outcome)?.label}: ${mine.title.toLowerCase()}` : ''}
        modalLabel={`Version ${version.number}`}
        primaryButtonText={act.isPending ? 'Sending…' : 'Send answer'}
        secondaryButtonText="Cancel"
        primaryButtonDisabled={act.isPending || (needsReason && !reason.trim())}
        onRequestSubmit={async () => {
          if (!answering) return
          if (await run(answering.kind, { outcome: answering.outcome, reason: needsReason ? reason.trim() : undefined })) setAnswering(null)
        }}
        onRequestClose={() => setAnswering(null)}
        onSecondarySubmit={() => setAnswering(null)}
      >
        {needsReason
          ? <TextArea id="work-answer-reason" labelText="Why (the person who asked sees this)" value={reason} maxLength={1000} rows={3} onChange={(e) => setReason(e.target.value)} />
          : <p className={styles.muted}>{answering?.kind === 'gallery' ? 'You approve version ' + version.number + ' for the gallery. It is added to the Prototype gallery now.' : `You approve version ${version.number} for production.`}</p>}
      </Modal>
      <Modal
        open={!!withdrawing}
        size="sm"
        danger alert
        modalHeading="Withdraw this request?"
        modalLabel={`Version ${version.number}`}
        primaryButtonText={act.isPending ? 'Withdrawing…' : 'Withdraw'}
        secondaryButtonText="Keep waiting"
        primaryButtonDisabled={act.isPending}
        onRequestSubmit={async () => {
          if (withdrawing && (await run(withdrawing, 'withdraw'))) setWithdrawing(null)
        }}
        onRequestClose={() => setWithdrawing(null)}
        onSecondarySubmit={() => setWithdrawing(null)}
      >
        <p className={styles.muted}>The answers so far are kept in the history. You can ask again later.</p>
      </Modal>
    </section>
  )
}

export function ApprovalError({ message, onClose }: { message: string | null; onClose: () => void }) {
  if (!message) return null
  return <InlineNotification lowContrast kind="error" title="Not done" subtitle={message} onCloseButtonClick={onClose} data-testid="work-approval-error" />
}
