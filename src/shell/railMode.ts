// The rail navigation (2026-12-19): a left rail of apps with a page panel beside it, in place of the dark header. It is the default since 2026-12-19. ?nav=header
// brings the old header back in this browser (remembered) and ?nav=rail returns to the rail; VITE_NAV_DEFAULT=header makes the header the default of a build (the
// browser tests that still check the header use it). The header's code stays until it is removed on purpose.
import { useSyncExternalStore } from 'react'

const KEY = 'nav-mode'
const listeners = new Set<() => void>()
const DEFAULT_RAIL = import.meta.env.VITE_NAV_DEFAULT !== 'header'
const read = () => {
  try {
    const stored = localStorage.getItem(KEY)
    return stored === 'rail' ? true : stored === 'header' ? false : DEFAULT_RAIL
  } catch {
    return DEFAULT_RAIL
  }
}

/** Reads ?nav=rail or ?nav=header from an address's query and remembers it. */
export function applyNavParam(search: string): void {
  const v = new URLSearchParams(search).get('nav')
  if (v !== 'rail' && v !== 'header') return
  try {
    localStorage.setItem(KEY, v)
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
    () => DEFAULT_RAIL,
  )
