import { assert, mockHost, mount, test } from 'orca/testing'
import * as panel from './panel'
import type { Item, Listing, Place } from './protocol'

const tree = { role: 'tree' } as const

/** A small made-up disk: folder path to the names in it; a name ending in `/` is a folder. */
const DISK: Record<string, string[]> = {
  'X:\\': ['work/'],
  'X:\\work': ['app/', 'lib/', 'todo.txt'],
  'X:\\work\\app': ['main.ts', 'test/'],
  'X:\\work\\lib': [],
  'X:\\work\\app\\test': ['a.ts']
}

function listingOf(path: string): Listing {
  const names = DISK[path]
  if (!names) throw new Error('no such folder')
  const base = path.endsWith('\\') ? path : `${path}\\`
  const items: Item[] = names.map((n) => ({ path: base + n.replace('/', ''), name: n.replace('/', ''), folder: n.endsWith('/') }))
  const cut = path.lastIndexOf('\\')
  return { path, name: path.slice(cut + 1) || path, above: path === 'X:\\' ? null : cut === 2 ? 'X:\\' : path.slice(0, cut), items, omitted: 0 }
}

async function start(place: Place | null = null) {
  const sent: [string, unknown][] = []
  const host = mockHost({
    requests: {
      browse: ({ path }) => ({ listing: listingOf(path || 'X:\\work'), target: null }),
      where: () => ({ place, fileManager: 'Explorer' }),
      open: (input) => (sent.push(['open', input.path]), { failed: input.path.endsWith('todo.txt') ? 'locked' : null }),
      copy: (input) => (sent.push(['copy', input.text]), { done: true }),
      show: (input) => (sent.push(['show', input.path]), { done: true })
    }
  })
  const view = await mount(panel, { host })
  await view.settled()
  return { view, sent, root: () => view.persisted.workspace.lastRoot }
}

test('a click opens a folder in place, Enter goes into it, the arrow goes up', async () => {
  const { view, root } = await start()
  assert.equal(root(), 'X:\\work')
  await view.selectItem(tree, 'X:\\work\\app')
  assert.deepEqual([...view.expandedOf(tree)], ['X:\\work\\app'])
  await view.collapse(tree, 'X:\\work\\app')
  assert.deepEqual([...view.expandedOf(tree)], [])
  await view.activateItem(tree, 'X:\\work\\app')
  assert.equal(root(), 'X:\\work\\app')
  await view.press({ text: '↑' })
  await view.press({ text: '↑' })
  assert.equal(root(), 'X:\\')
  assert.deepEqual(view.errors, [])
  await view.unmount()
})

test('the address line goes to a folder and keeps the view when there is none', async () => {
  const { view, root } = await start()
  await view.type({ label: 'Address' }, 'X:\\work\\lib', { replace: true, submit: true })
  assert.equal(root(), 'X:\\work\\lib')
  await view.type({ label: 'Address' }, 'X:\\nowhere', { replace: true, submit: true })
  assert.equal(root(), 'X:\\work\\lib')
  assert.ok(view.find({ text: 'Cannot open X:\\nowhere: no such folder' }))
  await view.unmount()
})

test('files open in Orca, and a failure is shown', async () => {
  const { view, sent } = await start()
  await view.activateItem(tree, 'X:\\work\\todo.txt')
  assert.ok(view.find({ text: 'Cannot open todo.txt: locked' }))
  await view.press({ label: 'Copy path' })
  await view.selectItem(tree, 'X:\\work\\todo.txt')
  await view.press({ label: 'Copy path' })
  await view.press({ label: 'Show in Explorer' })
  assert.deepEqual(sent, [['open', 'X:\\work\\todo.txt'], ['copy', 'X:\\work'], ['copy', 'X:\\work\\todo.txt'], ['show', 'X:\\work\\todo.txt']])
  await view.unmount()
})

test('reading again keeps folders open and drops those that are gone', async () => {
  const { view } = await start()
  await view.selectItem(tree, 'X:\\work\\app')
  await view.selectItem(tree, 'X:\\work\\lib')
  const lib = DISK['X:\\work\\lib']
  delete DISK['X:\\work\\lib']
  try {
    await view.press({ label: 'Read again' })
    assert.deepEqual([...view.expandedOf(tree)], ['X:\\work\\app'])
  } finally {
    DISK['X:\\work\\lib'] = lib
    await view.unmount()
  }
})

test('the filter also finds names inside open folders', async () => {
  const { view } = await start()
  await view.selectItem(tree, 'X:\\work\\app')
  await view.type({ label: 'Filter' }, 'MAIN')
  const drawn = JSON.stringify(view.tree())
  assert.ok(drawn.includes('main.ts'))
  assert.ok(!drawn.includes('todo.txt'))
  await view.unmount()
})

test('moves with the terminal and leaves browsing alone in between', async () => {
  const { view, root } = await start({ id: 'one', folder: 'X:\\work\\app' })
  assert.equal(root(), 'X:\\work\\app')
  await view.activateItem(tree, 'X:\\work\\app\\test')
  await view.post('moved', { id: 'one', folder: 'X:\\work\\app' })
  await view.settled()
  assert.equal(root(), 'X:\\work\\app\\test')
  await view.post('moved', { id: 'two', folder: 'X:\\work\\lib' })
  await view.settled()
  assert.equal(root(), 'X:\\work\\lib')
  assert.deepEqual(view.errors, [])
  await view.unmount()
})
