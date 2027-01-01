import { useEffect, useRef, useState } from 'react'
import { Button, InlineNotification, Modal, Tag, TextArea } from '@carbon/react'
import { Link } from 'react-router-dom'
import { friendlyMessage, type TimbreAnswer, type TimbreApproval } from '../../api/client'
import { useAnswerTimbreApproval, useWithdrawTimbreApproval } from '../../api/hooks'
import { T } from '../../../shared/terms.mjs'
import styles from './Timbre.module.scss'

const when = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
const STATE: Record<string, { label: string; type: 'green' | 'red' | 'magenta' | 'blue' | 'gray' }> = {
  open: { label: 'Waiting', type: 'blue' },
  approved: { label: 'Approved', type: 'green' },
  changes_requested: { label: 'Changes requested', type: 'magenta' },
  rejected: { label: 'Rejected', type: 'red' },
  unassigned: { label: `No ${T.approver}`, type: 'gray' },
  waiting: { label: 'Not yet asked', type: 'gray' },
}
const ANSWERS: { outcome: TimbreAnswer['outcome']; label: string; kind: 'primary' | 'tertiary' | 'danger--tertiary' }[] = [
  { outcome: 'approve', label: 'Approve', kind: 'primary' },
  { outcome: 'request_changes', label: 'Request changes', kind: 'tertiary' },
  { outcome: 'reject', label: 'Reject', kind: 'danger--tertiary' },
]
const people = (names: string[]) => (names.length ? names.join(', ') : 'nobody')

// What a closed approval says, briefly, above the design system: the version it released, or why it did not.
function closedText(a: TimbreApproval): { kind: 'success' | 'warning' | 'info'; title: string; subtitle: string } {
  const last = a.history.filter((h) => !h.stale).at(-1)
  if (a.status === 'approved') return { kind: 'success', title: `Version ${a.releasedNumber ?? ''} released`, subtitle: `Every stage approved it${a.closedAt ? ` on ${when(a.closedAt)}` : ''}.` }
  if (a.status === 'rejected') return { kind: 'warning', title: `${a.title} was not released`, subtitle: last ? `${last.by} (${last.stage}) rejected it: ${last.reason}` : 'It was rejected.' }
  return { kind: 'info', title: `${a.title} was withdrawn`, subtitle: 'Nothing was released. Ask again when the draft is ready.' }
}

// A closed approval's notice is news for the browser session it is first seen in: it shows for the rest of that session (a tab or window, as sessionStorage
// counts it) and not in a later one. Closing it hides it at once, for good. Remembered on this device only; nothing is sent to the server.
const SEEN = 'harmonic.approvalNotices.seen' // localStorage: notices seen in any session, newest last
const SHOWN = 'harmonic.approvalNotices.session' // sessionStorage: notices first seen in this session
const readIds = (store: Storage, key: string): string[] => {
  try {
    const v = JSON.parse(store.getItem(key) ?? '[]')
    return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : []
  } catch {
    return []
  }
}
const writeIds = (store: Storage, key: string, ids: string[]) => {
  try {
    store.setItem(key, JSON.stringify(ids.slice(-20)))
  } catch {
    /* storage refused: the notice simply shows */
  }
}
function showClosedNotice(id: string): boolean {
  if (readIds(sessionStorage, SHOWN).includes(id)) return true
  if (readIds(localStorage, SEEN).includes(id)) return false
  writeIds(sessionStorage, SHOWN, [...readIds(sessionStorage, SHOWN), id])
  writeIds(localStorage, SEEN, [...readIds(localStorage, SEEN), id])
  return true
}
function ClosedNotice({ approval }: { approval: TimbreApproval }) {
  const [show, setShow] = useState(() => showClosedNotice(approval.requestId))
  if (!show) return null
  const c = closedText(approval)
  const close = () => {
    writeIds(sessionStorage, SHOWN, readIds(sessionStorage, SHOWN).filter((x) => x !== approval.requestId))
    setShow(false)
  }
  return <InlineNotification lowContrast kind={c.kind} title={c.title} subtitle={c.subtitle} onClose={() => { close(); return false }} data-testid="timbre-approval-closed" />
}

// The design system version waiting for approval (slice A5): each stage, who covers it, its answer, and every answer given so far. An approver or backup answers
// their own stage here; the owner may withdraw. The last approval releases the version. Opened from an email or the Approvals page with ?panel=approval.
export function ApprovalPanel({ approval, focus }: { approval: TimbreApproval; focus: boolean }) {
  const answer = useAnswerTimbreApproval()
  const withdraw = useWithdrawTimbreApproval()
  const [asking, setAsking] = useState<{ stage: string; stageName: string; outcome: TimbreAnswer['outcome'] } | null>(null)
  const [reason, setReason] = useState('')
  const [withdrawing, setWithdrawing] = useState(false)
  const ref = useRef<HTMLElement>(null)
  useEffect(() => {
    if (focus && ref.current) ref.current.scrollIntoView({ block: 'start' })
  }, [focus])

  if (approval.status !== 'open') return <ClosedNotice key={approval.requestId} approval={approval} />
  const needsReason = asking?.outcome !== 'approve'
  const send = async () => {
    if (!asking) return
    try {
      await answer.mutateAsync({ stage: asking.stage, outcome: asking.outcome, reason: needsReason ? reason.trim() : null })
      setAsking(null)
      setReason('')
    } catch {
      /* shown in the dialog */
    }
  }

  return (
    <section ref={ref} className={styles.approval} aria-labelledby="timbre-approval-title" data-testid="timbre-approval">
      <div className={styles.approvalHead}>
        <div>
          <h3 id="timbre-approval-title" className={styles.groupTitle}>{approval.title} is waiting for approval</h3>
          <p className={styles.itemText}>
            {approval.askedBy ?? 'An owner'} asked on {when(approval.askedAt)}
            {approval.changes !== null && `, ${approval.changes} ${approval.changes === 1 ? 'value changes' : 'values change'}`}. It is released by itself when every stage approves.
            {approval.restoredFrom === null && ' Saving a change to the draft updates it and asks every stage again.'}
          </p>
          {approval.note && <p className={styles.statusText}>{approval.note}</p>}
        </div>
        {approval.canWithdraw && <Button kind="ghost" size="sm" data-testid="timbre-approval-withdraw" onClick={() => setWithdrawing(true)}>Withdraw</Button>}
      </div>
      <ul className={styles.stages}>
        {approval.stages.map((s) => {
          const st = STATE[s.state] ?? { label: s.state, type: 'gray' as const }
          const mine = approval.canAnswer.includes(s.key)
          return (
            <li key={s.key} className={styles.stage} data-testid={`timbre-stage-${s.key}`} data-state={s.state}>
              <div className={styles.itemHead}>
                <span className={styles.itemName}>{s.name}</span>
                <Tag type={st.type} size="sm">{st.label}</Tag>
                {s.reopened && <Tag type="outline" size="sm">Asked again after a change</Tag>}
              </div>
              <p className={styles.itemText}>{T.Approvers}: {people(s.approvers)}{s.backups.length > 0 && `. ${T.Backups}: ${people(s.backups)}`}</p>
              {mine && (
                <div className={styles.controlActions}>
                  {ANSWERS.map((a) => (
                    <Button key={a.outcome} kind={a.kind} size="sm" data-testid={`timbre-answer-${s.key}-${a.outcome}`} onClick={() => { answer.reset(); setReason(''); setAsking({ stage: s.key, stageName: s.name, outcome: a.outcome }) }}>
                      {a.label}
                    </Button>
                  ))}
                </div>
              )}
            </li>
          )
        })}
      </ul>
      {approval.history.length > 0 && (
        <>
          <h4 className={styles.itemName}>Answers so far</h4>
          <ul className={styles.history} data-testid="timbre-approval-history">
            {approval.history.map((h) => (
              <li key={h.id} data-stale={h.stale}>
                <span>{h.by} ({h.stage}): {h.answer}{h.reason && `, “${h.reason}”`}</span>
                <span className={styles.itemText}>{when(h.at)}{h.stale && ', on an earlier draft, so it no longer counts'}</span>
              </li>
            ))}
          </ul>
        </>
      )}

      <Modal
        open={!!asking}
        size="sm"
        modalHeading={asking ? `${ANSWERS.find((a) => a.outcome === asking.outcome)?.label}: ${asking.stageName}` : ''}
        modalLabel={approval.title}
        primaryButtonText={answer.isPending ? 'Sending…' : 'Send answer'}
        secondaryButtonText="Cancel"
        primaryButtonDisabled={answer.isPending || (needsReason && !reason.trim())}
        onRequestSubmit={send}
        onRequestClose={() => setAsking(null)}
        onSecondarySubmit={() => setAsking(null)}
      >
        <div className={styles.form}>
          {asking?.outcome === 'approve' ? (
            <p className={styles.statusText}>You approve {approval.title} for {asking.stageName}. If every other stage has approved, it is released now.</p>
          ) : (
            <TextArea id="timbre-answer-reason" labelText="Why (the person who asked sees this)" value={reason} maxLength={1000} rows={3} onChange={(e) => setReason(e.target.value)} />
          )}
          {answer.isError && <InlineNotification hideCloseButton lowContrast kind="error" title="Not sent" subtitle={friendlyMessage(answer.error)} />}
        </div>
      </Modal>
      <Modal
        open={withdrawing}
        size="sm"
        danger alert
        modalHeading={`Withdraw ${approval.title}?`}
        modalLabel="Design system"
        primaryButtonText={withdraw.isPending ? 'Withdrawing…' : 'Withdraw'}
        secondaryButtonText="Keep waiting"
        primaryButtonDisabled={withdraw.isPending}
        onRequestSubmit={async () => {
          await withdraw.mutateAsync().catch(() => undefined)
          setWithdrawing(false)
        }}
        onRequestClose={() => setWithdrawing(false)}
        onSecondarySubmit={() => setWithdrawing(false)}
      >
        <p className={styles.statusText}>Nothing is released and the answers so far are kept in the history. The draft stays as it is.</p>
        {withdraw.isError && <InlineNotification hideCloseButton lowContrast kind="error" title="Not withdrawn" subtitle={friendlyMessage(withdraw.error)} />}
      </Modal>
    </section>
  )
}

/** Where an owner sets who approves each stage; said when asking is refused for want of one. */
export function ApproverSettingsLink() {
  return <Link to="/settings/access?tab=approvals">Choose who approves each stage</Link>
}
