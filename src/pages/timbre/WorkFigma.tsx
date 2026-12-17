import { type WorkVersion } from '../../api/client'
import styles from './CurrentWork.module.scss'

// Figma was a one-way backup a designer recorded per version (slice 10). Sending from here was removed on 2026-12-17: the full view opens a design as a
// page of its own, which a Figma import plugin can capture. What was recorded before still shows.

const when = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })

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
