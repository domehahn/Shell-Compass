// Finds out what has changed in the Git repositories the panel shows.
import { execFile } from 'node:child_process'
import { access, constants } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { branchOf } from './browse'
import type { Mark, Marks, Tracking } from './protocol'

const WINDOWS = process.platform === 'win32'

/** Repositories looked at in one go: the one around the root, and those in open folders. */
const MOST_REPOSITORIES = 8

/** Git by its full path: a bare `git` would also run a git.exe lying in the current folder. */
async function findGit(): Promise<string | null> {
  const places = WINDOWS
    ? [
        ...(process.env.PATH ?? '').split(';').filter((p) => /^[a-z]:[\\/]/i.test(p)),
        path.join(process.env.ProgramFiles ?? 'C:\\Program Files', 'Git', 'cmd'),
        path.join(process.env.LOCALAPPDATA ?? os.homedir(), 'Programs', 'Git', 'cmd')
      ]
    : // Not /usr/bin/git: without the developer tools it opens a window that offers to install them.
      ['/opt/homebrew/bin', '/usr/local/bin', '/Library/Developer/CommandLineTools/usr/bin', '/Applications/Xcode.app/Contents/Developer/usr/bin']
  for (const place of places) {
    const file = path.join(place, WINDOWS ? 'git.exe' : 'git')
    if (await access(file, constants.X_OK).then(() => true, () => false)) return file
  }
  return null
}

let git: Promise<string | null> | undefined

async function run(folder: string, args: string[], timeout = 15_000): Promise<string> {
  const program = await (git ??= findGit())
  if (!program) {
    // Asked again next time: Git may be installed while Orca runs.
    git = undefined
    throw new Error('Git is not installed')
  }
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^GIT_/i.test(name)))
  // No lock that could get in the way of a git command in the terminal, and no downloads.
  Object.assign(env, { GIT_OPTIONAL_LOCKS: '0', GIT_NO_LAZY_FETCH: '1', GIT_TERMINAL_PROMPT: '0' })
  return new Promise((done, fail) =>
    execFile(program, ['-C', folder, ...args], { cwd: os.homedir(), env, windowsHide: true, timeout, maxBuffer: 32 * 1024 * 1024 }, (err, out, complaint) =>
      err ? fail(new Error(complaint.trim() || err.message)) : done(out)
    )
  )
}

/**
 * Options that keep a repository from starting programs. Looking at a folder must not run what its
 * .git/config names: a file system monitor, hooks, or filters that Git runs on changed files.
 */
export async function harmless(folder: string): Promise<string[]> {
  const off = ['core.fsmonitor=false', 'core.hooksPath=/dev/null', 'safe.bareRepository=explicit']
  // Ends with an error when there are none. Entries: scope, NUL, name, NUL.
  const set = await run(folder, ['config', '--show-scope', '--name-only', '-z', '--get-regexp', '^filter\\..*\\.(clean|process)$']).catch(() => '')
  const parts = set.split('\0')
  for (let i = 0; i + 1 < parts.length; i += 2) {
    // Filters the person set up for the whole computer, such as Git LFS, stay.
    if (parts[i] !== 'local' && parts[i] !== 'worktree') continue
    // `-c` ends a name at the first `=`, so such a filter could not be turned off.
    if (parts[i + 1].includes('=')) throw new Error('The repository has a filter that cannot be turned off')
    off.push(`${parts[i + 1]}=`, `${parts[i + 1].replace(/\.[^.]+$/, '')}.required=false`)
  }
  return off.flatMap((o) => ['-c', o])
}

const CONFLICTS = new Set(['DD', 'AU', 'UD', 'UA', 'DU', 'AA', 'UU'])

/** Reads `git status --porcelain -z`: pairs of a path and what happened to it. */
export function parseStatus(out: string): [string, Mark][] {
  const found: [string, Mark][] = []
  const parts = out.split('\0')
  for (let i = 0; i < parts.length; i++) {
    const code = parts[i].slice(0, 2)
    const name = parts[i].slice(3)
    if (!name) continue
    // The old name of a moved file follows as an entry of its own.
    if (/[RC]/.test(code)) i++
    const mark = CONFLICTS.has(code) ? 'conflict' : code === '??' ? 'untracked' : /[RC]/.test(code) ? 'renamed' : code[0] === 'A' ? 'added' : code.includes('D') ? 'deleted' : 'modified'
    found.push([name, mark])
  }
  return found
}

/** What a folder shows for changes below it: the one that matters most. */
const WEIGHT: Record<Mark, number> = { untracked: 1, renamed: 2, added: 2, deleted: 3, modified: 3, conflict: 4 }

/** The changes at and below `top`, by absolute path. Null outside a repository. */
async function changesBelow(top: string): Promise<[string, Mark][] | null> {
  try {
    const prefix = (await run(top, ['rev-parse', '--show-prefix'])).replace(/\r?\n$/, '')
    const out = await run(top, [...(await harmless(top)), 'status', '--porcelain=v1', '-z', '--untracked-files=normal', '--ignore-submodules=dirty', '--', '.'])
    return parseStatus(out).map(([name, mark]) => {
      // Git names paths from the top of the repository. A new folder around `top` is named itself.
      const rest = name.startsWith(prefix) ? name.slice(prefix.length) : ''
      return [path.join(top, rest).replace(/(.)[\\/]$/, '$1'), mark]
    })
  } catch {
    return null
  }
}

const MOST_BRANCHES = 200

/** Repositories whose upstream is looked up in one go. */
const MOST_TRACKED = 24

/** Reads `%(upstream:track,nobracket)`: `ahead 2, behind 1`, `gone`, or nothing when both are the same. */
export function parseTracking(upstream: string, track: string): Tracking | null {
  if (!upstream) return null
  const count = (word: string) => Number(new RegExp(`${word} (\\d+)`).exec(track)?.[1] ?? 0)
  return { upstream, ahead: count('ahead'), behind: count('behind'), gone: track === 'gone' }
}

/**
 * How the current branch of each repository stands to its upstream. Only reads what is already there:
 * nothing is fetched, and no part of the working folder is looked at, so no filter or hook can run.
 */
export async function readTracking(tops: readonly string[]): Promise<Record<string, Tracking>> {
  const found: Record<string, Tracking> = {}
  await Promise.all(
    tops.slice(0, MOST_TRACKED).map(async (top) => {
      const branch = await branchOf(top)
      if (!branch) return
      const ref = `refs/heads/${branch}`
      const out = await run(top, ['-c', 'core.fsmonitor=false', '-c', 'safe.bareRepository=explicit', 'for-each-ref', '--format=%(refname)%00%(upstream:short)%00%(upstream:track,nobracket)', ref]).catch(() => '')
      // The pattern also matches branches below it, such as `refs/heads/<branch>/x`.
      const [, upstream = '', track = ''] = out.split(/\r?\n/).map((l) => l.split('\0')).find(([name]) => name === ref) ?? []
      const tracking = parseTracking(upstream, track)
      if (tracking) found[top] = tracking
    })
  )
  return found
}

/** All branches but the current one, the newest first. One that is only on a server has its name in front. */
export async function listBranches(top: string): Promise<string[]> {
  const out = await run(top, ['for-each-ref', '--sort=-committerdate', '--format=%(HEAD)%00%(refname)%00%(symref)', 'refs/heads', 'refs/remotes'])
  const refs = out.split(/\r?\n/).map((l) => l.split('\0'))
  const local = new Set(refs.flatMap(([, ref]) => (ref?.startsWith('refs/heads/') ? [ref.slice(11)] : [])))
  const names: string[] = []
  for (const [head, ref, link] of refs) {
    // `origin/HEAD` only points at another branch.
    if (!ref || head === '*' || link) continue
    const name = ref.replace(/^refs\/(heads|remotes)\//, '')
    if (name.startsWith('-') || (ref.startsWith('refs/remotes/') && local.has(name.slice(name.indexOf('/') + 1)))) continue
    names.push(name)
  }
  return names.slice(0, MOST_BRANCHES)
}

/**
 * Switches like `git switch` in a terminal, so with the repository's own hooks and filters: without
 * them the files could end up wrong. Git refuses when that would overwrite changes.
 */
export async function switchBranch(top: string, branch: string): Promise<void> {
  if (!(await listBranches(top)).includes(branch)) throw new Error('There is no such branch')
  const local = await run(top, ['show-ref', '--verify', '--quiet', `refs/heads/${branch}`]).then(() => true, () => false)
  // No time limit: stopping Git halfway would leave a half-changed folder.
  await run(top, ['switch', ...(local ? ['--no-guess'] : ['--track']), branch], 0)
}

/** Marks for the rows in `folders`. The first folder is the root of the tree, the others are open below it. */
export async function readMarks(folders: readonly string[]): Promise<Marks> {
  const [root, ...open] = folders
  const own = await Promise.all(open.map((f) => access(path.join(f, '.git')).then(() => true, () => false)))
  const tops = [root, ...open.filter((_, i) => own[i]).slice(0, MOST_REPOSITORIES - 1)]
  const found = await Promise.all(tops.map(changesBelow))
  const listed = new Set(folders)
  const items: Record<string, Mark> = {}
  const inside: Record<string, Mark> = {}
  const topOf = (file: string) => {
    let best = ''
    for (const t of tops) if (t.length > best.length && (file === t || file.startsWith(t.endsWith(path.sep) ? t : t + path.sep))) best = t
    return best
  }
  found.forEach((changes, i) => {
    for (const [file, mark] of changes ?? []) {
      if (mark === 'untracked') {
        // Everything in a new folder is new, but Git only names the folder.
        for (const f of folders) if (topOf(f) === tops[i] && (f === file || f.startsWith(file + path.sep))) inside[f] = mark
      }
      for (let at = file; at !== tops[i]; at = path.dirname(at)) {
        const up = path.dirname(at)
        if (up === at) break
        if (listed.has(up) && !(WEIGHT[items[at]] >= WEIGHT[mark])) items[at] = mark
      }
    }
  })
  return { items, inside }
}
