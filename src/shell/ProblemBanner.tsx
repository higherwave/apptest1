import { useState, useSyncExternalStore } from 'react'
import { PageBanner } from './PageBanner'
import { dismissProblems, getProblems, levelOf, problemsText, subscribeProblems, summaryOf } from './problems'
import styles from './ProblemBanner.module.scss'

// A bar fixed above the app header whenever the browser met a problem (see problems.ts). Red for a script error, yellow for a failed
// request. It says what happened and what to do in plain words (summaryOf); the technical message is in Copy details. It sits above everything and the header moves down by its height (--at-error-banner), so nothing is covered. Lives in its own
// React root so it still shows when the app itself fails.
const setHeight = (rem: number) => document.documentElement.style.setProperty('--at-error-banner', `${rem}rem`)

export function ProblemBanner() {
  const list = useSyncExternalStore(subscribeProblems, getProblems)
  const [copied, setCopied] = useState(false)

  if (!list.length) return null
  const latest = list[list.length - 1]
  const level = levelOf(list)
  const total = list.reduce((n, p) => n + p.count, 0)
  // A script error outranks a failed request, as the colour does: the bar speaks about the latest problem of that kind.
  const summary = summaryOf([...list].reverse().find((p) => p.kind === level) ?? latest)
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(problemsText(list, window.location.pathname + window.location.search))
      setCopied(true)
      window.setTimeout(() => setCopied(false), 2000)
    } catch {
      // No clipboard access: the details stay in the console for whoever needs them.
      console.warn(problemsText(list, window.location.pathname))
    }
  }
  return (
    <PageBanner
      kind={level === 'script' ? 'error' : 'warning'}
      title={summary.headline}
      message={`${summary.advice}${total > 1 ? ` (${total} problems)` : ''}`}
      action={{ label: copied ? 'Copied' : 'Copy details', onClick: copy }}
      onDismiss={dismissProblems}
      onHeight={setHeight}
      className={styles.problem}
      level={level}
      testId="problem-banner"
    />
  )
}
