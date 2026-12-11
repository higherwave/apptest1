import { Button } from '@carbon/react'
import { useNavigate } from 'react-router-dom'
import { PageHero } from '../../shell/PageHero'
import styles from './Timbre.module.scss'

// Anyone Harmonic is not for sees the page that does not exist: the server answers 404 to them too.
export function TimbreNotFound() {
  return (
    <div>
      <PageHero title="Page not found" description="There is nothing at this address." variant="wave" graphic="harmonic" />
    </div>
  )
}

// While Harmonic is off, an owner who opens this address (nothing in the app links here) is pointed to the switch in Settings, Apps.
export function TimbreOff() {
  const navigate = useNavigate()
  return (
    <div>
      <PageHero title="Harmonic" description="Your design system, in use. It is switched off for this workspace." variant="wave" graphic="harmonic" />
      <section className={styles.off} aria-label="Harmonic is off" data-testid="timbre-off">
        <p className={styles.itemText}>Turn Harmonic on under Settings, Apps. Turning it off again hides it from everyone, and nothing is deleted.</p>
        <Button kind="tertiary" size="md" data-testid="timbre-off-settings" onClick={() => navigate('/settings/apps')}>Open Settings, Apps</Button>
      </section>
    </div>
  )
}
