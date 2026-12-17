// When to choose each page pattern, for the third card on its page (2026-12-17). Our own recommendations, not part of the pattern as shipped: a pattern
// added by the rules package shows that none is written until it has an entry here.
export const PATTERN_GUIDANCE: Record<string, { use: string[]; avoid: string[] }> = {
  'review-a-list': {
    use: [
      'People work through a queue of similar items and decide on each one.',
      'They need to narrow the list, or act on several items at once.',
      'The detail can be read and answered without leaving the list.',
    ],
    avoid: [
      'There is only one item to look at: give it a page of its own.',
      'The goal is to watch trends rather than make decisions: use Monitor performance.',
    ],
  },
  'monitor-performance': {
    use: [
      'People check how things are going on a regular rhythm, over a chosen time range.',
      'A few key figures say whether anything is wrong, with charts to explain why.',
      'What needs attention can be listed under the charts.',
    ],
    avoid: [
      'The main job is deciding on items one by one: use Review requests.',
      'There is too little history yet for a trend to mean anything.',
    ],
  },
}
