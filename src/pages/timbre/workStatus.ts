// Current work's standing, in words and tag colours (David, 2026-12-17): a design is in review until a version is marked final. Set aside is not a
// standing to choose but a way to tidy the list; the stored status still holds it ('exploring' and 'in_review' both mean not set aside).
export const WORK_FILTERS = [
  { value: 'in_review', label: 'In review' },
  { value: 'final', label: 'Final' },
  { value: 'set_aside', label: 'Set aside' },
] as const
