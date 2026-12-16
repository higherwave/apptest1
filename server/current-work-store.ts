// Where Current work keeps design files: one small interface, so the managed service and an in-house install use the same code.
// Keys are `<workspaceId>/<versionId>/<path>`. Chosen by CURRENT_WORK_STORE:
//   memory  in this process only (tests, dev:api:memory)
//   disk    a folder, CURRENT_WORK_DISK_DIR (default .current-work/): local development
//   blob    private Vercel Blob: NOT BUILT YET. It needs a Blob store in the Vercel project (the deferred setup step in the plan).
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

export const storeKey = (workspaceId: string, versionId: string, path: string) => `${workspaceId}/${versionId}/${path}`

const cache = new Map<string, FileStore>()
/** The store this deployment uses, or null when none is set (Current work is then off). One per setting per process, so the API and the preview host share it. */
export function storeFor(env: Record<string, string | undefined>): FileStore | null {
  const kind = env.CURRENT_WORK_STORE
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
