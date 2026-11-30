import { useMemo } from 'react'
import { previewDocument } from './previewDocument'
import styles from './Timbre.module.scss'

// The draft design system drawn on sample components. It is a separate document in a frame (nothing in it can reach the app, and nothing in the app styles it), so a draft theme
// never restyles Timbre itself.
export function LivePreview({ values }: { values: Record<string, string> }) {
  const doc = useMemo(() => previewDocument(values), [values])
  return <iframe className={styles.preview} title="Live preview of the draft design system" srcDoc={doc} sandbox="" data-testid="timbre-preview" />
}
