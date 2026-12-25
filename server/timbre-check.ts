// The real browser behind a rendered check: opens a prototype through the same guarded page seam the Design thumbnails use (capture.ts: public web addresses only, every request checked),
// reads the snapshot and takes the picture. The API only knows CheckService (timbre.ts), so tests use a stand-in and never start Chrome.
import { oneAtATime, shoot, withPage } from './capture.js'
import type { Env } from './db.js'
import { collect } from './timbre-collect.js'
import type { CheckService } from './timbre.js'

export function makeCheck(env: Env): CheckService {
  return (url, view) => oneAtATime(() => withPage(url, env, { allowPrivate: env.DESIGN_CAPTURE_ALLOW_PRIVATE === 'true', width: view?.width, scheme: view?.scheme }, async (page) => {
    const snapshot = await collect(page)
    const image = await shoot(page)
    return { snapshot, image: { type: image.type, data: image.data } }
  }))
}
