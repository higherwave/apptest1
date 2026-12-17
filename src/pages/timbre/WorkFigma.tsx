import { useState } from 'react'
import { Button, InlineNotification, Modal, TextInput } from '@carbon/react'
import { downloadFigmaTokens, friendlyMessage, type WorkDesign, type WorkVersion } from '../../api/client'
import { useRecordWorkFigma, useWorkLink } from '../../api/hooks'
import base from './Timbre.module.scss'
import styles from './CurrentWork.module.scss'

// Current work, slice 10: Figma as a one-way backup of a final version. Harmonic never calls Figma. The designer imports the page with the free
// html.to.design plugin from an expiring link given here, may bring the design system's tokens in as variables, and says they did, so the version's
// page shows where its backup is. Edits made in Figma stay in Figma.

const when = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })

function FigmaSteps({ design, version, onDone }: { design: WorkDesign; version: WorkVersion; onDone: () => void }) {
  const link = useWorkLink(version.id)
  const record = useRecordWorkFigma()
  const [url, setUrl] = useState('')
  const [copied, setCopied] = useState(false)
  const [tokenError, setTokenError] = useState<string | null>(null)
  const dsVersion = version.harmonicVersion ?? design.designSystem.released
  return (
    <div className={base.connect}>
      <p className={base.connectText}>
        Figma keeps a snapshot for the detail and the archive a vector file gives. It does not drive the design: changes made in Figma stay in Figma, and
        Harmonic stays the source of truth.
      </p>
      <ol className={base.steps}>
        <li>In Figma, run the free <strong>html.to.design</strong> plugin and choose to import from a URL.</li>
        <li>
          Paste this link. It opens the page for the next hour.
          <div className={base.tokenRow}>
            <TextInput id="work-figma-link" labelText="Page link" value={link.data?.url ?? 'Making the link…'} readOnly data-testid="work-figma-link" />
            <Button kind="tertiary" size="md" disabled={!link.data} data-testid="work-figma-copy" onClick={() => navigator.clipboard?.writeText(link.data!.url).then(() => setCopied(true), () => setCopied(false))}>{copied ? 'Copied' : 'Copy'}</Button>
          </div>
        </li>
        <li>
          Optional: bring the design system's colours and type in as variables (the design tokens format, which Figma's variables import and Tokens Studio read).
          {dsVersion !== null ? (
            <div>
              <Button kind="ghost" size="md" data-testid="work-figma-tokens" onClick={() => { setTokenError(null); downloadFigmaTokens(dsVersion).catch((e: unknown) => setTokenError(friendlyMessage(e))) }}>
                Download tokens for design system version {dsVersion}
              </Button>
            </div>
          ) : <span> No design system version has been released yet.</span>}
        </li>
        <li>Tell Harmonic it is there, with the Figma file address if you like, so the version shows where its copy is.</li>
      </ol>
      {link.isError && <InlineNotification hideCloseButton lowContrast kind="error" title="No link" subtitle={friendlyMessage(link.error)} />}
      {tokenError && <InlineNotification lowContrast kind="error" title="Not downloaded" subtitle={tokenError} onCloseButtonClick={() => setTokenError(null)} />}
      <TextInput id="work-figma-url" labelText="Figma file address (optional)" placeholder="https://www.figma.com/design/…" maxLength={300} value={url} onChange={(e) => setUrl(e.target.value)} data-testid="work-figma-url" />
      {record.isError && <InlineNotification hideCloseButton lowContrast kind="error" title="Not recorded" subtitle={friendlyMessage(record.error)} data-testid="work-figma-error" />}
      <div>
        <Button
          kind="primary"
          size="md"
          disabled={record.isPending}
          data-testid="work-figma-record"
          onClick={async () => {
            try {
              await record.mutateAsync({ versionId: version.id, url: url.trim() || null })
              onDone()
            } catch {
              /* shown above */
            }
          }}
        >
          {record.isPending ? 'Saving…' : 'I sent it to Figma'}
        </Button>
      </div>
    </div>
  )
}

export function FigmaButton({ design, version }: { design: WorkDesign; version: WorkVersion }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button kind="tertiary" size="sm" data-testid="work-figma" onClick={() => setOpen(true)}>Send to Figma<span className="cds--visually-hidden"> (Version {version.number})</span></Button>
      <Modal open={open} size="md" modalLabel="Current work" modalHeading={`Send version ${version.number} to Figma`} passiveModal onRequestClose={() => setOpen(false)} data-testid="work-figma-dialog">
        {open && <FigmaSteps design={design} version={version} onDone={() => setOpen(false)} />}
      </Modal>
    </>
  )
}

/** Where each backup of the version went, as people told Harmonic. */
export function FigmaLine({ version }: { version: WorkVersion }) {
  if (!version.figma.length) return null
  return (
    <ul className={styles.handoffs} data-testid="work-figma-sends" aria-label={`Figma copies of version ${version.number}`}>
      {version.figma.map((f) => (
        <li key={f.at}>
          Sent to Figma {when(f.at)}{f.by ? ` by ${f.by}` : ''}
          {f.url && <>, <a href={f.url} target="_blank" rel="noopener noreferrer">Figma file</a></>}
        </li>
      ))}
    </ul>
  )
}
