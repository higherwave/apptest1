import { useState } from 'react'
import { Checkbox, InlineNotification, Modal, TextInput } from '@carbon/react'
import { friendlyMessage, type WorkDesign } from '../../api/client'
import { useUpdateWorkDesign } from '../../api/hooks'
import styles from './CurrentWork.module.scss'

// Current work: an owner or editor changes a design's name and tags, and can take it over (a design left by someone who has gone). Only what changed
// is sent. The Slack channel is where the design's conversation happens (any channel; each version is posted there and people comment in its thread).
export function WorkDetailsForm({ design, meId, onClose }: { design: WorkDesign; meId: string; onClose: () => void }) {
  const save = useUpdateWorkDesign()
  const [name, setName] = useState(design.name)
  const [tags, setTags] = useState(design.tags.join(', '))
  const [takeOver, setTakeOver] = useState(false)
  const [channel, setChannel] = useState(design.slack.channel ? `#${design.slack.channel}` : '')
  const parsed = [...new Set(tags.split(',').map((t) => t.trim()).filter(Boolean))]
  const nameError = !name.trim() ? 'Give the design a name.' : null
  const cleanChannel = channel.trim().replace(/^#/, '').toLowerCase()
  const channelError = cleanChannel && !/^[a-z0-9][a-z0-9_-]{0,79}$/.test(cleanChannel) ? 'Use the channel’s name: lower case letters, numbers, hyphens and underscores.' : null
  const tagError = parsed.length > 12 ? 'Up to twelve tags.' : parsed.some((t) => t.length > 40) ? 'Keep each tag to 40 characters.' : null
  const submit = async () => {
    if (nameError || tagError || channelError) return
    const body: Parameters<typeof save.mutateAsync>[0]['body'] = {}
    if (name.trim() !== design.name) body.name = name.trim()
    if (parsed.join('\u0000') !== design.tags.join('\u0000')) body.tags = parsed
    if (takeOver) body.takeOwnership = true
    if ((cleanChannel || null) !== design.slack.channel) body.slackChannel = cleanChannel || null
    try {
      if (Object.keys(body).length) await save.mutateAsync({ id: design.id, body })
      onClose()
    } catch {
      /* shown below */
    }
  }
  return (
    <Modal
      open
      size="sm"
      modalHeading="Change details"
      modalLabel={design.name}
      primaryButtonText={save.isPending ? 'Saving…' : 'Save'}
      secondaryButtonText="Cancel"
      primaryButtonDisabled={save.isPending}
      onRequestSubmit={submit}
      onRequestClose={onClose}
      onSecondarySubmit={onClose}
      data-testid="work-details"
    >
      <div className={styles.form}>
        <TextInput id="work-name" labelText="Name" value={name} maxLength={160} invalid={!!nameError} invalidText={nameError ?? undefined} onChange={(e) => setName(e.target.value)} />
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
        {save.isError && <InlineNotification hideCloseButton lowContrast kind="error" title="Not saved" subtitle={friendlyMessage(save.error)} />}
      </div>
    </Modal>
  )
}
