import { useState } from 'react'
import { Button, InlineNotification, Modal, RadioButton, Tag, TextArea } from '@carbon/react'
import { Link } from 'react-router-dom'
import { friendlyMessage, type RuleMode, type TimbreCodeRule } from '../../api/client'
import { useAnswerTimbreCodeRule, useSetTimbreCodeRuleMode, useTimbreCodeRules, useWithdrawTimbreCodeRule } from '../../api/hooks'
import { SkeletonCard, SkeletonRegion } from '../../components/Skeletons'
import { ago } from '../../resume/recent'
import { T } from '../../../shared/terms.mjs'
import styles from './Timbre.module.scss'

// Code checks (Harmonic step 3, task 4, David's decisions 2026-12-11): the rules a team's repo is checked against in CI, each in a mode. Warn reports a finding
// in the pull request; enforce fails it; off does not check. Every rule starts in warn. An owner relaxes a rule at once with a reason; moving one to enforce
// asks one Engineering approver, who answers here.
const GROUPS: { key: TimbreCodeRule['group']; title: string }[] = [
  { key: 'tokens', title: 'Tokens and type' },
  { key: 'components', title: 'Components' },
  { key: 'accessibility', title: 'Accessibility' },
]
const MODE: Record<RuleMode, { label: string; tag: 'red' | 'warm-gray' | 'gray'; says: string }> = {
  enforce: { label: 'Enforce', tag: 'red', says: 'A finding fails the pull request.' },
  warn: { label: 'Warn', tag: 'warm-gray', says: 'A finding is reported in the pull request; nothing fails.' },
  off: { label: 'Off', tag: 'gray', says: 'Not checked.' },
}

function ModeDialog({ rule, onClose }: { rule: TimbreCodeRule; onClose: (said?: string) => void }) {
  const set = useSetTimbreCodeRuleMode()
  const [mode, setMode] = useState<RuleMode>(rule.mode)
  const [reason, setReason] = useState('')
  const toEnforce = mode === 'enforce' && rule.mode !== 'enforce'
  const same = mode === rule.mode && !rule.asking
  const needsReason = !toEnforce && !same
  return (
    <Modal
      open
      size="sm"
      modalLabel="Code checks"
      modalHeading={rule.title}
      primaryButtonText={set.isPending ? 'Saving…' : toEnforce ? 'Ask for approval' : 'Save'}
      secondaryButtonText="Cancel"
      primaryButtonDisabled={set.isPending || same || (needsReason && !reason.trim())}
      onRequestSubmit={async () => {
        try {
          const r = (await set.mutateAsync({ rule: rule.id, mode, reason: reason.trim() || null })) as { result: 'set' | 'asked' | 'unchanged' }
          onClose(r.result === 'asked' ? `Asked Engineering to approve enforcing “${rule.title}”.` : `“${rule.title}” is now ${MODE[mode].label.toLowerCase()}.`)
        } catch {
          /* shown below */
        }
      }}
      onRequestClose={() => onClose()}
      onSecondarySubmit={() => onClose()}
    >
      <fieldset className={styles.modeChoices}>
        <legend className={styles.modeLegend}>Mode</legend>
        {(['off', 'warn', 'enforce'] as RuleMode[]).map((m) => (
          <RadioButton key={m} id={`mode-${rule.id}-${m}`} name={`mode-${rule.id}`} value={m} checked={mode === m} onChange={() => setMode(m)} labelText={`${MODE[m].label}: ${MODE[m].says}`} data-testid={`code-mode-${m}`} />
        ))}
      </fieldset>
      {toEnforce && <p className={styles.modeNote}>{`Enforcing a rule needs one Engineering ${T.approver} to say yes. Until then it stays ${MODE[rule.mode].label.toLowerCase()}.`}</p>}
      <TextArea
        id={`mode-reason-${rule.id}`}
        labelText={toEnforce ? 'Why (optional, goes with the request)' : 'Why (kept with the change)'}
        rows={3}
        maxCount={1000}
        enableCounter
        value={reason}
        onChange={(e) => setReason(e.target.value)}
        data-testid="code-mode-reason"
      />
      {set.isError && <InlineNotification hideCloseButton lowContrast kind="error" title="Not saved" subtitle={friendlyMessage(set.error)} />}
    </Modal>
  )
}

function RejectDialog({ rule, onClose }: { rule: TimbreCodeRule; onClose: () => void }) {
  const answer = useAnswerTimbreCodeRule()
  const [reason, setReason] = useState('')
  return (
    <Modal
      open
      size="sm"
      danger
      modalLabel="Code checks"
      modalHeading={`Reject enforcing “${rule.title}”?`}
      primaryButtonText={answer.isPending ? 'Saving…' : 'Reject'}
      secondaryButtonText="Cancel"
      primaryButtonDisabled={answer.isPending || !reason.trim()}
      onRequestSubmit={async () => {
        try {
          await answer.mutateAsync({ rule: rule.id, outcome: 'reject', reason: reason.trim() })
          onClose()
        } catch {
          /* shown below */
        }
      }}
      onRequestClose={onClose}
      onSecondarySubmit={onClose}
    >
      <TextArea id={`reject-reason-${rule.id}`} labelText="Why (the person who asked sees it)" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} data-testid="code-reject-reason" />
      {answer.isError && <InlineNotification hideCloseButton lowContrast kind="error" title="Not saved" subtitle={friendlyMessage(answer.error)} />}
    </Modal>
  )
}

export function CodeRulesPanel({ isOwner }: { isOwner: boolean }) {
  const rules = useTimbreCodeRules()
  const answer = useAnswerTimbreCodeRule()
  const withdraw = useWithdrawTimbreCodeRule()
  const [editing, setEditing] = useState<TimbreCodeRule | null>(null)
  const [rejecting, setRejecting] = useState<TimbreCodeRule | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  if (rules.isError) return <InlineNotification hideCloseButton lowContrast kind="error" title="Could not load" subtitle={friendlyMessage(rules.error)} />
  if (!rules.data) return <SkeletonRegion label="Loading the code checks"><SkeletonCard lines={3} /><SkeletonCard lines={3} /></SkeletonRegion>
  const d = rules.data
  const count = (m: RuleMode) => d.rules.filter((r) => r.mode === m).length
  const waitingOnMe = d.rules.filter((r) => r.asking?.canAnswer)
  return (
    <div className={styles.codeRules} data-testid="code-rules">
      <p className={styles.intro}>
        What every pull request in your repo is checked against, by the design-rules check in your CI. Warn reports a finding; enforce fails the pull request. Every rule starts in warn.
        {` Now: ${count('enforce')} enforced, ${count('warn')} warned, ${count('off')} off.`}
      </p>
      {isOwner && !d.engineeringCovered && (
        // Carbon's notification may not hold a link (it is a status region), so the link to Settings sits just under it.
        <div className={styles.noticeWithLink} data-testid="code-rules-uncovered">
          <InlineNotification hideCloseButton lowContrast kind="info" title="Nobody approves enforcing a rule yet" subtitle={`Choose an Engineering ${T.approver} before moving a rule to enforce.`} />
          <Link to="/settings/access?tab=approvals">Choose who approves, in Settings</Link>
        </div>
      )}
      {waitingOnMe.length > 0 && (
        <InlineNotification hideCloseButton lowContrast kind="warning" title={waitingOnMe.length === 1 ? '1 rule is waiting for your approval' : `${waitingOnMe.length} rules are waiting for your approval`} subtitle="Approve or reject it below." data-testid="code-rules-waiting" />
      )}
      {notice && <InlineNotification lowContrast kind="success" title={notice} onCloseButtonClick={() => setNotice(null)} />}
      {(answer.isError || withdraw.isError) && <InlineNotification hideCloseButton lowContrast kind="error" title="Not saved" subtitle={friendlyMessage(answer.error ?? withdraw.error)} />}
      {GROUPS.map((g) => (
        <section key={g.key} aria-labelledby={`code-group-${g.key}`} className={styles.group}>
          <h3 id={`code-group-${g.key}`} className={styles.groupTitle}>{g.title}</h3>
          <ul className={styles.rules}>
            {d.rules.filter((r) => r.group === g.key).map((r) => (
              <li key={r.id} className={styles.item} data-testid={`code-rule-${r.id}`} data-mode={r.mode}>
                <div>
                  <div className={styles.itemHead}>
                    <h4 className={styles.itemName}>{r.title}</h4>
                    <Tag type={MODE[r.mode].tag} size="sm">{MODE[r.mode].label}</Tag>
                    {r.asking && <Tag type="blue" size="sm" data-testid={`code-asking-${r.id}`}>Waiting for Engineering</Tag>}
                  </div>
                  <p className={styles.itemText}>{r.reason}</p>
                  {r.setBy && <p className={styles.itemText}>{`${MODE[r.mode].label} since ${ago(new Date(r.setAt!).getTime())}, set by ${r.setBy}${r.why ? `: ${r.why}` : ''}`}</p>}
                  {r.asking && (
                    <p className={styles.itemText}>
                      {`${r.asking.askedBy ?? 'Someone'} asked to enforce it ${ago(new Date(r.asking.askedAt).getTime())}${r.asking.why ? `: ${r.asking.why}` : ''}. ${r.asking.approvers.length ? `Waiting on ${r.asking.approvers.join(', ')}.` : ''}`}
                    </p>
                  )}
                </div>
                <div className={styles.controlActions}>
                  {r.asking?.canAnswer && (
                    <>
                      <Button kind="primary" size="sm" disabled={answer.isPending} data-testid={`code-approve-${r.id}`} onClick={() => answer.mutate({ rule: r.id, outcome: 'approve', reason: null }, { onSuccess: () => setNotice(`“${r.title}” is now enforced.`) })}>Approve</Button>
                      <Button kind="tertiary" size="sm" data-testid={`code-reject-${r.id}`} onClick={() => setRejecting(r)}>Reject</Button>
                    </>
                  )}
                  {r.asking?.canWithdraw && <Button kind="ghost" size="sm" disabled={withdraw.isPending} data-testid={`code-withdraw-${r.id}`} onClick={() => withdraw.mutate(r.id)}>Withdraw</Button>}
                  {isOwner && <Button kind="tertiary" size="sm" data-testid={`code-change-${r.id}`} onClick={() => setEditing(r)}>Change mode</Button>}
                </div>
              </li>
            ))}
          </ul>
        </section>
      ))}
      {editing && <ModeDialog key={editing.id} rule={editing} onClose={(said) => { setEditing(null); if (said) setNotice(said) }} />}
      {rejecting && <RejectDialog key={rejecting.id} rule={rejecting} onClose={() => setRejecting(null)} />}
    </div>
  )
}
