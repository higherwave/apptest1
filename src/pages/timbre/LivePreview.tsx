import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { previewDocument } from './previewDocument'
import styles from './Timbre.module.scss'

// The draft design system drawn on sample components. It is a separate document in a frame (nothing in it can reach the app, and nothing in the app styles it), so a draft theme
// never restyles Harmonic itself. The frame is as tall as what it shows, so there is no scrolling inside it for anyone to miss. For that the page may read the frame's height: the document
// is ours, built from values that were checked, and the frame still runs no scripts (the sandbox keeps everything but the shared origin off).
export function LivePreview({ values, title = 'Live preview of the draft design system', testId = 'timbre-preview' }: { values: Record<string, string>; title?: string; testId?: string }) {
  const doc = useMemo(() => previewDocument(values), [values])
  const frame = useRef<HTMLIFrameElement>(null)

  const measure = useCallback(() => {
    const d = frame.current?.contentDocument
    if (!d?.documentElement) return
    // The body's own height plus its margins, not the frame's: a frame taller than its page would otherwise never shrink.
    const h = Math.ceil(Math.max(d.body?.scrollHeight ?? 0, d.documentElement.offsetHeight))
    // Set on the element itself (+ the frame's own 1px border above and below), not as a style attribute in the markup.
    if (h > 0 && frame.current) frame.current.style.blockSize = `${h + 2}px`
  }, [])

  // The text wraps differently at another width, so the height is read again whenever the frame's width changes.
  useEffect(() => {
    const el = frame.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(() => measure())
    ro.observe(el)
    return () => ro.disconnect()
  }, [measure])

  return (
    <iframe
      ref={frame}
      className={styles.preview}
      title={title}
      srcDoc={doc}
      sandbox="allow-same-origin"
      scrolling="no"
      onLoad={measure}
      data-testid={testId}
    />
  )
}
