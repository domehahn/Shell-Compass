// What the panel knows and does, apart from drawing: the tree, moving around in it, following the terminal.
import type { PluginRequests } from 'orca'
import type { Listing, Mark, Marks, Place, Tracking } from './protocol'

const MOST_ROWS = 3000

export type Ask = <K extends 'browse' | 'marks' | 'branches' | 'tracking' | 'switch' | 'tab' | 'where' | 'open' | 'show' | 'copy' | 'shellStatus' | 'shellConfigure'>(
  name: K,
  ...input: PluginRequests[K] extends { input: infer I } ? [I] : []
) => Promise<PluginRequests[K]['output']>

/** What is kept while the panel is closed. */
export type Saved = { root: string; open: string[]; picked: string; followed: string }

export type Row = {
  path: string
  name: string
  depth: number
  folder: boolean
  open: boolean
  /** A folder whose name starts with a dot. */
  quiet: boolean
  mark?: Mark
  /** The branch of a folder that is a Git repository. */
  branch?: string
  /** How that branch stands to its upstream. */
  tracking?: Tracking
  /** A branch to switch to. `path` is then only a key. */
  choice?: string
  /** Only tells how many items were left out. */
  note?: boolean
}

/** A branch name with arrows for commits not pushed (↑) and not pulled yet (↓). */
export function branchLabel(branch: string, tracking?: Tracking): string {
  if (!tracking) return branch
  const arrows = [tracking.ahead ? `↑${tracking.ahead}` : '', tracking.behind ? `↓${tracking.behind}` : ''].filter(Boolean).join(' ')
  return arrows ? `${branch} ${arrows}` : branch
}

/** The tooltip for a repository: its branch and how it stands to its upstream. */
export function branchHint(branch: string, tracking?: Tracking): string {
  const commits = (n: number) => (n === 1 ? '1 commit' : `${n} commits`)
  const parts = [`Git repository on ${branch}.`]
  if (!tracking) parts.push('It has no upstream.')
  else if (tracking.gone) parts.push(`Its upstream ${tracking.upstream} no longer exists.`)
  else if (!tracking.ahead && !tracking.behind) parts.push(`Same as ${tracking.upstream}.`)
  else {
    if (tracking.ahead) parts.push(`${commits(tracking.ahead)} not pushed to ${tracking.upstream}.`)
    if (tracking.behind) parts.push(`${commits(tracking.behind)} on ${tracking.upstream} not pulled.`)
  }
  if (tracking) parts.push('As of the last fetch.')
  return parts.join(' ')
}

export function createTree(ask: Ask, changed: () => void, save: (state: Saved) => void = () => {}) {
  const state = {
    root: '',
    /** Every folder read so far below the root, by path. */
    listings: {} as Record<string, Listing>,
    marks: { items: {}, inside: {} } as Marks,
    /** Upstream state of the repositories in the tree, by their top folder. */
    tracking: {} as Record<string, Tracking>,
    open: [] as string[],
    picked: '',
    filter: '',
    problem: '',
    /** The branches to choose from, and the repository they belong to. */
    branches: null as { of: string; names: string[]; at: number } | null,
    /** Set while Git switches. */
    busy: false,
    dotfiles: true,
    fileManager: 'file manager'
  }
  let followed = ''
  /** Counts the moves to a new root, so a slow answer cannot replace a newer one. */
  let turn = 0
  let marking = 0
  /** A second press while the tab opens must not open another. */
  let opening = false

  function change(part: Partial<typeof state>): void {
    Object.assign(state, part)
    changed()
    if (part.root ?? part.open ?? part.picked) save({ root: state.root, open: state.open, picked: state.picked, followed })
  }
  const complain = (what: string) => (reason: Error) => change({ problem: `${what}: ${reason.message}` })
  const fetchFolder = (path: string) => ask('browse', { path, dotfiles: state.dotfiles })

  async function readMarks(): Promise<void> {
    const mine = ++marking
    const shown = [state.root, ...state.open]
    const repositories = shown.flatMap((p) => [...(p === state.root && state.listings[p]?.branch ? [p] : []), ...(state.listings[p]?.items ?? []).filter((i) => i.branch).map((i) => i.path)])
    const [marks, tracking] = await Promise.all([
      ask('marks', { folders: shown }).catch(() => null),
      repositories.length ? ask('tracking', { paths: repositories }).catch(() => null) : {}
    ])
    if (mine !== marking) return
    if (marks) change({ marks })
    if (tracking) change({ tracking })
  }

  async function moveTo(path: string): Promise<void> {
    const mine = ++turn
    try {
      const { listing, target } = await fetchFolder(path)
      if (mine !== turn) return
      const marks = { items: {}, inside: {} }
      change({ root: listing.path, listings: { [listing.path]: listing }, marks, tracking: {}, open: [], branches: null, picked: target ?? '', filter: '', problem: '' })
      await readMarks()
    } catch (reason) {
      if (mine === turn) complain(`Cannot open ${path}`)(reason as Error)
    }
  }

  /** Reads the root and all open folders again and leaves them open. Folders that are gone drop out. */
  async function reload(quietly = false): Promise<void> {
    const mine = turn
    const { root, open } = state
    if (!root) return moveTo('')
    const asked = [root, ...open]
    const answers = await Promise.allSettled(asked.map(fetchFolder))
    if (mine !== turn) return
    const first = answers[0]
    if (first.status === 'rejected') return quietly ? undefined : complain(`Cannot open ${root}`)(first.reason)
    // Folders opened or closed while this was on its way keep their newer state.
    const listings = { ...state.listings }
    asked.forEach((path, i) => {
      const answer = answers[i]
      if (answer.status === 'fulfilled') listings[path] = answer.value.listing
      else delete listings[path]
    })
    change({ listings, open: state.open.filter((p) => p in listings || !asked.includes(p)), ...(quietly ? {} : { problem: '' }) })
    await readMarks()
  }

  async function unfold(path: string, wanted: boolean): Promise<void> {
    const mine = turn
    const others = state.open.filter((p) => p !== path)
    change({ open: wanted ? [...others, path] : others })
    if (!wanted) return
    try {
      if (!state.listings[path]) {
        const { listing } = await fetchFolder(path)
        if (mine !== turn) return
        change({ listings: { ...state.listings, [path]: listing } })
      }
      await readMarks()
    } catch (reason) {
      if (mine !== turn) return
      change({ open: state.open.filter((p) => p !== path) })
      complain(`Cannot open ${path}`)(reason as Error)
    }
  }

  const itemAt = (path: string) =>
    Object.values(state.listings)
      .flatMap((l) => l.items)
      .find((i) => i.path === path)

  /** A click: marks the row, and opens or closes a folder in place. */
  async function pick(path: string): Promise<void> {
    change({ picked: path, branches: null })
    if (itemAt(path)?.folder) await unfold(path, !state.open.includes(path))
  }

  /** The repository `b` is about: the chosen folder, or the root when nothing is chosen. */
  function repository(): string | null {
    const item = state.picked ? itemAt(state.picked) : state.listings[state.root]
    return item?.branch ? item.path : null
  }

  /** Lists the branches of the chosen repository; the second time, puts the list away again. */
  async function toggleBranches(): Promise<void> {
    if (state.branches) return change({ branches: null })
    const of = repository()
    if (!of || state.busy) return
    const mine = turn
    const { names, failed } = await ask('branches', { path: of })
    if (mine !== turn || of !== repository()) return
    if (failed) return change({ problem: `Cannot read the branches: ${failed}` })
    change({ branches: { of, names, at: -1 }, problem: '' })
  }

  function chooseBranch(at: number): void {
    const list = state.branches
    if (list?.names.length) change({ branches: { ...list, at: Math.max(0, Math.min(list.names.length - 1, at)) } })
  }

  /** Switches to the chosen branch. Without a choice nothing happens. */
  async function switchBranch(): Promise<void> {
    const list = state.branches
    const branch = list?.names[list.at]
    if (!list || !branch || state.busy) return
    change({ busy: true, branches: null })
    const { failed } = await ask('switch', { path: list.of, branch }).catch((reason: Error) => ({ failed: reason.message }))
    change({ busy: false, problem: failed ? `Cannot switch to ${branch}: ${failed}` : '' })
    await reload(true)
  }

  /** Opens the chosen folder, or the root when nothing is chosen, in a new terminal tab. */
  async function openTab(): Promise<void> {
    const item = state.picked ? itemAt(state.picked) : { path: state.root, folder: true }
    if (!item?.folder || !item.path || opening) return
    opening = true
    const { failed } = await ask('tab', { path: item.path }).catch((reason: Error) => ({ failed: reason.message }))
    opening = false
    change({ problem: failed ? `Cannot open a tab in ${item.path}: ${failed}` : '' })
  }

  /** Enter or a double click: goes into a folder, opens a file. */
  async function enter(path: string): Promise<void> {
    const item = itemAt(path)
    if (!item) return
    if (item.folder) return moveTo(path)
    const { failed } = await ask('open', { path })
    change({ problem: failed ? `Cannot open ${item.name}: ${failed}` : '' })
  }

  function rows(): Row[] {
    const wanted = state.filter.trim().toLowerCase()
    let left = MOST_ROWS
    /** With a filter: matching rows, and the open folders that contain one. */
    function below(path: string, depth: number): Row[] {
      const listing = state.listings[path]
      const out: Row[] = []
      for (const item of listing?.items ?? []) {
        if (left <= 0) break
        const open = item.folder && state.open.includes(item.path)
        const inner = open ? below(item.path, depth + 1) : []
        if (wanted && !inner.length && !item.name.toLowerCase().includes(wanted)) continue
        left--
        const mark = state.marks.items[item.path] ?? state.marks.inside[path]
        const tracking = item.branch ? state.tracking[item.path] : undefined
        out.push({ ...item, depth, open, quiet: item.folder && item.name.startsWith('.'), mark, tracking }, ...inner)
      }
      if (listing?.omitted && !wanted) out.push({ path: `more in ${path}`, name: `… and ${listing.omitted} more`, depth, folder: false, open: false, quiet: true, note: true })
      return out
    }
    const all = below(state.root, 0)
    const list = state.branches
    if (!list) return all
    const at = all.findIndex((r) => r.path === list.of)
    if (at < 0 && list.of !== state.root) return all
    const depth = at < 0 ? 0 : all[at].depth + 1
    const plain = { depth, folder: false, open: false, quiet: false }
    const names = list.names.map((name) => ({ ...plain, path: `branch ${name} of ${list.of}`, name, choice: name }))
    all.splice(at + 1, 0, ...(names.length ? names : [{ ...plain, path: `no branches of ${list.of}`, name: 'No other branches', quiet: true, note: true }]))
    return all
  }

  /** The arrow keys and Enter, as in other file trees. Says whether the key meant something. */
  function key(name: string): boolean {
    if (name === 'b') {
      void toggleBranches()
      return true
    }
    if (state.branches) {
      const { at, names } = state.branches
      if (name === 'ArrowDown') chooseBranch(at + 1)
      else if (name === 'ArrowUp') chooseBranch(at < 0 ? names.length - 1 : at - 1)
      else if (name === 'Home') chooseBranch(0)
      else if (name === 'End') chooseBranch(names.length - 1)
      else if (name === 'Enter') void switchBranch()
      else if (name === 'Escape') change({ branches: null })
      else return false
      return true
    }
    if (name === 'n') {
      void openTab()
      return true
    }
    const all = rows().filter((r) => !r.note)
    const at = all.findIndex((r) => r.path === state.picked)
    const row = all[at]
    const goTo = (i: number) => {
      const next = all[Math.max(0, Math.min(all.length - 1, i))]
      if (next) change({ picked: next.path })
    }
    if (name === 'ArrowDown') goTo(at + 1)
    else if (name === 'ArrowUp') goTo(at < 0 ? all.length - 1 : at - 1)
    else if (name === 'Home') goTo(0)
    else if (name === 'End') goTo(all.length - 1)
    else if (!row) return false
    else if (name === 'ArrowRight') {
      if (row.folder && !row.open) void unfold(row.path, true)
      else if (all[at + 1]?.depth > row.depth) goTo(at + 1)
    } else if (name === 'ArrowLeft') {
      if (row.open) void unfold(row.path, false)
      else if (row.depth) goTo(all.slice(0, at).map((r) => r.depth < row.depth).lastIndexOf(true))
    } else if (name === 'Enter') void enter(row.path)
    else if (name === ' ') void pick(row.path)
    else return false
    return true
  }

  /** Moves only when the terminal or its folder is new, so browsing in between is left alone. */
  async function follow(place: Place | null): Promise<void> {
    const mark = place ? `${place.folder}\n${place.id}` : followed
    if (mark === followed) return
    followed = mark
    if (place && place.folder !== state.root) await moveTo(place.folder)
  }

  return {
    state,
    rows,
    key,
    moveTo,
    reload,
    pick,
    enter,
    toggleBranches,
    chooseBranch,
    switchBranch,
    follow,
    current: () => state.picked || state.root,
    setFilter: (filter: string) => change({ filter }),
    closeAll: () => change({ open: [] }),
    showDotfiles(dotfiles: boolean): Promise<void> {
      change({ dotfiles })
      return reload()
    },
    async start(saved: Saved | null, dotfiles: boolean): Promise<void> {
      state.dotfiles = dotfiles
      if (saved) followed = saved.followed
      await moveTo(saved?.root ?? '')
      if (saved && state.root === saved.root) {
        change({ open: saved.open, picked: saved.picked })
        await reload(true)
      }
    },
    async askWhere(): Promise<void> {
      try {
        const { place, fileManager } = await ask('where')
        if (fileManager !== state.fileManager) change({ fileManager })
        await follow(place)
      } catch (reason) {
        complain('Cannot follow the terminal')(reason as Error)
      }
    }
  }
}
