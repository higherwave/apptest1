import { useCallback, useMemo, useState, type ReactNode } from 'react'
import { useLocation } from 'react-router-dom'
import { getProjectStage, listProjects, listPulseTopics, listWorkDesigns } from '../api/client'
import { appFor } from '../shell/apps'
import { railAppFor } from '../shell/railNav'
import { useRailMode } from '../shell/railMode'
import { useMe } from '../api/hooks'
import { TourOverlay } from './TourOverlay'
import { readMemory, writeMemory, type TourMemory } from './storage'
import { TOURS, toursFor, tourById, type Tour, type TourStep } from './tours'
import { WelcomeDialog } from './WelcomeDialog'

import { TourContext, type TourApi } from './tourContext'

// The sample project the project tour follows: one that has come all the way to stories, so every step has something to show.
async function pickProject(): Promise<string | null> {
  const projects = await listProjects()
  const analyzed = projects.filter((p) => p.status === 'analyzed')
  for (const p of analyzed) {
    try {
      if ((await getProjectStage(p.id)).tabs.stories?.enabled) return p.id
    } catch {
      // try the next one
    }
  }
  return (analyzed[0] ?? projects[0])?.id ?? null
}

// The topic the Pulse tour opens: the strongest one, so its page has quotes, accounts and a score to show.
async function pickTopic(): Promise<string | null> {
  try {
    return (await listPulseTopics()).topics[0]?.id ?? null
  } catch {
    return null
  }
}

// The design the Current work tour opens: the newest, so its page has checks, approvals and a hand-off to show.
async function pickDesign(): Promise<string | null> {
  try {
    return (await listWorkDesigns({})).designs[0]?.id ?? null
  } catch {
    return null
  }
}

type Running = { tour: Tour; steps: TourStep[]; index: number }

// Holds the welcome screen and the running tour. The welcome screen opens by itself the first time a read-only visitor arrives, and any
// time from "Take a tour" in the header. What the browser remembers is a convenience only (see storage.ts).
export function TourProvider({ children }: { children: ReactNode }) {
  const me = useMe()
  const { pathname } = useLocation()
  const rail = useRailMode()
  const [memory, setMemory] = useState<TourMemory>(readMemory)
  const [asked, setAsked] = useState(false) // someone chose "Take a tour"
  const [running, setRunning] = useState<Running | null>(null)
  const [starting, setStarting] = useState(false)

  const remember = useCallback((change: Partial<TourMemory>) => {
    setMemory((m) => {
      const next = { ...m, ...change }
      writeMemory(next)
      return next
    })
  }, [])

  // The first visit of a read-only visitor (anonymous or signed in as a viewer) opens the welcome screen, unless they landed in an app with no tour (Resonance, Harmonic). People who can edit ask for it.
  const app = appFor(pathname).key
  const railKey = railAppFor(pathname)?.key
  const pulseOn = !!me.data?.features.pulse
  const offered = toursFor(app, rail, railKey).filter((t) => t.id !== 'pulse' || pulseOn)
  const firstVisit = me.data?.role === 'viewer' && !memory.welcomed && !pathname.startsWith('/sign-in') && offered.length > 0
  const welcome = (asked || firstVisit) && !running

  const closeWelcome = useCallback(() => {
    setAsked(false)
    remember({ welcomed: true })
  }, [remember])

  const start = useCallback(
    async (id: string) => {
      const tour = tourById(id)
      if (!tour) return
      setStarting(true)
      try {
        const project = tour.steps.some((s) => s.route.includes(':project')) ? await pickProject() : null
        const topic = tour.steps.some((s) => s.route.includes(':topic')) ? await pickTopic() : null
        const design = tour.steps.some((s) => s.route.includes(':design')) ? await pickDesign() : null
        // Without a sample project or topic the steps about it are left out, and the tour says so by ending early.
        const fill = (route: string) => route.replace(':project', project ?? '').replace(':topic', topic ?? '').replace(':design', design ?? '')
        const steps = tour.steps.filter((s) => (!s.route.includes(':project') || project) && (!s.route.includes(':topic') || topic) && (!s.route.includes(':design') || design) && (s.needs !== 'currentWork' || me.data?.currentWork)).map((s) => ({ ...s, route: fill(s.route) }))
        if (steps.length === 0) return
        setAsked(false)
        remember({ welcomed: true })
        setRunning({ tour, steps, index: 0 })
      } finally {
        setStarting(false)
      }
    },
    [me.data?.currentWork, remember],
  )

  // Finishing a tour (not skipping it) brings the welcome back so the other tour is one click away, until both have been taken.
  const end = useCallback(() => {
    if (running && running.index === running.steps.length - 1) {
      const finished = [...new Set([...memory.finished, running.tour.id])]
      remember({ finished })
      if (offered.some((t) => t.id !== running.tour.id && !finished.includes(t.id))) setAsked(true)
    }
    setRunning(null)
  }, [memory.finished, offered, remember, running])

  const api = useMemo<TourApi>(() => ({ openWelcome: () => setAsked(true), running: running !== null }), [running])

  return (
    <TourContext.Provider value={api}>
      {children}
      <WelcomeDialog open={welcome} app={app} tours={offered} name={rail && railKey ? (railAppFor(pathname)?.name ?? '') : undefined} finished={memory.finished} starting={starting} onStart={start} onClose={closeWelcome} />
      {running && (
        <TourOverlay
          key={`${running.tour.id}:${running.index}`}
          tour={running.tour}
          steps={running.steps}
          index={running.index}
          onBack={() => setRunning((r) => (r && r.index > 0 ? { ...r, index: r.index - 1 } : r))}
          onNext={() => setRunning((r) => (r && r.index < r.steps.length - 1 ? { ...r, index: r.index + 1 } : r))}
          onEnd={end}
        />
      )}
    </TourContext.Provider>
  )
}
