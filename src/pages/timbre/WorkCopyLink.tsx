import { useState } from 'react'
import { Button, Modal, TextInput } from '@carbon/react'
import { Copy } from '@carbon/icons-react'
import base from './Timbre.module.scss'

// The addresses to paste into Jira, Confluence or a requirement. Both are Harmonic's own, behind sign-in, and do not expire: one always shows the
// design's newest version, the other stays on this version and says when a newer one exists.
export function WorkCopyLink({ designId, versionId, number }: { designId: string; versionId: string; number: number }) {
  const [open, setOpen] = useState(false)
  const [copied, setCopied] = useState<string | null>(null)
  const origin = window.location.origin
  const links = [
    { key: 'latest', label: 'Always the latest version', url: `${origin}/timbre/work/${designId}/view` },
    { key: 'version', label: `Version ${number} only (for example, what was approved)`, url: `${origin}/timbre/work/versions/${versionId}/view` },
  ]
  return (
    <>
      <Button kind="tertiary" size="md" hasIconOnly renderIcon={Copy} iconDescription="Copy link" data-testid="work-copy-link" onClick={() => { setCopied(null); setOpen(true) }} />
      <Modal open={open} size="sm" passiveModal modalHeading="Copy link" modalLabel="Current work" onRequestClose={() => setOpen(false)}>
        <div className={base.connect}>
          <p className={base.connectText}>Anyone in your company who can view Harmonic can open these. They sign in first, and the address does not expire.</p>
          {links.map((l) => (
            <div key={l.key} className={base.tokenRow}>
              <TextInput id={`work-link-${l.key}`} labelText={l.label} value={l.url} readOnly data-testid={`work-link-${l.key}`} />
              <Button kind="tertiary" size="md" onClick={() => navigator.clipboard?.writeText(l.url).then(() => setCopied(l.key), () => setCopied(null))}>
                {copied === l.key ? 'Copied' : 'Copy'}<span className="cds--visually-hidden"> the link to {l.label}</span>
              </Button>
            </div>
          ))}
        </div>
      </Modal>
    </>
  )
}
