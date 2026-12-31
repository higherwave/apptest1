import { ActionableNotification } from '@carbon/react'
import { useEffect, useRef } from 'react'
import styles from './PageBanner.module.scss'

type Props = {
  kind: 'info' | 'success' | 'warning' | 'error'
  title: string
  message: string
  action?: { label: string; onClick: () => void }
  /** Given when the banner can be closed. */
  onDismiss?: () => void
  dismissLabel?: string
  /** Given for a bar fixed above the whole app: told its height in rem (0 once it is gone), so what is below can move down. */
  onHeight?: (rem: number) => void
  className?: string
  testId?: string
  /** A finer grade than the kind, for tests and styles. */
  level?: string
}

// Something about the whole page, said until it is dealt with: Carbon's notification, without taking focus. Errors are announced as alerts, the rest as status.
export function PageBanner({ kind, title, message, action, onDismiss, dismissLabel = 'Dismiss', onHeight, className, testId, level }: Props) {
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const el = ref.current
    if (!onHeight || !el) return
    const measure = () => onHeight(el.getBoundingClientRect().height / 16)
    measure()
    const watcher = new ResizeObserver(measure)
    watcher.observe(el)
    return () => {
      watcher.disconnect()
      onHeight(0)
    }
  }, [onHeight])

  return (
    <div ref={ref} className={[styles.banner, onHeight && styles.fixed, className].filter(Boolean).join(' ')} data-testid={testId} data-level={level}>
      <ActionableNotification
        inline
        lowContrast
        hasFocus={false}
        closeOnEscape={false}
        role={kind === 'error' ? 'alert' : 'status'}
        kind={kind}
        title={title}
        subtitle={message}
        actionButtonLabel={action?.label ?? ''}
        onActionButtonClick={action?.onClick}
        hideCloseButton={!onDismiss}
        aria-label={dismissLabel}
        onClose={() => false}
        onCloseButtonClick={onDismiss}
      />
    </div>
  )
}
