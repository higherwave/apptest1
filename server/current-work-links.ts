// Current work links: how a token is kept (only its hash) and the one lookup the preview host makes. Kept apart from current-work.ts so the
// preview host's own deployment (preview-host/) bundles this file and nothing of the rest of the app.
import { createHash } from 'node:crypto'

/** Anything that runs a query: the app's database handle, or the preview host's own small pool. */
export type LinkQueryable = { query(sql: string, params?: unknown[]): Promise<{ rows: Record<string, any>[] }> }

export const tokenHash = (token: string) => createHash('sha256').update(token).digest('hex')
export const TOKEN = /^[A-Za-z0-9_-]{43}$/

/**
 * The version a token opens, for the preview host. A visitor with a link is in no workspace: the token (matched by its hash) is what names
 * the workspace. On the live preview host this runs as the role sf_preview (migration 0111), which may read only these columns of
 * core.work_links; in the app's own process (tests, dev-memory) it runs on the platform handle. Nothing else is read.
 */
export async function versionForToken(db: LinkQueryable, token: string): Promise<{ workspaceId: string; versionId: string; expiring: boolean } | null> {
  if (!TOKEN.test(token)) return null
  const r = (
    await db.query(
      `select workspace_id::text, version_id::text, kind from core.work_links where token_hash = $1 and revoked_at is null and (expires_at is null or expires_at > now())`,
      [tokenHash(token)],
    )
  ).rows[0]
  return r ? { workspaceId: r.workspace_id, versionId: r.version_id, expiring: r.kind === 'expiring' } : null
}
