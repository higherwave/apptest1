// The preview host's Vercel function (Build Output API, written by build.mjs). It serves uploaded Current work versions through their links,
// and nothing else, using the same code the app's tests run (server/current-work-serve.ts). It is its own Vercel project on its own registrable
// domain, so the app's cookies never reach uploaded pages and the app's security headers (vercel.json) never apply to them.
//
// Settings (Vercel project settings, never in the repo):
//   PREVIEW_DATABASE_URL        a login for the role sf_preview (migration 0111; db/preview-role.mjs makes it): it can read only the link columns
//   BLOB_READ_WRITE_TOKEN       the private Blob store, added when the store is connected to this project
//   CURRENT_WORK_PREVIEW_HOST   the host this answers on, e.g. previews.example.app (any other host gets a 404)
//   CURRENT_WORK_APP_ORIGINS    the app's address(es), space separated, allowed to show these pages in a frame
import { getRequestListener } from '@hono/node-server'
import pg from 'pg'
import { BlobStore } from '../../server/current-work-store.js'
import { createPreviewApp } from '../../server/current-work-serve.js'

const env = process.env
const ORIGIN = /^https:\/\/(\*\.)?[a-z0-9.-]+(:\d+)?$/i
const origins = (env.CURRENT_WORK_APP_ORIGINS ?? '').split(/\s+/).filter(Boolean)
const missing = ['PREVIEW_DATABASE_URL', 'BLOB_READ_WRITE_TOKEN', 'CURRENT_WORK_PREVIEW_HOST', 'CURRENT_WORK_APP_ORIGINS'].filter((k) => !env[k])
const badOrigin = origins.find((o) => !ORIGIN.test(o))

function build() {
  // Settings missing or malformed: answer every request with the same plain 404 and say why in the log (names only, never values).
  if (missing.length || badOrigin) {
    console.error(`preview host: not configured (${missing.length ? `missing ${missing.join(', ')}` : 'CURRENT_WORK_APP_ORIGINS has an address that is not https://host'})`)
    return createPreviewApp({ previewHost: '\u0000', appOrigin: "'none'", store: new BlobStore(''), platformDb: () => ({ query: async () => ({ rows: [] }) }) })
  }
  // A small pool per function instance; Neon's pooled address does the real pooling.
  const pool = new pg.Pool({ connectionString: env.PREVIEW_DATABASE_URL, max: 2, idleTimeoutMillis: 10_000 })
  pool.on('error', (err) => console.error(`preview host: database ${err.name}`))
  return createPreviewApp({
    previewHost: env.CURRENT_WORK_PREVIEW_HOST!,
    appOrigin: origins.join(' '),
    store: new BlobStore(env.BLOB_READ_WRITE_TOKEN!),
    platformDb: () => pool,
  })
}

const app = build()
app.onError((err) => {
  // Log the kind of failure only: never a token, a path or a database detail.
  console.error(`preview host: ${err.name}`)
  return new Response('Not available', { status: 503, headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' } })
})
export default getRequestListener(app.fetch)
