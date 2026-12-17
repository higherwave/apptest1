import { useState } from 'react'
import { Button, InlineNotification, Modal, TextInput, Toggle } from '@carbon/react'
import { friendlyMessage, type WorkVersion } from '../../api/client'
import { useUpdateWorkSettings, useWorkSettings } from '../../api/hooks'
import base from './Timbre.module.scss'
import settingsStyles from '../settings/NotificationsPage.module.scss'
import styles from './CurrentWork.module.scss'

// Current work, slice 9b: handing a final version off to engineering. The pull request is opened from the engineer's own machine by the
// design-rules handoff command, with their own git and GitHub login: Harmonic holds no GitHub credential, so this screen only shows the command
// and, afterwards, where the command said the files went. Owners decide whether a handoff also needs an approved production request.

const when = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })

export function HandoffButton({ version }: { version: WorkVersion }) {
  const [open, setOpen] = useState(false)
  const [copied, setCopied] = useState(false)
  const command = `design-rules handoff ${version.id}`
  return (
    <>
      <Button kind="secondary" size="sm" data-testid="work-handoff" onClick={() => { setCopied(false); setOpen(true) }}>
        Hand off<span className="cds--visually-hidden"> (Version {version.number})</span>
      </Button>
      <Modal open={open} size="md" modalLabel="Current work" modalHeading={`Hand off version ${version.number} to engineering`} passiveModal onRequestClose={() => setOpen(false)} data-testid="work-handoff-dialog">
        <div className={base.connect}>
          {!version.handoff.ready ? (
            <InlineNotification hideCloseButton lowContrast kind="warning" title="Not ready to hand off" subtitle={version.handoff.reason ?? ''} data-testid="work-handoff-reason" />
          ) : (
            <>
              <p className={base.connectText}>
                Run this command in the repository that will build the design. It makes a branch with the design's React source and its built page, pushes it and
                opens a pull request, using your own git and GitHub login. Harmonic never holds a GitHub credential.
              </p>
              <div className={base.tokenRow}>
                <TextInput id="work-handoff-command" labelText="Command" value={command} readOnly data-testid="work-handoff-command" />
                <Button kind="tertiary" size="md" data-testid="work-handoff-copy" onClick={() => navigator.clipboard?.writeText(command).then(() => setCopied(true), () => setCopied(false))}>{copied ? 'Copied' : 'Copy'}</Button>
              </div>
              <ol className={base.steps}>
                <li>Set <strong>HARMONIC_URL</strong> and <strong>HARMONIC_PUBLISH_TOKEN</strong> in your shell, the same two you use to publish. Make a token with <strong>Publish from Claude Code</strong> on the Current work page.</li>
                <li>The GitHub command line (<strong>gh</strong>) opens the pull request. Without it the branch is still pushed and you open the pull request yourself.</li>
                <li>Add <strong>--draft</strong> for a draft pull request, <strong>--no-pr</strong> to stop after the push, or <strong>--branch</strong> and <strong>--dir</strong> to name the branch and folder.</li>
              </ol>
              {!version.source && <InlineNotification hideCloseButton lowContrast kind="info" title="No source for this version" subtitle="It was published without --source, so the pull request will hold the built page only." />}
              <p className={base.connectText}>When the command finishes it tells Harmonic the branch and pull request, and they are listed under this version.</p>
            </>
          )}
        </div>
      </Modal>
    </>
  )
}

/** Where each handoff of the version went, as the command reported it. */
export function HandoffLine({ version }: { version: WorkVersion }) {
  if (!version.handoff.done.length) return null
  return (
    <ul className={styles.handoffs} data-testid="work-handoffs" aria-label={`Handoffs of version ${version.number}`}>
      {version.handoff.done.map((h) => (
        <li key={`${h.at}-${h.branch}`}>
          Handed off {when(h.at)}{h.by ? ` by ${h.by}` : ''} on branch {h.branch}
          {h.pullRequest && <>, <a href={h.pullRequest} target="_blank" rel="noopener noreferrer">pull request</a></>}
        </li>
      ))}
    </ul>
  )
}

/** Owners only: whether a handoff needs an approved production request on that exact version. Off by default. */
export function HandoffSetting() {
  const settings = useWorkSettings()
  const update = useUpdateWorkSettings()
  if (!settings.data) return null
  return (
    <div className={styles.setting} data-testid="work-handoff-setting">
      <Toggle
        id="work-production-required"
        labelText="Hand off only versions with an approved production request"
        labelA="Off"
        labelB="On"
        toggled={settings.data.productionRequired}
        disabled={update.isPending}
        onToggle={(on: boolean) => update.mutate({ productionRequired: on })}
      />
      <p className={settingsStyles.text}>Off: any final version can be handed off. On: the version must also have an approved production request.</p>
      {update.isError && <InlineNotification hideCloseButton lowContrast kind="error" title="Not changed" subtitle={friendlyMessage(update.error)} />}
    </div>
  )
}
