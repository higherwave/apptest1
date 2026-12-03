// Send requirements to Confluence (Confluence Cloud, REST API v2). The sign-in is the workspace's JIRA connection: the same Atlassian site, email and API token, so a workspace
// that has connected Jira needs only a space (and, if wanted, a parent page) to start. The destination is a 'confluence' connection row (config: spaceKey, parentPageId), or for the
// deployment's home workspace CONFLUENCE_SPACE_KEY and CONFLUENCE_PARENT_PAGE_ID. Without both the Jira sign-in and a space there is no connection and the dialog stays a preview.
// One-way: Signal Flow writes the page and never reads it back, except to find out whether the page still exists. Nothing here touches the database (a slow Confluence never holds
// a transaction open); `fetch` is passed in so tests can stand in for Confluence.
import type { Env } from './db.js'
import { ApiError } from './errors.js'
import type { JiraConfig, JiraFetch } from './jira.js'

export type ConfluenceConfig = { baseUrl: string; email: string; token: string; spaceKey: string; parentPageId: string | null }

const SPACE_KEY = /^[~A-Za-z0-9][A-Za-z0-9_-]{0,254}$/
const PAGE_ID = /^\d{1,19}$/

/** The destination, or null when there is no Jira sign-in to borrow or no valid space key. */
export function confluenceConfig(jira: JiraConfig | null, dest: { spaceKey?: unknown; parentPageId?: unknown }): ConfluenceConfig | null {
  const spaceKey = typeof dest.spaceKey === 'string' ? dest.spaceKey.trim() : ''
  const parent = typeof dest.parentPageId === 'string' || typeof dest.parentPageId === 'number' ? String(dest.parentPageId).trim() : ''
  if (!jira || !SPACE_KEY.test(spaceKey) || (parent && !PAGE_ID.test(parent))) return null
  return { baseUrl: jira.baseUrl, email: jira.email, token: jira.token, spaceKey, parentPageId: parent || null }
}
/** The deployment's own destination (its home workspace). */
export const homeDestination = (env: Env) => ({ spaceKey: env.CONFLUENCE_SPACE_KEY, parentPageId: env.CONFLUENCE_PARENT_PAGE_ID })

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

export type PageContent = { title: string; sections: { heading: string; lines: string[] }[]; publishedOn: string | null; appName: string; sourceUrl: string | null }

/**
 * The page body in Confluence's storage format. Every piece of text is escaped, and nothing from the document is ever treated as markup, so a requirement that contains `<` or a
 * macro name cannot change the page. The page says where it came from and that edits made in Confluence are replaced the next time it is sent.
 */
export function storageFormat(c: PageContent): string {
  const from = `Published from ${esc(c.appName)}${c.publishedOn ? ` on ${esc(c.publishedOn)}` : ''}. Changes made here are replaced the next time it is sent.`
  const source = c.sourceUrl ? ` <a href="${esc(c.sourceUrl)}">Open it in ${esc(c.appName)}</a>.` : ''
  const body = c.sections.length
    ? c.sections.map((s) => `<h2>${esc(s.heading)}</h2>${s.lines.length ? s.lines.map((l) => `<p>${esc(l)}</p>`).join('') : '<p>Nothing recorded.</p>'}`).join('')
    : '<p>The requirements document is empty.</p>'
  return `<p><em>${from}${source}</em></p>${body}`
}

export type SentPage = { pageId: string; version: number; url: string; title: string; spaceKey: string; created: boolean }
export type ConfluenceStatus = { connected: true; siteUrl: string; spaceKey: string; spaceName: string | null; parentPageId: string | null } | { connected: false }

export function makeConfluence(config: ConfluenceConfig, doFetch: JiraFetch = fetch) {
  const auth = `Basic ${Buffer.from(`${config.email}:${config.token}`).toString('base64')}`
  async function call(path: string, init: { method?: string; body?: unknown } = {}): Promise<{ status: number; ok: boolean; body: any }> {
    let res: Response
    try {
      res = await doFetch(`${config.baseUrl}/wiki/api/v2${path}`, {
        method: init.method ?? 'GET',
        headers: { authorization: auth, accept: 'application/json', ...(init.body ? { 'content-type': 'application/json' } : {}) },
        body: init.body ? JSON.stringify(init.body) : undefined,
        signal: AbortSignal.timeout(20000),
      })
    } catch {
      throw new ApiError(502, 'confluence_unreachable', 'Confluence could not be reached. Try again in a moment.')
    }
    return { status: res.status, ok: res.ok, body: await res.json().catch(() => null) }
  }
  const said = (b: any) => [b?.message, b?.title, ...(Array.isArray(b?.errors) ? b.errors.map((e: any) => e?.title ?? e?.message) : [])].filter((x) => typeof x === 'string' && x).join(' ')
  const fail = (r: { status: number; body: any }): never => {
    const detail = said(r.body)
    if (r.status === 401) throw new ApiError(502, 'confluence_refused', 'Confluence refused the sign-in. Check the Jira email and API token it shares.')
    if (r.status === 403) throw new ApiError(502, 'confluence_forbidden', `Confluence says this account may not do that in the ${config.spaceKey} space.${detail ? ` (${detail})` : ''}`)
    throw new ApiError(502, 'confluence_rejected', detail ? `Confluence said: ${detail}` : `Confluence answered ${r.status}.`)
  }

  let space: { id: string; name: string | null } | null = null
  /** The space this connection writes to, found once. Throws when it does not exist or cannot be seen. */
  async function theSpace(): Promise<{ id: string; name: string | null }> {
    if (space) return space
    const r = await call(`/spaces?keys=${encodeURIComponent(config.spaceKey)}&limit=1`)
    if (!r.ok) return fail(r)
    const found = r.body?.results?.[0]
    if (!found?.id) throw new ApiError(502, 'confluence_no_space', `Confluence has no space with the key ${config.spaceKey}, or this account cannot see it.`)
    space = { id: String(found.id), name: typeof found.name === 'string' ? found.name : null }
    return space
  }

  const pageUrl = (links: any, fallbackId: string) => {
    const webui = typeof links?.webui === 'string' ? links.webui : null
    const base = typeof links?.base === 'string' ? links.base.replace(/\/+$/, '') : `${config.baseUrl}/wiki`
    return webui ? `${base}${webui}` : `${config.baseUrl}/wiki/pages/viewpage.action?pageId=${fallbackId}`
  }

  /** The space can be seen with this sign-in. Throws what Confluence said (an ApiError). */
  async function check(): Promise<ConfluenceStatus & { connected: true }> {
    const s = await theSpace()
    if (config.parentPageId) {
      const p = await call(`/pages/${config.parentPageId}`)
      if (p.status === 404) throw new ApiError(502, 'confluence_no_parent', `The parent page ${config.parentPageId} was not found in Confluence.`)
      if (!p.ok) return fail(p)
    }
    return { connected: true, siteUrl: config.baseUrl, spaceKey: config.spaceKey, spaceName: s.name, parentPageId: config.parentPageId }
  }

  /** A page that still exists (and is not in Confluence's trash): its current version. Null when it is gone. */
  async function current(pageId: string): Promise<{ version: number } | null> {
    const r = await call(`/pages/${encodeURIComponent(pageId)}`)
    if (r.status === 404) return null
    if (!r.ok) return fail(r)
    if (r.body?.status && r.body.status !== 'current') return null
    return { version: Number(r.body?.version?.number ?? 1) }
  }

  /**
   * Makes the page, or, given the page it became last time, updates it. A page deleted in Confluence since is made again (created: true). A title already used by another page in
   * the space is made unique with a number rather than refused: the page is the same document either way, and the link is what people use.
   */
  async function send(content: PageContent, existing: { pageId: string } | null): Promise<SentPage> {
    const s = await theSpace()
    const value = storageFormat(content)
    if (existing) {
      const now = await current(existing.pageId)
      if (now) {
        const r = await call(`/pages/${encodeURIComponent(existing.pageId)}`, { method: 'PUT', body: { id: existing.pageId, status: 'current', title: content.title, body: { representation: 'storage', value }, version: { number: now.version + 1, message: `Sent from ${content.appName}` } } })
        if (r.ok) return { pageId: existing.pageId, version: Number(r.body?.version?.number ?? now.version + 1), url: pageUrl(r.body?._links, existing.pageId), title: String(r.body?.title ?? content.title), spaceKey: config.spaceKey, created: false }
        // The title is another page's: keep going below as for a new page, but update this one.
        if (!/already (exists|used)|same title|with this title/i.test(said(r.body)) || r.status === 403 || r.status === 401) return fail(r)
        for (let n = 2; n <= 5; n++) {
          const again = await call(`/pages/${encodeURIComponent(existing.pageId)}`, { method: 'PUT', body: { id: existing.pageId, status: 'current', title: `${content.title} (${n})`, body: { representation: 'storage', value }, version: { number: now.version + 1 } } })
          if (again.ok) return { pageId: existing.pageId, version: Number(again.body?.version?.number ?? now.version + 1), url: pageUrl(again.body?._links, existing.pageId), title: String(again.body?.title ?? content.title), spaceKey: config.spaceKey, created: false }
          if (!/already (exists|used)|same title|with this title/i.test(said(again.body))) return fail(again)
        }
        throw new ApiError(502, 'confluence_rejected', 'Confluence said a page with this title already exists in the space.')
      }
    }
    for (let n = 1; n <= 5; n++) {
      const title = n === 1 ? content.title : `${content.title} (${n})`
      const r = await call('/pages', { method: 'POST', body: { spaceId: s.id, status: 'current', title, ...(config.parentPageId ? { parentId: config.parentPageId } : {}), body: { representation: 'storage', value } } })
      if (r.ok) return { pageId: String(r.body.id), version: Number(r.body?.version?.number ?? 1), url: pageUrl(r.body?._links, String(r.body.id)), title: String(r.body?.title ?? title), spaceKey: config.spaceKey, created: true }
      if (!/already (exists|used)|same title|with this title/i.test(said(r.body)) || r.status === 401 || r.status === 403) return fail(r)
    }
    throw new ApiError(502, 'confluence_rejected', 'Confluence said a page with this title already exists in the space.')
  }

  return { config, check, send }
}
export type Confluence = ReturnType<typeof makeConfluence>
