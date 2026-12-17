import { useEffect, useRef, useState } from 'react'
import type { PatternNode, PropValue, SlotState } from '@higherwave/design-rules'
import { readFrame, type RenderMessage, type SystemId } from '../../previews/protocol'
import styles from './SystemBrowser.module.scss'

// A slot drawn by a real bundle of one design system's components (preview/<system>.html), in a frame sandboxed without same-origin: the
// preview cannot reach the app, its cookies or its API. What to draw is posted to it (protocol.ts); it answers with its height, so the frame
// is as tall as the drawing and nothing scrolls inside it.
// Without same-origin, everything the frame loads is a cross-origin request from origin "null", with no Referer. Production allows that for its
// public files (/assets, vercel.json). The dev server cannot tell its own frames' requests from another site's that way and rightly refuses
// them, so in development only the frame keeps the app's origin; the protocol is the same, and the production build is the one checked.
const SANDBOX = import.meta.env.DEV ? 'allow-scripts allow-same-origin' : 'allow-scripts'

export function SlotFrame({ system, slot, state, props, nested, page, values, title, still }: {
  system: SystemId
  slot: string
  /** A whole page to draw instead of one slot: a page pattern's slots with their data filled in. */
  page?: PatternNode[]
  state: SlotState
  props: Record<string, PropValue>
  nested?: PatternNode[]
  values: Record<string, string>
  title: string
  /** A picture of a page, not one to use: it takes no focus. */
  still?: boolean
}) {
  const frame = useRef<HTMLIFrameElement>(null)
  const [ready, setReady] = useState(false)

  // One frame per system: the caller keys it by system, so a new frame starts not ready.
  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (!frame.current || e.source !== frame.current.contentWindow) return
      const m = readFrame(e.data)
      if (m?.type === 'ready') setReady(true)
      if (m?.type === 'height') frame.current.style.blockSize = `${Math.ceil(m.h) + 2}px`
    }
    window.addEventListener('message', onMessage)
    return () => window.removeEventListener('message', onMessage)
  }, [])

  useEffect(() => {
    if (!ready || !frame.current?.contentWindow) return
    const message: RenderMessage = page ? { harmonic: 1, type: 'render', slot, state, props, page, values } : { harmonic: 1, type: 'render', slot, state, props, children: nested, values }
    // The frame's origin is opaque (sandboxed), so there is no origin to name; what is sent is sample data and design-token values only.
    frame.current.contentWindow.postMessage(message, '*')
  }, [ready, slot, state, props, nested, page, values])

  return (
    <iframe
      ref={frame}
      src={`/preview/${system}.html`}
      title={title}
      sandbox={SANDBOX}
      allow={still ? undefined : "focus-without-user-activation"}
      tabIndex={still ? -1 : undefined}
      className={styles.slotFrame}
      data-ready={ready}
      data-testid={still ? 'timbre-pattern-thumb' : 'timbre-slot-preview'}
    />
  )
}
