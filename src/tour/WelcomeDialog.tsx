import { ArrowRight, CheckmarkFilled } from '@carbon/icons-react'
import { Button, Modal } from '@carbon/react'
import brand from '../../brand/brand.json'
import { APPS, type AppKey } from '../shell/apps'
import type { Tour } from './tours'
import styles from './WelcomeDialog.module.scss'

type Props = { open: boolean; app: AppKey; tours: Tour[]; name?: string; finished: string[]; starting: boolean; onStart: (id: string) => void; onClose: () => void }

// The welcome screen (the Claude Design "1b signature dark panel", 2026-11-30): the story the demo tells on a dark panel at the left, the tours to pick from at the
// right. Opens on a read-only visitor's first visit and any time from "Take a tour" in the header. It is still Carbon's Modal (focus trap, Escape, the close button at the
// top right); only its header is emptied so the story panel can carry the title.
export function WelcomeDialog({ open, app, tours, name: shown, finished, starting, onStart, onClose }: Props) {
  const name = shown || APPS[app].name
  const timbre = tours.some((t) => t.app === 'timbre')
  const pulse = !timbre && (app === 'pulse' || (!!shown && tours.some((t) => t.id === 'pulse')))
  const firstTodo = tours.find((t) => !finished.includes(t.id))?.id
  return (
    <Modal open={open} passiveModal size="md" aria-label={`Welcome to ${name}`} onRequestClose={onClose} className={styles.dialog}>
      <div className={styles.layout}>
        <section className={styles.story}>
          <p className={styles.eyebrow}>Tour guides</p>
          <h2 className={styles.title}>Welcome to {name}</h2>
          <p className={styles.lead}>
            Meet Anchor CX, a company that makes software for customer-success teams. Its leaders wanted to know why customers had stopped trusting the account health score.
          </p>
          <p className={styles.lead}>
            {timbre
              ? 'Harmonic holds the design system Anchor CX builds from, checks every page against it, and carries a design from a first draft to code in the repository.'
              : pulse
              ? 'Pulse gathers what their customers say in Slack, sales notes, support tickets and calls, and ranks it, so the team knows what to study first.'
              : `${brand.appName} turns what customers say into themes, then requirements, then tickets ready for Jira.`}{' '}
            Everything here is a read-only sample.
          </p>
          <p className={styles.foot}>You can come back any time from Take a tour, at the top of the page.</p>
        </section>
        <section className={styles.pick}>
          <p className={styles.pickHead}>Pick a tour</p>
          <div className={styles.tours} role="list">
            {tours.map((t) => {
              const done = finished.includes(t.id)
              return (
                <div className={styles.tour} data-done={done} role="listitem" key={t.id}>
                  <div className={styles.top}>
                    <h3 className={styles.name}>{t.title}</h3>
                    <span className={styles.time}>About {t.minutes} minutes</span>
                  </div>
                  <p className={styles.summary}>{t.summary}</p>
                  <div className={styles.status}>
                    {done ? (
                      <span className={styles.done}>
                        <CheckmarkFilled size={16} aria-label="Finished" />
                        <span aria-hidden>Completed</span>
                      </span>
                    ) : (
                      <span className={styles.todo}>Not started</span>
                    )}
                    {done ? (
                      <Button kind="ghost" size="md" renderIcon={ArrowRight} disabled={starting} onClick={() => onStart(t.id)} data-testid={`start-${t.id}`}>
                        Take it again
                      </Button>
                    ) : t.id === firstTodo ? (
                      <Button kind="primary" size="md" disabled={starting} onClick={() => onStart(t.id)} data-testid={`start-${t.id}`}>
                        Start tour
                      </Button>
                    ) : (
                      <Button kind="ghost" size="md" renderIcon={ArrowRight} disabled={starting} onClick={() => onStart(t.id)} data-testid={`start-${t.id}`}>
                        Start tour
                      </Button>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
          <Button kind="ghost" size="md" className={styles.explore} onClick={onClose} data-testid="welcome-skip">
            Explore on my own
          </Button>
        </section>
      </div>
    </Modal>
  )
}
