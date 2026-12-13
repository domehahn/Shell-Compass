import { assert, test } from 'orca/testing'
import type { Item, Listing, Marks, Place } from './protocol'
import { branchHint, branchLabel, createTree, type Ask, type Saved } from './tree'

/** A small made-up disk: folder path to the names in it; a name ending in `/` is a folder. */
const DISK: Record<string, string[]> = {
  'X:\\': ['work/'],
  'X:\\work': ['.cache/', 'app/', 'lib/', '.env', 'todo.txt'],
  'X:\\work\\app': ['test/', 'main.ts'],
  'X:\\work\\lib': [],
  'X:\\work\\.cache': [],
  'X:\\work\\app\\test': ['a.ts']
}

function listingOf(path: string, disk: Record<string, string[]>): Listing {
  const names = disk[path]
  if (!names) throw new Error('no such folder')
  const base = path.endsWith('\\') ? path : `${path}\\`
  const items: Item[] = names.map((n) => ({ path: base + n.replace('/', ''), name: n.replace('/', ''), folder: n.endsWith('/'), ...(n === 'app/' ? { branch: 'main' } : {}) }))
  const cut = path.lastIndexOf('\\')
  return { path, name: path.slice(cut + 1) || path, above: path === 'X:\\' ? null : cut === 2 ? 'X:\\' : path.slice(0, cut), items, omitted: 0 }
}

async function start(given: { place?: Place; saved?: Saved; marks?: Marks; names?: string[] } = {}) {
  const sent: string[] = []
  const asked: string[] = []
  const disk = { ...DISK }
  let saved: Saved | null = null
  const answers: Record<string, (input: never) => unknown> = {
    browse: ({ path }: { path: string }) => ({ listing: listingOf(path || 'X:\\work', disk), target: null }),
    marks: () => given.marks ?? { items: {}, inside: {} },
    tracking: ({ paths }: { paths: string[] }) => (asked.push(...paths), { 'X:\\work\\app': { upstream: 'origin/main', ahead: 2, behind: 1, gone: false } }),
    where: () => ({ place: given.place ?? null, fileManager: 'Explorer' }),
    open: ({ path }: { path: string }) => (sent.push(`open ${path}`), { failed: path.endsWith('todo.txt') ? 'locked' : null }),
    tab: ({ path }: { path: string }) => (sent.push(`tab ${path}`), { failed: path.endsWith('lib') ? 'no room' : null }),
    branches: () => ({ names: given.names ?? ['fix', 'origin/new'], failed: null }),
    switch: ({ path, branch }: { path: string; branch: string }) => (sent.push(`switch ${path} ${branch}`), { failed: branch === 'fix' ? null : 'changes in the way' })
  }
  const ask = (async (name: string, input: never) => answers[name](input)) as unknown as Ask
  const tree = createTree(ask, () => {}, (s) => (saved = s))
  await tree.start(given.saved ?? null, true)
  await tree.askWhere()
  const press = async (...keys: string[]) => {
    for (const k of keys) {
      tree.key(k)
      await new Promise((done) => setTimeout(done, 1))
    }
  }
  const names = () => tree.rows().map((r) => r.name)
  return { tree, sent, asked, disk, press, names, saved: () => saved, root: () => tree.state.root }
}

test('a click opens a folder in place, Enter goes into it', async () => {
  const { tree, root, names, press } = await start()
  assert.equal(root(), 'X:\\work')
  await tree.pick('X:\\work\\app')
  assert.deepEqual(names(), ['.cache', 'app', 'test', 'main.ts', 'lib', '.env', 'todo.txt'])
  await tree.pick('X:\\work\\app')
  assert.equal(names().length, 5)
  await press('Enter')
  assert.equal(root(), 'X:\\work\\app')
})

test('the arrow keys walk through the tree', async () => {
  const { tree, press } = await start()
  const at = async (...keys: string[]) => (await press(...keys), tree.state.picked.replace('X:\\work\\', ''))
  assert.equal(await at('ArrowDown', 'ArrowDown'), 'app')
  assert.equal(await at('ArrowRight'), 'app')
  assert.equal(await at('ArrowRight'), 'app\\test')
  assert.equal(await at('ArrowRight', 'ArrowRight'), 'app\\test\\a.ts')
  assert.equal(await at('ArrowLeft'), 'app\\test')
  assert.equal(await at('ArrowLeft', 'ArrowLeft'), 'app')
  assert.equal(await at('ArrowLeft', 'ArrowDown'), 'lib')
  assert.equal(await at('End', 'ArrowDown'), 'todo.txt')
  assert.equal(await at('Home', 'ArrowUp'), '.cache')
  assert.equal(tree.key('x'), false)
})

test('keeps the view when there is no such folder, and shows why a file did not open', async () => {
  const { tree, root } = await start()
  await tree.moveTo('X:\\nowhere')
  assert.equal(root(), 'X:\\work')
  assert.equal(tree.state.problem, 'Cannot open X:\\nowhere: no such folder')
  await tree.enter('X:\\work\\todo.txt')
  assert.equal(tree.state.problem, 'Cannot open todo.txt: locked')
})

test('reading again keeps folders open and drops those that are gone', async () => {
  const { tree, disk } = await start()
  await tree.pick('X:\\work\\app')
  await tree.pick('X:\\work\\lib')
  delete disk['X:\\work\\lib']
  await tree.reload()
  assert.deepEqual(tree.state.open, ['X:\\work\\app'])
})

test('the filter also finds names inside open folders', async () => {
  const { tree, names } = await start()
  await tree.pick('X:\\work\\app')
  tree.setFilter('MAIN')
  assert.deepEqual(names(), ['app', 'main.ts'])
})

test('moves with the terminal and leaves browsing alone in between', async () => {
  const { tree, root } = await start({ place: { id: 'one', folder: 'X:\\work\\app' } })
  assert.equal(root(), 'X:\\work\\app')
  await tree.enter('X:\\work\\app\\test')
  await tree.follow({ id: 'one', folder: 'X:\\work\\app' })
  assert.equal(root(), 'X:\\work\\app\\test')
  await tree.follow({ id: 'two', folder: 'X:\\work\\lib' })
  assert.equal(root(), 'X:\\work\\lib')
})

test('comes back as it was after the panel was closed', async () => {
  const place = { id: 'one', folder: 'X:\\work\\lib' }
  const first = await start({ place })
  await first.tree.moveTo('X:\\work')
  await first.tree.pick('X:\\work\\app')
  const { tree, root } = await start({ place, saved: first.saved()! })
  assert.equal(root(), 'X:\\work')
  assert.deepEqual(tree.state.open, ['X:\\work\\app'])
})

test('greys folders with a dot and passes marks on to what is in a new folder', async () => {
  const app = 'X:\\work\\app'
  const { tree } = await start({ marks: { items: { [app]: 'untracked', 'X:\\work\\todo.txt': 'modified' }, inside: { [app]: 'untracked' } } })
  await tree.pick(app)
  const rows = Object.fromEntries(tree.rows().map((r) => [r.name, r]))
  assert.deepEqual(Object.values(rows).filter((r) => r.quiet).map((r) => r.name), ['.cache'])
  assert.equal(rows['main.ts'].mark, 'untracked')
  assert.equal(rows['todo.txt'].mark, 'modified')
  assert.equal(rows.lib.mark, undefined)
})

test('b lists branches, Enter switches, b again leaves everything as it is', async () => {
  const { tree, sent, press, names } = await start()
  await press('ArrowDown', 'b')
  assert.equal(tree.state.branches, null, 'only for repositories')
  await press('ArrowDown', 'b')
  assert.deepEqual(names(), ['.cache', 'app', 'fix', 'origin/new', 'lib', '.env', 'todo.txt'])
  await press('Enter')
  assert.deepEqual(sent, [], 'Enter without a choice does nothing')
  await press('ArrowDown', 'b')
  assert.equal(names().length, 5)
  assert.equal(tree.state.picked, 'X:\\work\\app')
  await press('b', 'ArrowDown', 'Escape')
  assert.deepEqual(sent, [])
  await press('b', 'ArrowDown', 'Enter')
  assert.deepEqual(sent, ['switch X:\\work\\app fix'])
  await press('b', 'ArrowDown', 'ArrowDown', 'ArrowDown', 'Enter')
  assert.equal(tree.state.problem, 'Cannot switch to origin/new: changes in the way')
  assert.equal(tree.state.busy, false)
})

test('n opens the chosen folder in a new tab', async () => {
  const { tree, sent, press } = await start()
  await press('n', 'ArrowDown', 'ArrowDown', 'n')
  assert.deepEqual(sent, ['tab X:\\work', 'tab X:\\work\\app'])
  await press('End', 'n')
  assert.equal(sent.length, 2, 'not for files')
  await press('ArrowUp', 'ArrowUp', 'n')
  assert.equal(tree.state.problem, 'Cannot open a tab in X:\\work\\lib: no room')
})

test('says when there is no other branch', async () => {
  const { press, names, sent } = await start({ names: [] })
  await press('ArrowDown', 'ArrowDown', 'b', 'ArrowDown', 'Enter')
  assert.ok(names().includes('No other branches'))
  assert.deepEqual(sent, [])
})

test('shows how far a repository is ahead of and behind its upstream', async () => {
  const { tree, asked } = await start()
  assert.ok(asked.includes('X:\\work\\app'))
  const app = tree.rows().find((r) => r.name === 'app')!
  assert.deepEqual(app.tracking, { upstream: 'origin/main', ahead: 2, behind: 1, gone: false })
  assert.equal(tree.rows().find((r) => r.name === 'lib')!.tracking, undefined)
  assert.equal(branchLabel('main', app.tracking), 'main ↑2 ↓1')
  assert.equal(branchLabel('main', { upstream: 'origin/main', ahead: 0, behind: 0, gone: false }), 'main')
  assert.equal(branchLabel('main'), 'main')
  assert.match(branchHint('main', app.tracking), /2 commits not pushed to origin\/main\. 1 commit on origin\/main not pulled/)
  assert.match(branchHint('main', { upstream: 'origin/x', ahead: 0, behind: 0, gone: true }), /no longer exists/)
  assert.match(branchHint('main'), /no upstream\.$/)
})
