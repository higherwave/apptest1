import { Renew } from '@carbon/icons-react'
import { Button } from '@carbon/react'
import { useEffect, useRef, useState } from 'react'
import { ApiRequestError, friendlyMessage, type TimbrePrototype } from '../../api/client'
import { useCheckTimbrePrototype } from '../../api/hooks'
import styles from './Timbre.module.scss'

const WAIT_MS = 60_000 // checks are limited to ten a minute for each person
const plural = (n: number) => `${n} ${n === 1 ? 'prototype' : 'prototypes'}`

// Runs the rendered check on every prototype shown that has no picture yet, one at a time, so their scores and thumbnails fill in without opening each one.
export function CheckMissing({ prototypes }: { prototypes: TimbrePrototype[] }) {
  const check = useCheckTimbrePrototype()
  const [running, setRunning] = useState(false)
  const [note, setNote] = useState('')
  const [failed, setFailed] = useState<string[]>([])
  const stopped = useRef(false)
  useEffect(() => {
    stopped.current = false
    return () => { stopped.current = true }
  }, [])
  const missing = prototypes.filter((p) => p.status !== 'retired' && !p.check?.hasImage)

  const run = async () => {
    const queue = [...missing]
    const bad: string[] = []
    let done = 0
    setRunning(true)
    setFailed([])
    for (let i = 0; i < queue.length && !stopped.current; ) {
      setNote(`Checking ${i + 1} of ${queue.length}: ${queue[i].title}`)
      try {
        await check.mutateAsync(queue[i].id)
        done++
        i++
      } catch (err) {
        if (err instanceof ApiRequestError && err.status === 429) {
          setNote(`Checked ${done} of ${queue.length}. Waiting a minute before the rest: checks are limited to ten a minute.`)
          await new Promise((r) => setTimeout(r, WAIT_MS))
          continue
        }
        bad.push(`${queue[i].title}: ${friendlyMessage(err)}`)
        i++
        // Checking switched off: the rest would fail the same way.
        if (err instanceof ApiRequestError && err.status === 503) break
      }
    }
    setFailed(bad)
    setNote(`Checked ${plural(done)}.${bad.length ? ` ${bad.length} could not be checked.` : ''}`)
    setRunning(false)
  }

  if (!missing.length && !note) return null
  return (
    <div className={styles.checkMissing}>
      {(missing.length > 0 || running) && (
        <Button kind="tertiary" size="md" renderIcon={Renew} disabled={running} data-testid="gallery-check-missing" onClick={() => void run()}>
          {running ? 'Checking…' : `Check ${plural(missing.length)} without a picture`}
        </Button>
      )}
      <p className={styles.cardMeta} role="status" data-testid="gallery-check-note">{note}</p>
      {failed.length > 0 && (
        <ul className={styles.cardMeta} aria-label="Could not be checked">
          {failed.map((f) => <li key={f}>{f}</li>)}
        </ul>
      )}
    </div>
  )
}
