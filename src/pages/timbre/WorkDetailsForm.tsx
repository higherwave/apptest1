import { useState } from 'react'
import { Checkbox, InlineNotification, Modal, Select, SelectItem, TextInput } from '@carbon/react'
import { ApiRequestError, friendlyMessage, type WorkDesign, type WorkStatus } from '../../api/client'
import { useUpdateWorkDesign } from '../../api/hooks'
import { WORK_STATUS_LABEL, WORK_STATUSES } from './workStatus'
import styles from './CurrentWork.module.scss'

// Current work, slice 3: an owner or editor changes a design's name, status and tags, and can take it over (a design left by someone who has
// gone). Only what changed is sent. Slice 4: sending a design to review while its latest version has errors from its check, or was never
// checked, asks once more (David, 2026-12-16: warn, never block); the second Save sends it with confirmChecks. Slice 5: the Slack channel where the
// design's conversation happens (any channel; each version is posted there and people comment in its thread).
export function WorkDetailsForm({ design, meId, onClose }: { design: WorkDesign; meId: string; onClose: () => void }) {
  const save = useUpdateWorkDesign()
  const [name, setName] = useState(design.name)
  const [status, setStatus] = useState<WorkStatus>(design.status)
  const [tags, setTags] = useState(design.tags.join(', '))
  const [takeOver, setTakeOver] = useState(false)
  const [channel, setChannel] = useState(design.slack.channel ? `#${design.slack.channel}` : '')
  // The server's reason to ask before review, once it has given one for this status.
  const [concern, setConcern] = useState<string | null>(null)
  const parsed = [...new Set(tags.split(',').map((t) => t.trim()).filter(Boolean))]
  const nameError = !name.trim() ? 'Give the design a name.' : null
  const cleanChannel = channel.trim().replace(/^#/, '').toLowerCase()
  const channelError = cleanChannel && !/^[a-z0-9][a-z0-9_-]{0,79}$/.test(cleanChannel) ? 'Use the channel’s name: lower case letters, numbers, hyphens and underscores.' : null
  const tagError = parsed.length > 12 ? 'Up to twelve tags.' : parsed.some((t) => t.length > 40) ? 'Keep each tag to 40 characters.' : null
  const submit = async () => {
    if (nameError || tagError || channelError) return
    const body: Parameters<typeof save.mutateAsync>[0]['body'] = {}
    if (name.trim() !== design.name) body.name = name.trim()
    if (status !== design.status) body.status = status
    if (parsed.join('\u0000') !== design.tags.join('\u0000')) body.tags = parsed
    if (takeOver) body.takeOwnership = true
    if ((cleanChannel || null) !== design.slack.channel) body.slackChannel = cleanChannel || null
    if (concern && body.status === 'in_review') body.confirmChecks = true
    try {
      if (Object.keys(body).length) await save.mutateAsync({ id: design.id, body })
      onClose()
    } catch (err) {
      if (err instanceof ApiRequestError && err.code === 'check_concern') { setConcern(err.message); save.reset() }
      /* anything else is shown below */
    }
  }
  return (
    <Modal
      open
      size="sm"
      modalHeading="Change details"
      modalLabel={design.name}
      primaryButtonText={save.isPending ? 'Saving…' : concern && status === 'in_review' ? 'Send to review anyway' : 'Save'}
      secondaryButtonText="Cancel"
      primaryButtonDisabled={save.isPending}
      onRequestSubmit={submit}
      onRequestClose={onClose}
      onSecondarySubmit={onClose}
      data-testid="work-details"
    >
      <div className={styles.form}>
        <TextInput id="work-name" labelText="Name" value={name} maxLength={160} invalid={!!nameError} invalidText={nameError ?? undefined} onChange={(e) => setName(e.target.value)} />
        <Select id="work-status-edit" labelText="Status" value={status} onChange={(e) => { setStatus(e.target.value as WorkStatus); setConcern(null) }} helperText="Set aside keeps it out of the working list. Nothing is deleted.">
          {WORK_STATUSES.map((s) => <SelectItem key={s} value={s} text={WORK_STATUS_LABEL[s]} />)}
        </Select>
        <TextInput id="work-tags" labelText="Tags (optional)" helperText="Separate with commas." value={tags} invalid={!!tagError} invalidText={tagError ?? undefined} onChange={(e) => setTags(e.target.value)} />
        <TextInput
          id="work-slack-channel"
          labelText="Slack channel (optional)"
          placeholder="#design-reviews"
          helperText={design.slack.connected ? 'Each version is posted there, and people comment in its thread. For a private channel, invite the Signal Flow app first.' : 'Slack is not connected in this workspace, so nothing is posted. Updates show here in the app.'}
          value={channel}
          invalid={!!channelError}
          invalidText={channelError ?? undefined}
          onChange={(e) => setChannel(e.target.value)}
        />
        {design.owner?.id !== meId && (
          <Checkbox id="work-take-over" labelText={design.owner ? `Make me the owner instead of ${design.owner.name}` : 'Make me the owner'} checked={takeOver} onChange={(_, { checked }) => setTakeOver(checked)} />
        )}
        {concern && status === 'in_review' && <InlineNotification hideCloseButton lowContrast kind="warning" title="Send to review with these results?" subtitle={`${concern} The design page shows what the check found.`} data-testid="work-review-concern" />}
        {save.isError && <InlineNotification hideCloseButton lowContrast kind="error" title="Not saved" subtitle={friendlyMessage(save.error)} />}
      </div>
    </Modal>
  )
}
