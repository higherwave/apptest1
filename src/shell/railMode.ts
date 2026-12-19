// The rail navigation experiment (2026-12-19): a left rail of apps with a page panel beside it, in place of the dark header. It is off unless someone turns it on,
// with ?nav=rail in the address (remembered in this browser) and off again with ?nav=header. To remove the experiment, delete this file, RailLayout, railNav and the
// few lines marked "rail" in AppShell and AccountPanel; nothing else depends on it.
import { useSyncExternalStore } from 'react'

const KEY = 'nav-mode'
const listeners = new Set<() => void>()
const read = () => {
  try {
    return localStorage.getItem(KEY) === 'rail'
  } catch {
    return false
  }
}

/** Reads ?nav=rail or ?nav=header from an address's query and remembers it. */
export function applyNavParam(search: string): void {
  const v = new URLSearchParams(search).get('nav')
  if (v !== 'rail' && v !== 'header') return
  try {
    if (v === 'rail') localStorage.setItem(KEY, 'rail')
    else localStorage.removeItem(KEY)
  } catch {
    return
  }
  listeners.forEach((f) => f())
}

if (typeof window !== 'undefined') applyNavParam(window.location.search)

export const useRailMode = (): boolean =>
  useSyncExternalStore(
    (cb) => {
      listeners.add(cb)
      return () => listeners.delete(cb)
    },
    read,
    () => false,
  )
