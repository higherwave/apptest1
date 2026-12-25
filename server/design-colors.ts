// The colours of a workspace's design system, in one list: Harmonic's check holds a page to it and the hosted connector hands it out, so a page built
// from what the connector says passes. It is the latest (or a pinned) released version's core colours, plus, where the workspace's system is Carbon,
// the theme tokens of its rule pack in light and dark. Old colours a token replaced are not in it.
import type { Queryable } from './db.js'
import { THEME_COLORS } from './generated/theme-colors.js'
import { CORE_ITEMS, resolve, resolveDark, type Overrides } from './timbre-core.js'

export type DesignColor = { name: string; value: string; dark?: string }

export async function designColors(db: Queryable, workspaceId: string, version?: number | null, scheme: 'light' | 'dark' = 'light'): Promise<{ colors: DesignColor[]; fontFamily: string; version: number | null }> {
  const row = (
    version === undefined
      ? await db.query('select number, overrides from core.timbre_versions where workspace_id = $1 order by number desc limit 1', [workspaceId])
      : await db.query('select number, overrides from core.timbre_versions where workspace_id = $1 and number = $2', [workspaceId, version ?? -1])
  ).rows[0]
  const values = resolve((row?.overrides ?? {}) as Overrides)
  const system = (await db.query('select system from core.timbre_imports where workspace_id = $1 and submitted_at is not null order by submitted_at desc limit 1', [workspaceId])).rows[0]?.system ?? 'carbon'
  const colors: DesignColor[] = CORE_ITEMS.filter((i) => i.type === 'color').map((i) => ({ name: i.id, value: values[i.id] }))
  if (system === 'carbon') {
    for (const t of THEME_COLORS) colors.push({ name: t.token, value: (t.from && values[t.from]) || t.value, ...(t.dark ? { dark: t.dark } : {}) })
  }
  // A page checked in the dark theme may use the dark values as well as the light ones (white text on a dark page, a shared brand colour), so they are added, not swapped.
  if (scheme === 'dark') for (const [id, value] of Object.entries(resolveDark((row?.overrides ?? {}) as Overrides))) colors.push({ name: `dark:${id}`, value })
  return { colors, fontFamily: values['font-sans'], version: row?.number ?? null }
}

/** The rule pack's tokens as the connector serves them: each colour with its value, and without the list of old colours, which reads like a palette. */
export function withColorValues(tokens: Record<string, any>, section: string, design: { colors: DesignColor[]; fontFamily: string }) {
  const { fromPrototype: _old, ...rest } = tokens[section] ?? {}
  return {
    currentValues: {
      note: 'These are the current values. A design published to Current work is a built page: declare the ones you use as CSS variables, and use no other colour. Harmonic’s check allows exactly these.',
      fontFamily: design.fontFamily,
      colors: design.colors,
    },
    ...tokens,
    [section]: rest,
  }
}
