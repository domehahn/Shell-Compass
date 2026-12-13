// Opens a new terminal tab of Orca in a folder.
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { runOrca } from './cli'

/** What is typed into the new terminal. The folder is only text, whatever it is called. */
export function goTo(folder: string, windows = process.platform === 'win32'): string {
  if (/[\x00-\x1f\x7f]/.test(folder)) throw new Error('Its name holds control characters')
  // PowerShell also ends a text at typographic quotes. Doubled, they stand for themselves.
  return windows ? `cd -LiteralPath '${folder.replace(/['‘’‚‛]/g, '$&$&')}'` : `cd '${folder.replaceAll("'", "'\\''")}'`
}

/** Orca starts terminals in the folder of the workspace, so the new one is sent on with `cd`. */
export async function openTab(folder: string, workspace: string, run: (...args: string[]) => Promise<unknown> = runOrca, windows = process.platform === 'win32'): Promise<void> {
  const create = (...shell: string[]) => run('terminal', 'create', '--worktree', `id:${workspace}`, ...shell, '--command', goTo(folder, windows), '--focus')
  // On Windows the shell has to be known, because each one quotes differently.
  await (windows ? create('--shell', windowsShell()) : create())
}

let shell: string | undefined
function windowsShell(): string {
  return (shell ??= (process.env.PATH ?? '').split(';').some((p) => /^[a-z]:[\\/]/i.test(p) && existsSync(join(p, 'pwsh.exe'))) ? 'pwsh.exe' : 'powershell.exe')
}
