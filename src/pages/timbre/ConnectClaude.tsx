import { useState } from 'react'
import { Button, InlineNotification, Modal, Tag, TextInput } from '@carbon/react'
import { friendlyMessage, type McpClient } from '../../api/client'
import { useCreateMcpClient, useMcpClients, useRevokeMcpClient } from '../../api/hooks'
import base from './Timbre.module.scss'

// Current work, slice 12: connecting Claude on the web or in the desktop app to Harmonic's design system. Owners make the connector's credentials here;
// designers then add a custom connector in Claude with the server address, client ID and secret and allow it when Claude asks them to sign in.
// Claude Code and editors do not use this: they use the local design-rules server.

const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : 'Never')

function Copy({ id, label, value, testid }: { id: string; label: string; value: string; testid: string }) {
  const [copied, setCopied] = useState(false)
  return (
    <div className={base.tokenRow}>
      <TextInput id={id} labelText={label} value={value} readOnly data-testid={testid} />
      <Button kind="tertiary" size="md" onClick={() => navigator.clipboard?.writeText(value).then(() => setCopied(true), () => setCopied(false))}>{copied ? 'Copied' : 'Copy'}</Button>
    </div>
  )
}

export function ConnectClaudeDialog({ onClose }: { onClose: () => void }) {
  const clients = useMcpClients()
  const create = useCreateMcpClient()
  const revoke = useRevokeMcpClient()
  const [label, setLabel] = useState('')
  const [made, setMade] = useState<(McpClient & { clientSecret: string }) | null>(null)
  const [revoking, setRevoking] = useState<McpClient | null>(null)
  const server = `${window.location.origin}/api/v1/mcp`

  if (revoking) {
    return (
      <Modal
        open
        danger alert
        size="sm"
        modalLabel="Connect Claude"
        modalHeading={`Revoke ${revoking.label ?? 'this connector'}?`}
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
        <p className={base.connectText}>Everyone connected through it is disconnected at once, and Claude stops being able to read the design system or publish with it. Nothing in Harmonic changes.</p>
        {revoke.isError && <InlineNotification hideCloseButton lowContrast kind="error" title="Not revoked" subtitle={friendlyMessage(revoke.error)} />}
      </Modal>
    )
  }

  return (
    <Modal open size="md" modalLabel="Current work" modalHeading="Connect Claude" passiveModal onRequestClose={onClose} data-testid="mcp-connect">
      <div className={base.connect}>
        <p className={base.connectText}>
          Designers using Claude on the web or in the desktop app can read Harmonic's design system (tokens, components, slots and page patterns) and check a page
          against its rules, and publish a design to Current work, without a repo or a token. Owners and editors publish as themselves; viewers can only read.
          Nothing is deleted or approved through it. Claude Code and editors use the local design-rules server instead and cannot connect here.
        </p>
        {made ? (
          <div className={base.connect} data-testid="mcp-made">
            <p className={base.connectText}>Copy the client secret now. It is not shown again; if it is lost, make new credentials and revoke these.</p>
            <Copy id="mcp-server" label="Server address" value={server} testid="mcp-server" />
            <Copy id="mcp-client-id" label="Client ID" value={made.clientId} testid="mcp-client-id" />
            <Copy id="mcp-client-secret" label="Client secret" value={made.clientSecret} testid="mcp-client-secret" />
            <ol className={base.steps}>
              <li>In Claude, open the connector settings and add a <strong>custom connector</strong>. Paste the server address.</li>
              <li>In its advanced settings, enter the client ID and client secret.</li>
              <li>Connect. Claude opens Harmonic's sign-in; sign in and choose <strong>Allow</strong>.</li>
            </ol>
            <div><Button kind="ghost" size="md" onClick={() => { setMade(null); setLabel('') }}>Done</Button></div>
          </div>
        ) : (
          <div className={base.tokenRow}>
            <TextInput id="mcp-label" labelText="What is it for? (optional)" placeholder="Design team" maxLength={80} value={label} onChange={(e) => setLabel(e.target.value)} data-testid="mcp-label" />
            <Button
              kind="primary"
              size="md"
              disabled={create.isPending}
              data-testid="mcp-make"
              onClick={async () => {
                try {
                  setMade(await create.mutateAsync(label.trim() || null))
                } catch {
                  /* shown below */
                }
              }}
            >
              {create.isPending ? 'Making…' : 'Make credentials'}
            </Button>
          </div>
        )}
        {create.isError && <InlineNotification hideCloseButton lowContrast kind="error" title="Not made" subtitle={friendlyMessage(create.error)} />}
        {clients.data && clients.data.clients.length > 0 && (
          <ul className={base.steps} data-testid="mcp-clients" aria-label="Connectors">
            {clients.data.clients.map((c) => (
              <li key={c.id}>
                <strong>{c.label ?? 'Connector'}</strong> <Tag type="outline" size="sm">{c.clientId.slice(0, 8)}…, secret ending {c.hint}</Tag>
                {` Made ${day(c.createdAt)}. ${c.connections} ${c.connections === 1 ? 'person' : 'people'} connected; last used ${day(c.lastUsedAt)}. `}
                <Button kind="danger--ghost" size="sm" onClick={() => setRevoking(c)}>Revoke<span className="cds--visually-hidden"> {c.label ?? 'connector'}</span></Button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Modal>
  )
}
