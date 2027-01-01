import type { MouseEvent } from 'react'
import styles from './RailLayout.module.scss'

export type PanelLink = { key: string; label: string; to: string; current?: boolean }

// The links of the rail's page panel (Harmonic's side navigation): one list, optionally under a short label that names it. The current page is marked.
export function PanelLinks({ items, label, onGo }: { items: PanelLink[]; label?: string; onGo: (to: string) => (event: MouseEvent) => void }) {
  return (
    <div className={styles.pages} role={label ? 'group' : undefined} aria-label={label}>
      {label && <p className={styles.groupLabel}>{label}</p>}
      {items.map((i) => (
        <a key={i.key} href={i.to} data-label={i.label} aria-current={i.current ? 'page' : undefined} className={styles.page} onClick={onGo(i.to)}>
          {i.label}
        </a>
      ))}
    </div>
  )
}
