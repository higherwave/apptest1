// Reads the facts a rendered check needs off a live page (see Snapshot in timbre-rules.ts). The reader's text lives in the rules package (packages/rules/src/collect.ts) so that a team's
// runner (design-rules monitor) reads pages with exactly the same one. It reads colors, sizes, roles and names; it never returns the words on the page.
import type { Page } from 'puppeteer-core'
import { COLLECT_SOURCE } from '@higherwave/design-rules'
import type { Snapshot } from './timbre-rules.js'

export { COLLECT_SOURCE } from '@higherwave/design-rules'

/** Reads the snapshot off an open page. */
export async function collect(page: Page): Promise<Snapshot> {
  return (await page.evaluate(COLLECT_SOURCE)) as Snapshot
}
