// Current work, slice 2: what a version's pin (the released design system version it was built on) means now. A design may be affected by a
// pending update, so a newer version that is released, in review or in the draft is said plainly, before anyone hands the design on.
export type DesignSystemState = { released: number | null; inReview: number | null; draftChanged: boolean }
export type PinNotice = { kind: 'warning' | 'info'; title: string; text: string }

export function pinNotice(pin: number | null, ds: DesignSystemState): PinNotice | null {
  if (pin === null) {
    return ds.released === null
      ? null
      : { kind: 'warning', title: 'Not pinned', text: `This version was uploaded before any design system version was released. Version ${ds.released} is released now.` }
  }
  if (ds.released !== null && ds.released > pin) return { kind: 'warning', title: 'Newer design system', text: `Built on version ${pin}; version ${ds.released} is released.` }
  if (ds.inReview !== null && ds.inReview > pin) return { kind: 'warning', title: 'Update in review', text: `Built on version ${pin}; version ${ds.inReview} is in review.` }
  if (ds.draftChanged) return { kind: 'info', title: 'Draft changes', text: `Built on version ${pin}; the design system draft has changes that are not released yet.` }
  return null
}
