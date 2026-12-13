// Runs the macOS code against the real system: a real shell, ps, lsof and the clipboard.
// Orca itself is not there, so its two answers (terminal list, process ids) are stood in for.
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

// The sources import each other without `.ts`, as Orca loads them.
registerHooks({
  resolve: (name, context, next) => next(/^\.{1,2}\/[\w/-]+$/.test(name) ? `${name}.ts` : name, context)
})
const { createProcessFolders, system } = await import('../src/mac.ts')
const { branchOf } = await import('../src/browse.ts')
const { listBranches, readMarks, switchBranch } = await import('../src/git.ts')
const { copyText } = await import('../src/system.ts')

const top = realpathSync(mkdtempSync(join(tmpdir(), 'compass-')))
const there = join(top, 'Über uns')
mkdirSync(there)

// Python gives the shell a terminal, as Orca does.
const terminal = spawn('python3', ['-c', "import pty; pty.spawn(['/bin/zsh', '-f'])"], { cwd: top, stdio: ['pipe', 'ignore', 'inherit'] })
try {
  await sleep(1500)
  const orca = { log: console.log, host: { call: async () => ({ agents: [] }) } }
  const answers = {
    terminal: { terminals: [{ handle: 't', tabId: 'a', leafId: 'b', executionHostId: 'local' }] },
    diagnostics: { worktrees: [{ sessions: [{ paneKey: 'a:b', pid: terminal.pid }] }] }
  }
  const folderOf = createProcessFolders(orca, { orca: async (command) => answers[command], run: system.run })
  assert.equal(await folderOf('t'), top)
  terminal.stdin.write(`cd '${there}'\n`)
  await sleep(1000)
  assert.equal((await folderOf('t'))?.normalize(), there.normalize())
  console.log('ok: follows cd')

  assert.equal(await copyText(there), true)
  assert.equal(execFileSync('/usr/bin/pbpaste', { encoding: 'utf8', env: { LC_ALL: 'en_US.UTF-8' } }), there)
  console.log('ok: copies paths')

  const git = (...args) => execFileSync('git', ['-C', top, '-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args])
  git('init', '-q', '-b', 'main')
  git('commit', '-q', '--allow-empty', '-m', 'one')
  git('branch', 'other')
  writeFileSync(join(there, 'new'), '')
  assert.deepEqual((await readMarks([top, there])).items, { [there]: 'untracked' })
  assert.deepEqual(await listBranches(top), ['other'])
  await switchBranch(top, 'other')
  assert.equal(await branchOf(top), 'other')
  console.log('ok: shows changes and switches branches')
} finally {
  terminal.kill()
}
