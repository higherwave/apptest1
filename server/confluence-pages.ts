// Sending a published requirements document to Confluence, and remembering which page it became (delivery.confluence_pages), so sending again updates that page.
// Confluence is called with no transaction open; the record and the audit row are written after, in one small transaction. Owners and editors only (the route says so).
import type { RequestContext } from './context.js'
import type { Db, Queryable } from './db.js'
import { ApiError } from './errors.js'
import type { Confluence } from './confluence.js'
import { getSpec } from './specs.js'
import { insertMany } from './sql.js'

export type PageRecord = { title: string; url: string; spaceKey: string; version: number; sends: number; updatedAt: string; updatedBy: { id: string; name: string } | null }
export type SendResult = PageRecord & { created: boolean }

const toRecord = (r: Record<string, any>): PageRecord => ({
  title: r.title, url: r.url, spaceKey: r.space_key, version: Number(r.version), sends: Number(r.sends), updatedAt: new Date(r.updated_at).toISOString(),
  updatedBy: r.updated_by ? { id: r.updated_by, name: r.updated_by_name ?? 'Someone' } : null,
})

/** The page this document became on its last send, or null when it was never sent. */
export async function lastSent(db: Queryable, workspaceId: string, specId: string): Promise<PageRecord | null> {
  const r = (
    await db.query(
      `select p.title, p.url, p.space_key, p.version, p.sends, p.updated_at, p.updated_by, u.display_name as updated_by_name
         from delivery.confluence_pages p left join core.users u on u.id = p.updated_by where p.spec_id = $1 and p.workspace_id = $2`,
      [specId, workspaceId],
    )
  ).rows[0]
  return r ? toRecord(r) : null
}

/**
 * Publishes the document as a Confluence page: made the first time, updated after. The document must be published (a draft can still change). If the page was made but could not be
 * recorded here, the answer says so and gives the link, so nobody sends it again and makes a second page.
 */
export async function sendRequirements(
  db: Db,
  ctx: RequestContext,
  specId: string,
  confluence: Confluence,
  o: { appName: string; sourceUrl: (projectId: string) => string | null },
): Promise<SendResult> {
  const spec = await getSpec(db, ctx.workspaceId, specId)
  if (!spec) throw new ApiError(404, 'not_found', 'No such document.')
  if (spec.status !== 'published') throw new ApiError(409, 'not_published', 'Publish the requirements first. A draft can still change, so it is not sent.')
  const previous = (await db.query(`select page_id, sends from delivery.confluence_pages where spec_id = $1 and workspace_id = $2`, [specId, ctx.workspaceId])).rows[0] as { page_id: string; sends: number } | undefined
  const sent = await confluence.send(
    {
      title: spec.standalone ? spec.name : `${spec.projectName}: requirements`,
      sections: spec.document,
      publishedOn: spec.publishedAt ? spec.publishedAt.slice(0, 10) : null,
      appName: o.appName,
      sourceUrl: spec.standalone ? null : o.sourceUrl(spec.projectId),
    },
    previous ? { pageId: previous.page_id } : null,
  )
  try {
    await db.transaction(async (tx) => {
      await tx.query(
        `insert into delivery.confluence_pages (workspace_id, spec_id, page_id, space_key, title, version, url, created_by, updated_by) values ($1, $2, $3, $4, $5, $6, $7, $8, $8)
         on conflict (spec_id) do update set page_id = excluded.page_id, space_key = excluded.space_key, title = excluded.title, version = excluded.version, url = excluded.url,
           sends = delivery.confluence_pages.sends + 1, updated_by = excluded.updated_by, updated_at = now()`,
        [ctx.workspaceId, specId, sent.pageId, sent.spaceKey, sent.title, sent.version, sent.url, ctx.userId],
      )
      await insertMany(tx, 'core.audit_log', [{ workspace_id: ctx.workspaceId, actor_id: ctx.userId, entity: 'delivery.confluence_pages', entity_id: specId, verb: sent.created ? 'sent' : 'resent', before: null, after: { page: sent.title, space: sent.spaceKey, version: sent.version } }])
    })
  } catch (err) {
    console.error('confluence record failed', err instanceof Error ? err.name : 'error')
    throw new ApiError(502, 'page_not_recorded', `The page was written to Confluence (${sent.url}) but could not be recorded here. Do not send it again; ask for help.`)
  }
  return { ...(await lastSent(db, ctx.workspaceId, specId))!, created: sent.created }
}
