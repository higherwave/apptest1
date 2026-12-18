import { Tag } from '@carbon/react'
import type { ReactNode } from 'react'
import styles from './StatusTag.module.scss'

// A status as a tag. Carbon's Tag has no amber, so warning is drawn here with the theme's yellow tint and its readable text color (contrast checked in
// the token registry); the other kinds are Carbon's own types. The status words carry the meaning, never the color alone.
export type StatusKind = 'neutral' | 'info' | 'success' | 'warning' | 'error'
const TYPE = { neutral: 'gray', info: 'blue', success: 'green', warning: 'gray', error: 'red' } as const

export function StatusTag({ kind = 'neutral', size = 'sm', children }: { kind?: StatusKind; size?: 'sm' | 'md'; children: ReactNode }) {
  return <Tag type={TYPE[kind]} size={size} className={kind === 'warning' ? styles.warning : undefined}>{children}</Tag>
}
