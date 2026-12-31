import { useState } from 'react'
import { Button, InlineNotification } from '@carbon/react'
import { useSearchParams } from 'react-router-dom'
import { friendlyMessage } from '../../api/client'
import { useAnswerMcpAuthorization, useMcpAuthorization } from '../../api/hooks'
import { SkeletonCard, SkeletonRegion } from '../../components/Skeletons'
import base from './Timbre.module.scss'

// /connect/authorize: where Claude on the web or in the desktop app sends a person to allow a connector (the OAuth authorization endpoint). The person is
// signed in as usual first. Allowing makes a one-time code and sends them back to Claude; the page never shows the code.

export function ConnectAuthorizePage() {
  const [params] = useSearchParams()
  const clientId = params.get('client_id') ?? ''
  const redirectUri = params.get('redirect_uri') ?? ''
  const info = useMcpAuthorization(clientId, redirectUri, !!clientId && !!redirectUri)
  const answer = useAnswerMcpAuthorization()
  const [sent, setSent] = useState(false)
  const respond = async (decision: 'allow' | 'deny') => {
    try {
      const out = await answer.mutateAsync({ clientId, redirectUri, codeChallenge: params.get('code_challenge') ?? '', codeChallengeMethod: params.get('code_challenge_method') ?? undefined, state: params.get('state') ?? undefined, decision })
      setSent(true)
      window.location.assign(out.redirectTo)
    } catch {
      /* shown below */
    }
  }
  return (
    <div className={base.page}>
      <h1 className={base.protoTitle}>Connect Claude</h1>
      {(!clientId || !redirectUri) && <InlineNotification hideCloseButton lowContrast kind="error" title="Not a connection request" subtitle="Start from the connector in Claude." />}
      {info.isPending && !!clientId && !!redirectUri && <SkeletonRegion label="Checking the connection"><SkeletonCard lines={3} /></SkeletonRegion>}
      {info.isError && <InlineNotification hideCloseButton lowContrast kind="error" title="This connection cannot be made" subtitle={friendlyMessage(info.error)} data-testid="mcp-authorize-error" />}
      {info.data && (
        <div className={base.connect} data-testid="mcp-authorize">
          <p className={base.connectText}>
            <strong>{info.data.connector}</strong> in Claude is asking to read the design system of <strong>{info.data.workspace}</strong>: its tokens, elements, components and page patterns,
            and to check a page against its rules.
          </p>
          <p className={base.connectText} data-testid="mcp-publish-notice">
            If you can edit Harmonic, it can also <strong>publish designs to Current work as you</strong>: a new design, or a new version of one, after asking you.
            To do that it sees a design's name, owner and version history. It cannot delete or approve anything, or see the rest of your workspace.
          </p>
          <p className={base.connectText}>You can disconnect at any time: an owner revokes the connector in Harmonic.</p>
          {answer.isError && <InlineNotification hideCloseButton lowContrast kind="error" title="Not sent" subtitle={friendlyMessage(answer.error)} />}
          <div className={base.actions}>
            <Button kind="primary" size="md" disabled={answer.isPending || sent} data-testid="mcp-allow" onClick={() => void respond('allow')}>{sent ? 'Returning to Claude…' : 'Allow'}</Button>
            <Button kind="ghost" size="md" disabled={answer.isPending || sent} data-testid="mcp-deny" onClick={() => void respond('deny')}>Cancel</Button>
          </div>
        </div>
      )}
    </div>
  )
}
