import { assert, mockHost, mountWorker, test } from 'orca/testing'
import { mkdirSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { cliPaths } from './cli'
import { createProcessFolders, parseLsof, parseProcesses, shellUnder, type Tools } from './mac'

const PS = ['    1     0 Ss   /sbin/launchd', '  100     1 Ss   /usr/bin/login', '  101   100 S+   -zsh', '  102   101 S    /opt/my tools/node', '  200     1 Ss+  /bin/bash', '  300     1 S    /usr/bin/ssh'].join('\n')

test('finds the shell of a terminal, also behind login', () => {
  const procs = parseProcesses(PS)
  assert.deepEqual(procs[2], { pid: 101, ppid: 100, stat: 'S+', name: 'zsh' })
  assert.equal(procs[3].name, 'node')
  assert.equal(shellUnder(procs, 100), 101)
  assert.equal(shellUnder(procs, 200), 200)
  assert.equal(shellUnder(procs, 300), undefined)
  assert.equal(shellUnder(procs, 999), undefined)
})

test('reads the folder from lsof, with or without escaped umlauts', () => {
  assert.deepEqual(parseLsof('p101\nfcwd\nn/Users/me/a b\n'), ['/Users/me/a b'])
  assert.equal(parseLsof('p101\nfcwd\nn/Users/me/\\xc3\\xbcber\n').at(-1), '/Users/me/über')
  assert.deepEqual(parseLsof(''), [])
})

test("finds Orca's tool from inside a helper app", () => {
  const exec = '/Volumes/X/Orca.app/Contents/Frameworks/Orca Helper.app/Contents/MacOS/Orca Helper'
  assert.equal(cliPaths('darwin', exec)[0], '/Volumes/X/Orca.app/Contents/Resources/bin/orca')
  assert.equal(cliPaths('darwin', '/usr/local/bin/node')[0], '/Applications/Orca.app/Contents/Resources/bin/orca')
})

test('goes from terminal to pane to process to folder, and looks up the shell once', async () => {
  // lsof names are absolute macOS paths, so this one test needs a folder that exists as `/...`.
  const dir = mkdtempSync(join(tmpdir(), 'ft-'))
  mkdirSync(join(dir, 'a'))
  const slash = (p: string) => p.replace(/^[A-Za-z]:/, '').replaceAll('\\', '/')
  let sweeps = 0
  let folder = slash(dir)
  const tools = {
    orca: async (command: string) =>
      command === 'terminal'
        ? { terminals: [{ handle: 't', tabId: 'tab', leafId: 'leaf', executionHostId: 'local' }, { handle: 'far', tabId: 'x', leafId: 'y', executionHostId: 'ssh:1' }] }
        : (sweeps++, { worktrees: [{ sessions: [{ paneKey: 'tab:leaf', pid: 100 }, { paneKey: 'x:y', pid: 200 }] }] }),
    run: async (program: string) => (program === '/bin/ps' ? PS : `p101\nfcwd\nn${folder}\n`)
  } as unknown as Tools
  const host = mockHost({})
  host.respond('agents.list', { agents: [] })
  let folderOf!: ReturnType<typeof createProcessFolders>
  const worker = await mountWorker({ default: (orca) => void (folderOf = createProcessFolders(orca, tools)) }, { host })
  assert.equal(await folderOf('t'), folder)
  folder = slash(join(dir, 'a'))
  assert.equal(await folderOf('t'), folder)
  assert.equal(sweeps, 1)
  assert.equal(await folderOf('far'), null)
  assert.equal(await folderOf('far'), null)
  assert.equal(sweeps, 2)
  await worker.deactivate()
})
