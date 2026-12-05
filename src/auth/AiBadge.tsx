import { Tag } from '@carbon/react'
import { useAiStatus } from '../api/hooks'

// Whether the AI steps run on the live model or on the built-in simulation. Only an owner sees it, in the account panel.
export function AiBadge() {
  const ai = useAiStatus()
  if (!ai.data) return null
  return (
    <Tag size="sm" type={ai.data.mode === 'live' ? 'blue' : 'gray'}>
      {ai.data.mode === 'live' ? 'AI: live' : 'AI: simulated'}
    </Tag>
  )
}
