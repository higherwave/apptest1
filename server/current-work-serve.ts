// The preview host: serves an uploaded design version to whoever holds its link. Its own small app, deployed apart from the main one (the app's
// headers, content security policy and X-Frame-Options would otherwise apply), on a registrable domain of its own: the app's sign-in cookies
// belong to its whole parent domain (server/auth.ts), so any subdomain of it would receive them. Rules it keeps:
//   - Only GET /p/<token>/<path> answers, and only on CURRENT_WORK_PREVIEW_HOST. Every other host, path and method is the same plain 404, and so
//     are unknown, expired and revoked links and missing files: nothing can be probed.
//   - Every answer is `sandbox allow-scripts` without allow-same-origin: the page runs in an opaque origin even when opened directly, so it
//     cannot read cookies or storage (checked in Chrome in the slice 1 spike). `connect-src 'none'`: no network from the page. Inline script and
//     style are allowed because prototypes use them; the sandbox is what contains them.
//   - `Access-Control-Allow-Origin: *`: in an opaque origin a page's own fonts are cross-origin requests and fail without it (seen in the spike).
//     The token is the capability, so it gives away nothing.
import { Hono } from 'hono'
import type { Queryable } from './db.js'
import { storeKey, typeOf, type FileStore } from './current-work-store.js'
import { versionForToken } from './current-work.js'

export type PreviewOptions = { previewHost: string; appOrigin: string; store: FileStore; platformDb: () => Queryable }

/** A request path inside a version, or null when it tries to leave it. A folder means its index.html. */
export function servedPath(raw: string): string | null {
  let p: string
  try {
    p = decodeURIComponent(raw)
  } catch {
    return null
  }
  if (p.includes('\0') || p.includes('\\')) return null
  const parts = p.split('/').filter((s) => s !== '' && s !== '.')
  if (parts.some((s) => s === '..' || s.startsWith('.'))) return null
  const out = parts.join('/')
  return out === '' ? 'index.html' : p.endsWith('/') ? `${out}/index.html` : out
}

export function createPreviewApp(o: PreviewOptions) {
  const app = new Hono()
  const notFound = () => new Response('Not found', { status: 404, headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' } })
  app.all('*', async (c) => {
    const host = (c.req.header('host') ?? '').toLowerCase().replace(/:\d+$/, '')
    if (host !== o.previewHost.toLowerCase() || c.req.method !== 'GET') return notFound()
    const m = /^\/p\/([^/]+)(\/.*)?$/.exec(new URL(c.req.url).pathname)
    if (!m) return notFound()
    const link = await versionForToken(o.platformDb(), m[1])
    if (!link) return notFound()
    const path = servedPath(m[2] ?? '/')
    if (!path) return notFound()
    const file = await o.store.get(storeKey(link.workspaceId, link.versionId, path))
    if (!file) return notFound()
    const type = typeOf(path)
    const headers: Record<string, string> = {
      'content-type': type ?? 'application/octet-stream',
      'content-security-policy': `sandbox allow-scripts; default-src 'self' data: blob:; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; connect-src 'none'; form-action 'none'; base-uri 'none'; frame-ancestors ${o.appOrigin}`,
      'access-control-allow-origin': '*',
      'x-content-type-options': 'nosniff',
      'referrer-policy': 'no-referrer',
      'x-robots-tag': 'noindex, nofollow',
      'cache-control': link.expiring ? 'private, no-store' : 'private, max-age=0, must-revalidate',
    }
    if (!type) headers['content-disposition'] = 'attachment'
    return new Response(file.body as BodyInit, { status: 200, headers })
  })
  return app
}
