// Where each bubble's name goes on the impact map, so that names do not sit on each other or on other bubbles. Pure; in the map's own units.
export type Bubble = { id: string; x: number; y: number; r: number; label: string }
export type Label = { x: number; y: number; anchor: 'start' | 'end'; moved: boolean }
export type Box = { left: number; right: number; top: number; bottom: number }

const CHAR = 7.4 // a generous average width for one character of the name
export const LINE = 18
const GAP = 8
/** Offsets tried, nearest first. */
const SHIFTS = [0, -1, 1, -2, 2, -3, 3, -4, 4].map((n) => n * LINE)

export const boxOf = (l: Label, text: string): Box => {
  const width = text.length * CHAR
  const left = l.anchor === 'start' ? l.x : l.x - width
  return { left, right: left + width, top: l.y - LINE / 2, bottom: l.y + LINE / 2 }
}
const overlap = (a: Box, b: Box) => Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) * Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top))

/** A place for every bubble's name. Bubbles are placed in the order given (the most important first); each takes the nearest free spot on either side, or the least crowded one. */
export function placeLabels(bubbles: Bubble[], area: Box): Map<string, Label> {
  const circles = bubbles.map((b) => ({ id: b.id, box: { left: b.x - b.r, right: b.x + b.r, top: b.y - b.r, bottom: b.y + b.r } }))
  const taken: Box[] = []
  const out = new Map<string, Label>()
  for (const b of bubbles) {
    // To the right of the bubble, except far to the right of the map, where there is no room.
    const first = b.x > area.left + (area.right - area.left) * 0.7 ? ('end' as const) : ('start' as const)
    const sides = [first, first === 'start' ? ('end' as const) : ('start' as const)]
    let best: { label: Label; cost: number } | undefined
    for (const shift of SHIFTS) {
      for (const anchor of sides) {
        const label: Label = { x: anchor === 'start' ? b.x + b.r + GAP : b.x - b.r - GAP, y: b.y + shift, anchor, moved: shift !== 0 }
        const box = boxOf(label, b.label)
        const outside = box.left < area.left || box.right > area.right || box.top < area.top || box.bottom > area.bottom
        const cost = (outside ? 1e6 : 0) + taken.reduce((sum, t) => sum + overlap(box, t), 0) + circles.reduce((sum, c) => sum + (c.id === b.id ? 0 : overlap(box, c.box)), 0)
        if (!best || cost < best.cost) best = { label, cost }
      }
      if (best!.cost === 0) break
    }
    taken.push(boxOf(best!.label, b.label))
    out.set(b.id, best!.label)
  }
  return out
}
