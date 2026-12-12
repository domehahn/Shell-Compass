// The sidebar panel: an address line, a filter and a tree that moves along with the terminal.
import { atom, Box, Button, Callout, IconButton, Input, plugin, read, Row, set, Text, Toolbar, Tree, update } from 'orca'
import type { PanelContext, TreeItem } from 'orca'
import type { Listing, Place } from './protocol'

/** Orca draws at most 5000 elements in a panel. */
const MOST_ROWS = 3000
const ASK_EVERY = 4000

type View = {
  root: string
  /** Every folder read so far below the root, by path. */
  listings: Record<string, Listing>
  open: string[]
  picked: string
}

const view = atom<View>({ root: '', listings: {}, open: [], picked: '' })
const address = atom('')
const filter = atom('')
const problem = atom('')
const fileManager = atom('file manager')
const lastRoot = atom('lastRoot', '', { persist: 'workspace' })
const dotfiles = atom('dotfiles', true, { persist: 'plugin' })

const change = (part: Partial<View>) => update(view, (v) => ({ ...v, ...part }))
const fetchFolder = (path: string) => plugin.request('browse', { path, dotfiles: read(dotfiles) })
const complain = (what: string) => (reason: Error) => set(problem, `${what}: ${reason.message}`)

/** Counts the moves to a new root, so a slow answer cannot replace a newer one. */
let turn = 0

async function moveTo(path: string): Promise<void> {
  const mine = ++turn
  try {
    const { listing, target } = await fetchFolder(path)
    if (mine !== turn) return
    set(view, { root: listing.path, listings: { [listing.path]: listing }, open: [], picked: target ?? '' })
    set(address, listing.path)
    set(lastRoot, listing.path)
    set(filter, '')
    set(problem, '')
  } catch (reason) {
    if (mine === turn) complain(`Cannot open ${path}`)(reason as Error)
  }
}

/** Reads the root and all open folders again and leaves them open. Folders that are gone drop out. */
async function reload(): Promise<void> {
  const mine = turn
  const { root, open } = read(view)
  if (!root) return moveTo('')
  const answers = await Promise.allSettled([root, ...open].map(fetchFolder))
  if (mine !== turn) return
  if (answers[0].status === 'rejected') return complain(`Cannot open ${root}`)(answers[0].reason)
  const fresh = answers.flatMap((a) => (a.status === 'fulfilled' ? [a.value.listing] : []))
  const listings = Object.fromEntries(fresh.map((l) => [l.path, l]))
  change({ listings, open: open.filter((p) => p in listings) })
  set(problem, '')
}

async function unfold(path: string, wanted: boolean): Promise<void> {
  const mine = turn
  const others = read(view).open.filter((p) => p !== path)
  change({ open: wanted ? [...others, path] : others })
  if (!wanted || read(view).listings[path]) return
  try {
    const { listing } = await fetchFolder(path)
    if (mine === turn) update(view, (v) => ({ ...v, listings: { ...v.listings, [path]: listing } }))
  } catch (reason) {
    if (mine !== turn) return
    update(view, (v) => ({ ...v, open: v.open.filter((p) => p !== path) }))
    complain(`Cannot open ${path}`)(reason as Error)
  }
}

function itemAt(path: string) {
  return Object.values(read(view).listings)
    .flatMap((l) => l.items)
    .find((i) => i.path === path)
}

function pick(path: string): void {
  change({ picked: path })
  if (itemAt(path)?.folder) void unfold(path, !read(view).open.includes(path))
}

async function enter(path: string): Promise<void> {
  const item = itemAt(path)
  if (!item) return
  if (item.folder) return moveTo(path)
  const { failed } = await plugin.request('open', { path })
  set(problem, failed ? `Cannot open ${item.name}: ${failed}` : '')
}

/** The rows below `path`. With a filter: matching rows, and the open folders that contain one. */
function rows(path: string, wanted: string, room: { left: number }): TreeItem[] {
  const { listings } = read(view)
  const listing = listings[path]
  if (!listing) return []
  const out: TreeItem[] = []
  for (const item of listing.items) {
    if (room.left <= 0) break
    const below = item.folder && listings[item.path] ? rows(item.path, wanted, room) : undefined
    if (wanted && !below?.length && !item.name.toLowerCase().includes(wanted)) continue
    room.left--
    out.push({ key: item.path, label: item.name, icon: item.folder ? 'folder' : 'file', ...(below ? { children: below } : { hasChildren: item.folder }) })
  }
  if (listing.omitted && !wanted) out.push({ key: `more in ${path}`, label: `… and ${listing.omitted} more`, disabled: true })
  return out
}

let followed = ''

/** Moves only when the terminal or its folder is new, so browsing in between is left alone. */
function follow(place: Place | null): void {
  const mark = place ? `${place.folder}\n${place.id}` : followed
  if (mark === followed) return
  followed = mark
  if (place && place.folder !== read(view).root) void moveTo(place.folder)
}

async function askWhere(): Promise<void> {
  const answer = await plugin.request('where')
  set(fileManager, answer.fileManager)
  follow(answer.place)
}

export function setup({ subscriptions, visible }: PanelContext): () => void {
  subscriptions.push(plugin.on('moved', follow))
  const ask = () => askWhere().catch(complain('Cannot follow the terminal'))
  void moveTo(read(lastRoot)).then(ask)
  const beat = setInterval(() => read(visible) && void ask(), ASK_EVERY)
  return () => clearInterval(beat)
}

export default function FolderPanel() {
  const { root, listings, open, picked } = read(view)
  const here = listings[root]
  const current = picked || root
  const shown = read(dotfiles)
  return (
    <Box height="100%" gap="xs">
      <Toolbar label="Folder" gap="xs">
        <Button size="xs" variant="outline" tooltip="Folder above" disabled={!here?.above} onPress={() => here?.above && moveTo(here.above)}>
          ↑
        </Button>
        <IconButton size="xs" variant="ghost" icon="refresh" label="Read again" onPress={reload} />
        <IconButton size="xs" variant="ghost" icon="collapse" label="Close all folders" disabled={!open.length} onPress={() => change({ open: [] })} />
        <IconButton
          size="xs"
          variant="ghost"
          icon="filter"
          label={shown ? 'Hide names that start with a dot' : 'Show names that start with a dot'}
          tone={shown ? 'neutral' : 'accent'}
          onPress={() => {
            set(dotfiles, !shown)
            return reload()
          }}
        />
        <Text weight="medium" truncate>
          {here?.name ?? ''}
        </Text>
      </Toolbar>
      <Input label="Address" labelHidden placeholder="Path, then Enter" value={read(address)} onChange={(text) => set(address, text)} onSubmit={moveTo} />
      <Input label="Filter" labelHidden type="search" placeholder="Filter by name" value={read(filter)} onChange={(text) => set(filter, text)} />
      {read(problem) && <Callout tone="warning">{read(problem)}</Callout>}
      <Box grow minHeight={0} scroll="y">
        <Tree
          label={`Contents of ${here?.name ?? 'the folder'}`}
          maxHeight="none"
          items={rows(root, read(filter).trim().toLowerCase(), { left: MOST_ROWS })}
          selected={picked}
          expanded={open}
          onSelect={(row) => pick(row.key)}
          onToggle={(row) => void unfold(row.key, row.expanded)}
          onAction={(row) => void enter(row.key)}
        />
      </Box>
      <Row gap="xs" align="center">
        <IconButton size="xs" variant="ghost" icon="copy" label="Copy path" disabled={!current} onPress={() => plugin.request('copy', { text: current })} />
        <IconButton size="xs" variant="ghost" icon="open-external" label={`Show in ${read(fileManager)}`} disabled={!current} onPress={() => plugin.request('show', { path: current })} />
        <Text size="xs" muted truncate>
          {current}
        </Text>
      </Row>
    </Box>
  )
}
