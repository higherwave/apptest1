import { useState } from 'react'
import { Button, InlineNotification, Modal, Table, TableBody, TableCell, TableContainer, TableHead, TableHeader, TableRow, TextInput } from '@carbon/react'
import { friendlyMessage, type WorkPublishToken } from '../../api/client'
import { useCreateWorkPublishToken, useRevokeWorkPublishToken, useWorkPublishTokens } from '../../api/hooks'
import { SkeletonCard } from '../../components/Skeletons'
import base from './Timbre.module.scss'
import table from '../../components/DataTable.module.scss'

// Current work, slice 4: publishing from Claude Code. A person makes their own publish token here (one per machine, up to five); the
// design-rules publish command uses it to upload a built design as them and to have Harmonic check it. The token is shown once. It can do
// nothing else, and it stops working when it is revoked or when its person can no longer edit.

const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : 'Never')

export function PublishDialog({ onClose }: { onClose: () => void }) {
  const tokens = useWorkPublishTokens()
  const create = useCreateWorkPublishToken()
  const revoke = useRevokeWorkPublishToken()
  const [label, setLabel] = useState('')
  const [made, setMade] = useState<(WorkPublishToken & { token: string }) | null>(null)
  const [copied, setCopied] = useState(false)
  const [revoking, setRevoking] = useState<WorkPublishToken | null>(null)
  const origin = window.location.origin

  if (revoking) {
    return (
      <Modal
        open
        danger alert
        size="sm"
        modalLabel="Publish from Claude Code"
        modalHeading={`Revoke the token ending ${revoking.hint}?`}
        primaryButtonText={revoke.isPending ? 'Revoking…' : 'Revoke'}
        secondaryButtonText="Cancel"
        primaryButtonDisabled={revoke.isPending}
        onRequestSubmit={async () => {
          try {
            await revoke.mutateAsync(revoking.id)
            setRevoking(null)
          } catch {
            /* shown below */
          }
        }}
        onRequestClose={() => setRevoking(null)}
        onSecondarySubmit={() => setRevoking(null)}
      >
        <p className={base.connectText}>Publishing with it stops at once. Designs and versions it published stay as they are.</p>
        {revoke.isError && <InlineNotification hideCloseButton lowContrast kind="error" title="Not revoked" subtitle={friendlyMessage(revoke.error)} />}
      </Modal>
    )
  }

  return (
    <Modal open size="md" modalLabel="Current work" modalHeading="Publish from Claude Code" passiveModal onRequestClose={onClose} data-testid="work-publish">
      <div className={base.connect}>
        <p className={base.connectText}>
          Claude Code publishes a built design with the <strong>design-rules publish</strong> command, as you. Harmonic scans it for real data and checks it
          in its browser; both warn and never block. Current work is for sample content: never publish customer or confidential data.
        </p>
        {made ? (
          <div className={base.connect} data-testid="work-token-made">
            <p className={base.connectText}>Copy the token now. It is not shown again; if it is lost, make a new one and revoke this one.</p>
            <div className={base.tokenRow}>
              <TextInput id="work-token" labelText="Publish token" value={made.token} readOnly data-testid="work-token-value" />
              <Button kind="tertiary" size="md" data-testid="work-token-copy" onClick={() => navigator.clipboard?.writeText(made.token).then(() => setCopied(true), () => setCopied(false))}>{copied ? 'Copied' : 'Copy'}</Button>
            </div>
            <ol className={base.steps}>
              <li>In the design's project, set <strong>HARMONIC_URL</strong> to <strong>{origin}</strong> and <strong>HARMONIC_PUBLISH_TOKEN</strong> to this token, in your shell or in a file that is never committed (such as .env.local).</li>
              <li>Ask Claude Code to build the page and run <strong>design-rules publish dist --name "Your design"</strong>. It prints the design's address here.</li>
              <li>For the next version: publish again from the same project, or with the same name. A name belongs to one design, so Claude Code asks you before adding a version to it.</li>
            </ol>
            <div><Button kind="ghost" size="md" onClick={() => { setMade(null); setCopied(false); setLabel('') }}>Done</Button></div>
          </div>
        ) : (
          <div className={base.tokenRow}>
            <TextInput id="work-token-label" labelText="Which machine is it for? (optional)" placeholder="Work laptop" maxLength={80} value={label} onChange={(e) => setLabel(e.target.value)} data-testid="work-token-label" />
            <Button
              kind="primary"
              size="md"
              disabled={create.isPending}
              data-testid="work-token-make"
              onClick={async () => {
                try {
                  setMade(await create.mutateAsync(label.trim() || null))
                } catch {
                  /* shown below */
                }
              }}
            >
              {create.isPending ? 'Making…' : 'Make a token'}
            </Button>
          </div>
        )}
        {create.isError && <InlineNotification hideCloseButton lowContrast kind="error" title="No token made" subtitle={friendlyMessage(create.error)} />}
        <h3 className={base.itemName}>Your tokens</h3>
        {!tokens.data && !tokens.isError && <SkeletonCard lines={2} />}
        {tokens.isError && <InlineNotification hideCloseButton lowContrast kind="error" title="Could not load" subtitle={friendlyMessage(tokens.error)} />}
        {tokens.data && tokens.data.tokens.length === 0 && <p className={base.itemText} data-testid="work-tokens-empty">You have no publish tokens yet.</p>}
        {tokens.data && tokens.data.tokens.length > 0 && (
          <TableContainer className={`${table.table} ${table.compact}`}>
            <Table size="sm" aria-label="Your publish tokens" data-testid="work-tokens">
              <TableHead>
                <TableRow>
                  <TableHeader>Token</TableHeader>
                  <TableHeader>Made</TableHeader>
                  <TableHeader>Last used</TableHeader>
                  <TableHeader><span className="cds--visually-hidden">Actions</span></TableHeader>
                </TableRow>
              </TableHead>
              <TableBody>
                {tokens.data.tokens.map((t) => (
                  <TableRow key={t.id}>
                    <TableCell>{t.label ? `${t.label}, ` : ''}ending {t.hint}</TableCell>
                    <TableCell>{day(t.createdAt)}</TableCell>
                    <TableCell>{day(t.lastUsedAt)}</TableCell>
                    <TableCell><Button kind="ghost" size="sm" data-testid={`work-token-revoke-${t.hint}`} onClick={() => setRevoking(t)}>Revoke<span className="cds--visually-hidden"> the token ending {t.hint}</span></Button></TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableContainer>
        )}
      </div>
    </Modal>
  )
}
