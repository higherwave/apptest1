// Where Current work keeps design files: one small interface, so the managed service and an in-house install use the same code.
// Keys are `<workspaceId>/<versionId>/<path>`. Chosen by CURRENT_WORK_STORE:
//   memory  in this process only (tests, dev:api:memory)
//   disk    a folder, CURRENT_WORK_DISK_DIR (default .current-work/): local development
//   blob    a private Vercel Blob store (BLOB_READ_WRITE_TOKEN, set when the store is connected to the Vercel project). Private: every read
//           needs the token, so files are only ever read by our code and served by the preview host, never from a Blob address.
// Unset: Current work has nowhere to keep files, so its routes say it is switched off.
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { dirname, resolve, sep } from 'node:path'

export type StoredFile = { body: Uint8Array; contentType: string }

export interface FileStore {
  put(key: string, body: Uint8Array, contentType: string): Promise<void>
  get(key: string): Promise<StoredFile | null>
  /** Removes every file under the prefix (a whole version). */
  deletePrefix(prefix: string): Promise<void>
}

export class MemoryStore implements FileStore {
  private files = new Map<string, StoredFile>()
  async put(key: string, body: Uint8Array, contentType: string) { this.files.set(key, { body, contentType }) }
  async get(key: string) { return this.files.get(key) ?? null }
  async deletePrefix(prefix: string) { for (const k of [...this.files.keys()]) if (k.startsWith(`${prefix}/`)) this.files.delete(k) }
  get size() { return this.files.size }
}

export class DiskStore implements FileStore {
  constructor(private root: string) {}
  private path(key: string) {
    const root = resolve(this.root)
    const full = resolve(root, key)
    if (!full.startsWith(root + sep)) throw new Error('A file key left the store.')
    return full
  }
  async put(key: string, body: Uint8Array, contentType: string) {
    const p = this.path(key)
    await mkdir(dirname(p), { recursive: true })
    await writeFile(p, body)
    await writeFile(`${p}.type`, contentType)
  }
  async get(key: string) {
    try {
      const p = this.path(key)
      return { body: new Uint8Array(await readFile(p)), contentType: await readFile(`${p}.type`, 'utf8') }
    } catch {
      return null
    }
  }
  async deletePrefix(prefix: string) { await rm(this.path(prefix), { recursive: true, force: true }) }
}

/** The few calls of @vercel/blob the store uses, so a test can stand in for the service. */
export type BlobClient = {
  put(pathname: string, body: Buffer, options: { access: 'private'; contentType: string; addRandomSuffix: false; allowOverwrite: boolean; token: string }): Promise<unknown>
  get(pathname: string, options: { access: 'private'; token: string }): Promise<{ statusCode: number; stream: ReadableStream<Uint8Array> | null; blob: { contentType: string | null } } | null>
  list(options: { prefix: string; cursor?: string; limit: number; token: string }): Promise<{ blobs: { url: string; pathname: string }[]; cursor?: string; hasMore: boolean }>
  del(urls: string[], options: { token: string }): Promise<void>
}

/**
 * Private Vercel Blob. A version's files never change (a new upload is a new version with a new id), so a key is written once; the same key
 * written again replaces it (a retried upload). The package is loaded on first use, so tests and local runs never load it.
 */
export class BlobStore implements FileStore {
  private client: Promise<BlobClient>
  constructor(private token: string, client?: BlobClient) {
    // Assigned without a cast, so the build fails if the package's calls stop matching the shape above.
    this.client = client ? Promise.resolve(client) : import('@vercel/blob').then((real): BlobClient => real)
  }
  async put(key: string, body: Uint8Array, contentType: string) {
    await (await this.client).put(key, Buffer.from(body.buffer, body.byteOffset, body.byteLength), { access: 'private', contentType, addRandomSuffix: false, allowOverwrite: true, token: this.token })
  }
  async get(key: string) {
    const got = await (await this.client).get(key, { access: 'private', token: this.token })
    if (!got || got.statusCode !== 200 || !got.stream) return null
    return { body: new Uint8Array(await new Response(got.stream).arrayBuffer()), contentType: got.blob.contentType ?? 'application/octet-stream' }
  }
  async deletePrefix(prefix: string) {
    // List everything first, then delete: deleting between pages would shift the listing and skip files.
    const client = await this.client
    const urls: string[] = []
    let cursor: string | undefined
    do {
      const page = await client.list({ prefix: `${prefix}/`, cursor, limit: 1000, token: this.token })
      urls.push(...page.blobs.map((b) => b.url))
      cursor = page.hasMore ? page.cursor : undefined
    } while (cursor)
    for (let i = 0; i < urls.length; i += 500) await client.del(urls.slice(i, i + 500), { token: this.token })
  }
}

/** A version's source files live under their own prefix, which a link can never name (a link holds a version id, and the preview host reads only `<workspace>/<version>/<path>`). */
export const sourceKey = (workspaceId: string, versionId: string, path: string) => `${workspaceId}/source/${versionId}/${path}`
export const sourcePrefix = (workspaceId: string, versionId: string) => `${workspaceId}/source/${versionId}`
// A version's picture (from its check): apart from its files, so a link can never name it.
export const picturePrefix = (workspaceId: string, versionId: string) => `${workspaceId}/picture/${versionId}`
export const pictureKey = (workspaceId: string, versionId: string) => `${picturePrefix(workspaceId, versionId)}/screen`
export const storeKey = (workspaceId: string, versionId: string, path: string) => `${workspaceId}/${versionId}/${path}`

const cache = new Map<string, FileStore>()
/** The store this deployment uses, or null when none is set (Current work is then off). One per setting per process, so the API and the preview host share it. */
export function storeFor(env: Record<string, string | undefined>): FileStore | null {
  const kind = env.CURRENT_WORK_STORE
  if (kind === 'blob') {
    // Without the store's token there is nowhere to keep files: Current work stays off rather than failing on the first upload.
    if (!env.BLOB_READ_WRITE_TOKEN) return null
    if (!cache.has('blob')) cache.set('blob', new BlobStore(env.BLOB_READ_WRITE_TOKEN))
    return cache.get('blob')!
  }
  if (kind !== 'memory' && kind !== 'disk') return null
  const key = kind === 'disk' ? `disk:${env.CURRENT_WORK_DISK_DIR ?? '.current-work'}` : 'memory'
  if (!cache.has(key)) cache.set(key, kind === 'disk' ? new DiskStore(env.CURRENT_WORK_DISK_DIR ?? '.current-work') : new MemoryStore())
  return cache.get(key)!
}

// What may be uploaded and served as itself: the files a built static page is made of.
export const WEB_TYPES: Record<string, string> = {
  html: 'text/html; charset=utf-8', css: 'text/css; charset=utf-8', js: 'text/javascript; charset=utf-8', mjs: 'text/javascript; charset=utf-8',
  json: 'application/json; charset=utf-8', map: 'application/json; charset=utf-8', txt: 'text/plain; charset=utf-8',
  svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif', ico: 'image/x-icon',
  woff2: 'font/woff2', woff: 'font/woff', ttf: 'font/ttf', otf: 'font/otf',
}
export const typeOf = (path: string): string | undefined => WEB_TYPES[path.split('.').pop()?.toLowerCase() ?? '']
