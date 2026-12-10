import { useState } from 'react'
import { InlineNotification, Modal, TextArea, TextInput } from '@carbon/react'
import { friendlyMessage } from '../../api/client'
import { useCreateTimbreException } from '../../api/hooks'
import styles from './Timbre.module.scss'

const MAX_DAYS = 365
const isoDay = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10)

// Setting one rule aside for one prototype. An end date is required and at most a year away: an exception is a promise to come back to it, so it ends by itself.
export function ExceptionForm({ rule, ruleTitle, prototypeId, prototypeTitle, onClose }: { rule: string; ruleTitle: string; prototypeId: string; prototypeTitle: string; onClose: () => void }) {
  const create = useCreateTimbreException()
  const [reason, setReason] = useState('')
  const [until, setUntil] = useState(isoDay(90))
  const submit = async () => {
    try {
      await create.mutateAsync({ rule, prototypeId, reason: reason.trim(), expiresOn: until })
      onClose()
    } catch {
      /* shown below */
    }
  }
  return (
    <Modal
      open
      size="sm"
      modalLabel="Exception"
      modalHeading="Set this rule aside"
      selectorPrimaryFocus="#exception-reason"
      primaryButtonText={create.isPending ? 'Saving…' : 'Set aside'}
      secondaryButtonText="Cancel"
      primaryButtonDisabled={create.isPending || reason.trim().length < 3 || !until}
      onRequestSubmit={submit}
      onRequestClose={onClose}
      onSecondarySubmit={onClose}
    >
      <div className={styles.form}>
        <p className={styles.statusText}>“{ruleTitle}” will not count against {prototypeTitle} until the date below. It stays listed, with your reason, and counts again when the date passes.</p>
        <TextArea id="exception-reason" data-testid="exception-reason" labelText="Why" rows={3} value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} />
        <TextInput id="exception-until" data-testid="exception-until" type="date" labelText="Until" helperText={`At most ${MAX_DAYS} days from today.`} value={until} min={isoDay(1)} max={isoDay(MAX_DAYS)} onChange={(e) => setUntil(e.target.value)} />
        {create.isError && <InlineNotification hideCloseButton lowContrast kind="error" title="Not saved" subtitle={friendlyMessage(create.error)} />}
      </div>
    </Modal>
  )
}
