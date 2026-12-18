import styles from './LiveStatus.module.scss'

// A line a screen reader announces when something changed without the page moving ("Sam is now an editor"): a polite live region, visible only to
// assistive technology. Keep it mounted and change its text; a region added with its text already in it is often not read.
export function LiveStatus({ message }: { message: string }) {
  return <p className={styles.live} role="status" aria-live="polite">{message}</p>
}
