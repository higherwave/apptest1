// Light or dark. Light is the default and nothing follows the system: a person turns dark on in the account panel, and the choice is kept in this browser.
import { useSyncExternalStore } from 'react'

export type Mode = 'light' | 'dark'
export const MODE_KEY = 'signal-flow-theme'

export function readMode(): Mode {
  try {
    return localStorage.getItem(MODE_KEY) === 'dark' ? 'dark' : 'light'
  } catch {
    return 'light'
  }
}

const listeners = new Set<() => void>()

// Sets the attribute the dark tokens hang on (index.html does the same before the first paint) and tells the colour-scheme of native controls.
export function applyMode(mode: Mode) {
  document.documentElement.setAttribute('data-theme', mode)
  document.documentElement.style.colorScheme = mode
}

export function setMode(mode: Mode) {
  try {
    localStorage.setItem(MODE_KEY, mode)
  } catch {
    /* a browser that will not keep it still switches for this visit */
  }
  applyMode(mode)
  listeners.forEach((l) => l())
}

export function useMode(): Mode {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb)
      window.addEventListener('storage', cb)
      return () => {
        listeners.delete(cb)
        window.removeEventListener('storage', cb)
      }
    },
    readMode,
    () => 'light',
  )
}
