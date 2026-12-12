import { assert, mockHost, mountWorker, test } from 'orca/testing'
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { browse, LIMIT, locate, toPath } from './browse'
import worker from './worker'

const windows = process.platform === 'win32'

async function withFolder(run: (top: string) => Promise<void>): Promise<void> {
  const top = await mkdtemp(path.join(os.tmpdir(), 'browse-'))
  try {
    await run(top)
  } finally {
    await rm(top, { recursive: true, force: true })
  }
}

test('understands typed paths', () => {
  const home = os.homedir()
  assert.equal(toPath(''), home)
  assert.equal(toPath('~'), home)
  assert.equal(toPath(' ~/one/two\n'), path.join(home, 'one', 'two'))
  assert.equal(toPath(`"${home}"`), home)
  if (windows) {
    assert.equal(toPath('~\\one'), path.join(home, 'one'))
    assert.equal(toPath('c:'), 'C:\\')
  } else assert.equal(toPath('/a/name '), '/a/name ')
})

test('lists folders before files, numbers in order, dotfiles on request', () =>
  withFolder(async (top) => {
    for (const d of ['src', '.git']) await mkdir(path.join(top, d))
    for (const f of ['v10.txt', 'v9.txt', '.env']) await writeFile(path.join(top, f), '')
    const names = async (dotfiles: boolean) => (await browse(top, dotfiles)).listing.items.map((i) => i.name)
    assert.deepEqual(await names(false), ['src', 'v9.txt', 'v10.txt'])
    assert.equal((await names(true)).length, 5)
    const file = await browse(path.join(top, 'v9.txt'), false)
    assert.equal(file.listing.path, top)
    assert.equal(file.listing.above, path.dirname(top))
    assert.equal(file.target, path.join(top, 'v9.txt'))
    assert.equal((await browse(path.parse(top).root, false)).listing.above, null)
  }))

test('follows links to folders and survives dead ones', () =>
  withFolder(async (top) => {
    await mkdir(path.join(top, 'real'))
    // Unlike a symlink, a junction needs no administrator rights on Windows.
    await symlink(path.join(top, 'real'), path.join(top, 'alias'), 'junction')
    await symlink(path.join(top, 'nothing'), path.join(top, 'dead'), 'junction')
    const { items } = (await browse(top, true)).listing
    assert.deepEqual(Object.fromEntries(items.map((i) => [i.name, i.folder])), { alias: true, real: true, dead: false })
  }))

test('says how much of a large folder it left out', () =>
  withFolder(async (top) => {
    await Promise.all(Array.from({ length: LIMIT + 3 }, (_, i) => writeFile(path.join(top, `f${i}`), '')))
    const { listing } = await browse(top, true)
    assert.equal(listing.items.length, LIMIT)
    assert.equal(listing.omitted, 3)
  }))

test('finds the workspace of a file', () => {
  const at = (...p: string[]) => path.resolve(path.parse(process.cwd()).root, ...p)
  const all = [{ id: 'outer', path: at('code') }, { id: 'inner', path: at('code', 'app') }, { id: 'near', path: at('code', 'ap') }, { id: 'far', path: at('other'), hostId: 'ssh:1' }]
  const file = at('code', 'app', 'src', 'x.ts')
  assert.deepEqual(locate(file, all), { workspaceId: 'inner', path: path.join('src', 'x.ts') })
  assert.equal(locate(file, all, 'outer')?.workspaceId, 'outer')
  assert.equal(locate(at('elsewhere', 'x'), all), null)
  assert.equal(locate(at('other', 'x'), all), null)
  if (windows) assert.equal(locate(file.toUpperCase(), all)?.workspaceId, 'inner')
})

test('the worker opens a file through its workspace', () =>
  withFolder(async (top) => {
    const host = mockHost({})
    host.respond('workspace.readContext', null)
    host.respond('workspace.list', { workspaces: [{ id: 'w', kind: 'folder', name: 'w', path: top, branch: null, hostId: 'local' }], truncated: false })
    host.respond('editor.open', { opened: true })
    const running = await mountWorker({ default: worker }, { host })
    assert.deepEqual(await running.request('open', { path: path.join(top, 'a', 'b.txt') }), { failed: null })
    assert.deepEqual(host.callsOf('editor.open'), [{ workspaceId: 'w', path: path.join('a', 'b.txt') }])
    await running.deactivate()
  }))
