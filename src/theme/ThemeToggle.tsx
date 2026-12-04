import { Toggle } from '@carbon/react'
import { setMode, useMode } from './mode'
import styles from './ThemeToggle.module.scss'

// "Dark mode" in the account panel (and the demo visitor's panel): one switch, kept in this browser. Light is what everyone starts with.
export function ThemeToggle() {
  const mode = useMode()
  return (
    <div className={styles.row}>
      <Toggle
        id="dark-mode-toggle"
        data-testid="dark-mode-toggle"
        size="sm"
        labelText="Dark mode"
        hideLabel={false}
        labelA="Off"
        labelB="On"
        toggled={mode === 'dark'}
        onToggle={(on: boolean) => setMode(on ? 'dark' : 'light')}
      />
    </div>
  )
}
