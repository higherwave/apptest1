import { Button } from '@carbon/react'
import { setMode, useMode } from './mode'
import styles from './ThemeSwitch.module.scss'

// "Dark | Light" in the app header, left of the account picture: two small buttons, the one in use filled. Light is what everyone starts with; the choice is kept in this browser.
export function ThemeSwitch({ onLight = false }: { onLight?: boolean }) {
  const mode = useMode()
  return (
    <div className={`${styles.switch}${onLight ? ` ${styles.onLight}` : ''}`} role="group" aria-label="Colour mode" data-testid="theme-switch">
      <Button kind="ghost" size="sm" className={styles.option} aria-pressed={mode === 'dark'} data-testid="theme-dark" onClick={() => setMode('dark')}>
        Dark
      </Button>
      <Button kind="ghost" size="sm" className={styles.option} aria-pressed={mode === 'light'} data-testid="theme-light" onClick={() => setMode('light')}>
        Light
      </Button>
    </div>
  )
}
