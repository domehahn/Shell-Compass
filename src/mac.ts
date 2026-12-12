// Finds the folder a terminal is in on macOS: zsh, bash and fish move their own process with `cd`,
// so this asks the system for the shell's folder. It reads no environment variables and no keys.
import type { OrcaWorkerApi } from 'orca/worker'
import { execFile } from 'node:child_process'
import { claudeFolder } from './claude'
import { runOrca } from './cli'
import { existing } from './folders'

export type Proc = { pid: number; ppid: number; stat: string; name: string }
export type Tools = { orca: typeof runOrca; run: (program: string, args: string[]) => Promise<string> }

const SHELLS = new Set(['zsh', 'bash', 'fish', 'sh', 'ksh', 'tcsh', 'csh', 'dash', 'nu', 'elvish', 'xonsh', 'pwsh'])

/** Parses `ps -ax -o pid= -o ppid= -o stat= -o comm=`. */
export function parseProcesses(out: string): Proc[] {
  return out.split('\n').flatMap((line) => {
    const m = /^\s*(\d+)\s+(\d+)\s+(\S+)\s+(.+?)\s*$/.exec(line)
    // A login shell is listed as `-zsh`, others as `/bin/zsh`.
    return m ? [{ pid: +m[1], ppid: +m[2], stat: m[3], name: m[4].replace(/^-/, '').split('/').at(-1)! }] : []
  })
}

/** The shell nearest to `root`. macOS starts terminals through `login`, so it is often the child. */
export function shellUnder(procs: readonly Proc[], root: number): number | undefined {
  let level = procs.filter((p) => p.pid === root)
  for (let depth = 0; level.length && depth < 4; depth++) {
    const shell = level.find((p) => SHELLS.has(p.name))
    if (shell) return shell.pid
    level = procs.filter((p) => level.some((up) => up.pid === p.ppid))
  }
}

/** The folder in `lsof -Fn` output. Without a UTF-8 locale lsof writes `ü` as `\xc3\xbc`, so this
 *  gives both readings; the caller keeps the one that exists. */
export function parseLsof(out: string): string[] {
  const name = out.split('\n').find((l) => l.startsWith('n/'))?.slice(1)
  if (!name) return []
  const bytes = name.replace(/\\x([0-9a-f]{2})/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
  return bytes === name ? [name] : [name, Buffer.from(bytes, 'latin1').toString('utf8')]
}

export const system: Tools = {
  orca: runOrca,
  run: (program, args) =>
    new Promise((done, fail) =>
      execFile(program, args, { env: { PATH: '/usr/bin:/bin:/usr/sbin:/sbin', LC_ALL: 'en_US.UTF-8' }, timeout: 5000, maxBuffer: 16 * 1024 * 1024 }, (err, out) =>
        err ? fail(err) : done(out)
      )
    )
}

type Terminals = { terminals: { handle: string; tabId: string; leafId: string; executionHostId?: string }[] }
type Memory = { worktrees: { sessions: { paneKey: string | null; pid: number }[] }[] }

export function createProcessFolders(orca: OrcaWorkerApi, tools: Tools = system) {
  const shells = new Map<string, number>()
  /** Terminals with no shell found (SSH, or just starting): asked again after a growing pause. */
  const missed = new Map<string, { times: number; next: number }>()

  async function findShell(id: string): Promise<number | undefined> {
    if (Date.now() < (missed.get(id)?.next ?? 0)) return
    const [{ terminals }, { worktrees }, ps] = await Promise.all([
      tools.orca<Terminals>('terminal', 'list'),
      tools.orca<Memory>('diagnostics', 'memory'),
      tools.run('/bin/ps', ['-ax', '-o', 'pid=', '-o', 'ppid=', '-o', 'stat=', '-o', 'comm='])
    ])
    const t = terminals.find((t) => t.handle === id && (t.executionHostId ?? 'local') === 'local')
    const root = t && worktrees.flatMap((w) => w.sessions).find((s) => s.paneKey === `${t.tabId}:${t.leafId}`)?.pid
    const shell = root ? shellUnder(parseProcesses(ps), root) : undefined
    if (shell) {
      missed.delete(id)
      shells.set(id, shell)
      return shell
    }
    const times = (missed.get(id)?.times ?? 0) + 1
    missed.set(id, { times, next: Date.now() + Math.min(60_000, 1000 * 2 ** times) })
    if (times === 3) orca.log(`No local shell found for terminal ${id} (${root ? `process ${root}` : 'Orca names no process'})`)
  }

  return async function folderOf(id: string): Promise<string | null> {
    const pid = shells.get(id) ?? (await findShell(id))
    if (!pid) return null
    const { agents } = await orca.host.call('agents.list')
    const agent = agents.find((a) => a.terminalId === id)
    if (agent?.agent === 'claude' && agent.sessionId) {
      // `+` marks the program in front. When that is the shell, Claude has ended.
      const stat = await tools.run('/bin/ps', ['-o', 'stat=', '-p', String(pid)]).catch(() => '+')
      const folder = stat.includes('+') ? null : await claudeFolder(agent.sessionId)
      if (folder) return folder
    }
    const out = await tools.run('/usr/sbin/lsof', ['-a', '-p', String(pid), '-d', 'cwd', '-Fn']).catch(() => '')
    const folder = await existing(parseLsof(out))
    // The shell is gone: look it up again next time.
    if (!out) shells.delete(id)
    return folder
  }
}
