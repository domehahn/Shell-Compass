// Decides which terminal the panel follows, and reports when that terminal or its folder changes.
import type { OrcaWorkerApi } from 'orca/worker'
import { createPromptFolders } from './folders'
import { frontTerminals, readLayouts, type Front, type VisualLayout } from './layout'
import { createProcessFolders } from './mac'
import type { Place } from './protocol'

const READ_EVERY = 500
// Each CLI call costs about half a second of one CPU core, so it runs only when it can matter.
const LAYOUT_PAUSE = 1000
/** The panel asks every 5 s while it is visible; with no request for this long, all polling stops. */
const IDLE_AFTER = 12_000

/** The place to show: one whose folder is new, else the one already shown, else the first. */
export function choose(before: ReadonlyMap<string, string>, now: readonly Place[], shown: Place | null): Place | null {
  return now.find((p) => before.get(p.id) !== p.folder) ?? now.find((p) => p.id === shown?.id) ?? now[0] ?? null
}

/**
 * With an editor in front, Orca reports the group's first terminal as active. After this plugin opens
 * a file, a move to that first terminal is therefore not a tab switch: keep the terminals from before.
 */
export function holdFront(held: readonly Front[], reported: readonly Front[]): boolean {
  const before = new Set(held.map((f) => f.id))
  const moved = reported.filter((f) => !before.has(f.id))
  return moved.length > 0 && moved.every((f) => f.first)
}

export function createFollower(
  orca: OrcaWorkerApi,
  onChange: (place: Place) => void,
  layouts: () => Promise<VisualLayout[]> = readLayouts,
  folderOf: (terminalId: string) => Promise<string | null> = process.platform === 'darwin' ? createProcessFolders(orca) : createPromptFolders(orca)
) {
  let workspace: string | undefined
  let front: Front[] = []
  let held: { front: Front[]; folders: Map<string, string>; used: boolean } | null = null
  let seen = new Map<string, string>()
  const known = new Map<string, string>()
  let shown: Place | null = null
  let asked = 0
  let layoutBusy = false
  let layoutAt = 0
  let lastError = ''
  let timer: ReturnType<typeof setInterval> | undefined
  let running: Promise<void> | null = null

  function fail(what: string, err: unknown): void {
    const text = `${what}: ${(err as Error).message}`
    if (text !== lastError) orca.log(text)
    lastError = text
  }

  async function refreshLayout(id: string): Promise<void> {
    if (layoutBusy || Date.now() - layoutAt < LAYOUT_PAUSE) return
    layoutBusy = true
    try {
      const layout = (await layouts()).find((l) => l.worktreeId === id)
      if (workspace !== id) return
      const reported = layout ? frontTerminals(layout.root) : []
      if (held && holdFront(held.front, reported)) {
        held.used = true
        // Typing `cd` in the reported terminal shows that it really is in front.
        for (const f of reported) {
          const folder = await folderOf(f.id)
          if (!folder) continue
          if (!held.folders.has(f.id)) held.folders.set(f.id, folder)
          else if (held.folders.get(f.id) !== folder) held = null
          if (!held) break
        }
        if (held) return
      } else if (held && (held.used || reported.some((f) => !held!.front.some((h) => h.id === f.id)))) {
        // The terminal from before is in front again, or another one that is not the first.
        held = null
      }
      front = reported
    } catch (err) {
      fail('Cannot read the active tab', err)
    } finally {
      layoutBusy = false
      layoutAt = Date.now()
    }
  }

  async function step(): Promise<void> {
    const ctx = await orca.host.call('workspace.readContext')
    const id = ctx?.workspaceId
    if (!ctx || !id) return
    if (id !== workspace) {
      workspace = id
      front = []
      held = null
      seen = new Map()
      layoutAt = 0
    }
    const open = new Set(ctx.terminals.map((t) => t.id))
    if (open.size === 1) front = [{ id: ctx.terminals[0].id, first: true }]
    else if (open.size > 1) {
      const job = refreshLayout(id)
      // The first answer needs the layout; after that it refreshes beside the folder reads.
      if (!front.length) await job
    }
    const now: Place[] = []
    for (const f of front.filter((f) => open.has(f.id))) {
      const folder = (await folderOf(f.id)) ?? known.get(f.id)
      if (!folder) continue
      known.set(f.id, folder)
      now.push({ id: f.id, folder })
    }
    if (workspace !== id) return
    const next = choose(seen, now, shown)
    seen = new Map(now.map((p) => [p.id, p.folder]))
    if (!next || (next.id === shown?.id && next.folder === shown.folder)) return
    shown = next
    onChange(next)
  }

  function tick(): Promise<void> {
    running ??= step()
      .catch((err) => fail('Cannot follow the terminal', err))
      .finally(() => {
        running = null
      })
    return running
  }

  function stop(): void {
    clearInterval(timer)
    timer = undefined
  }

  return {
    /** The place to show now. Also keeps the polling going while a panel is visible. */
    async current(): Promise<Place | null> {
      asked = Date.now()
      if (!timer) {
        timer = setInterval(() => (Date.now() - asked > IDLE_AFTER ? stop() : void tick()), READ_EVERY)
        timer.unref?.()
      }
      await tick()
      return shown
    },
    /** Call before opening a file in an Orca editor tab. */
    holdTab(): void {
      held = { front, folders: new Map(), used: false }
    },
    stop
  }
}
