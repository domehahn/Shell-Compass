// Reads folders for the panel and knows the path rules of the system it runs on.
import { lstat, readdir, stat } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import type { Item, Listing } from './protocol'

const WINDOWS = process.platform === 'win32'

/** Most rows sent for one folder. */
export const LIMIT = 500

const byName = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })

/** Turns what a person typed or pasted into an absolute path. */
export function toPath(typed: string): string {
  // "Copy as path" in Explorer adds quotes. Spaces at the end stay: macOS names may end in one.
  const text = typed.replace(/[\r\n]+$/, '').trimStart().replace(/^"(.+)"$/, '$1')
  const [head, ...rest] = text.split(WINDOWS ? /[\\/]/ : '/')
  if (!text || head === '~') return path.join(os.homedir(), ...rest)
  // Windows reads a bare `D:` as the folder last used on that drive.
  if (WINDOWS && /^[a-z]:$/i.test(text)) return text.toUpperCase() + path.sep
  return path.resolve(text)
}

export async function browse(typed: string, dotfiles: boolean): Promise<{ listing: Listing; target: string | null }> {
  const asked = toPath(typed)
  const isFolder = (await stat(asked)).isDirectory()
  const folder = isFolder ? asked : path.dirname(asked)
  const items: Item[] = []
  for (const entry of await readdir(folder, { withFileTypes: true })) {
    if (!dotfiles && entry.name[0] === '.') continue
    const full = path.join(folder, entry.name)
    let isDir = entry.isDirectory()
    // Follow links and junctions. One that leads nowhere is listed as a file.
    if (entry.isSymbolicLink()) isDir = (await stat(full).catch(() => lstat(full))).isDirectory()
    items.push({ path: full, name: entry.name, folder: isDir })
  }
  items.sort((x, y) => Number(y.folder) - Number(x.folder) || byName.compare(x.name, y.name))
  const above = path.dirname(folder)
  return {
    listing: {
      path: folder,
      name: path.basename(folder) || folder,
      above: above === folder ? null : above,
      items: items.slice(0, LIMIT),
      omitted: Math.max(items.length - LIMIT, 0)
    },
    target: isFolder ? null : asked
  }
}

type Workspace = { id: string; path: string; hostId?: string | null }

/** The workspace on this computer that a file belongs to, and the file's path inside it. The
 *  workspace on screen wins; otherwise the innermost one. */
export function locate(file: string, workspaces: readonly Workspace[], onScreen?: string): { workspaceId: string; path: string } | null {
  let best: { workspaceId: string; path: string } | null = null
  for (const w of workspaces) {
    if (w.hostId && w.hostId !== 'local') continue
    const rest = path.relative(w.path, file)
    if (!rest || path.isAbsolute(rest) || rest.split(path.sep)[0] === '..') continue
    if (w.id === onScreen) return { workspaceId: w.id, path: rest }
    // The shorter the rest, the deeper the workspace.
    if (!best || rest.length < best.path.length) best = { workspaceId: w.id, path: rest }
  }
  return best
}
