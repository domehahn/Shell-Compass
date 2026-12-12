// Finds the folder a terminal is in on Windows.
// PowerShell's `cd` does not change the folder of its process, so reading the process does not help.
// The prompt does name the folder, so this reads the newest prompt in the terminal's output.
import type { OrcaWorkerApi } from 'orca/worker'
import { stat } from 'node:fs/promises'
import { claudeFolder } from './claude'

// `PS C:\dev>`, also after `(venv) ` or `[DBG]: `, and cmd's `C:\dev>`. Drive paths only: output
// that prints `PS \\server\share>` must not make this plugin contact that server. A remote
// session's `[server]: PS C:\>` does not match, because that folder is on the other computer.
const PROMPT = /^(?:\([^()]*\) )?(?:(?:\[DBG\]: )?PS )?([A-Za-z]:\\[^<>:"|?*]*)(>?)/

/** A narrow pane breaks a long prompt over this many lines at most. */
const MAX_ROWS = 4

/** The folder the prompt starting at `lines[0]` names, and the lines it takes. A break can swallow a
 *  space, so a broken prompt gives every reading; the caller keeps the one that exists. */
export function readPrompt(lines: readonly string[]): { folders: string[]; rows: number } | null {
  const start = PROMPT.exec(lines[0] ?? '')
  if (!start) return null
  if (start[2]) return { folders: [start[1]], rows: 1 }
  if (start[0].length !== lines[0].length) return null
  let folders = [start[1]]
  for (let i = 1; i < Math.min(lines.length, MAX_ROWS); i++) {
    const [, text, end] = /^([^<>:"|?*]*)(>?)/.exec(lines[i])!
    folders = folders.flatMap((f) => [f + text, `${f} ${text}`])
    if (end) return { folders, rows: i + 1 }
    if (text.length !== lines[i].length) return null
  }
  return null
}

/** The newest prompt's folder, and whether that prompt is the last line, waiting for input. */
export function lastPrompt(lines: readonly string[]): { folders: string[]; waiting: boolean } {
  let end = lines.length
  while (end && !lines[end - 1].trim()) end--
  for (let i = end - 1; i >= 0; i--) {
    const prompt = readPrompt(lines.slice(i, Math.min(end, i + MAX_ROWS)))
    if (prompt) return { folders: prompt.folders, waiting: i + prompt.rows === end }
  }
  return { folders: [], waiting: false }
}

/** The first of `folders` that exists. */
export async function existing(folders: readonly string[]): Promise<string | null> {
  for (const f of folders) if (await stat(f).then((s) => s.isDirectory(), () => false)) return f
  return null
}

/** On Windows: reads the folder of a terminal from its prompt. */
export function createPromptFolders(orca: OrcaWorkerApi) {
  return async function folderOf(id: string): Promise<string | null> {
    const { lines } = await orca.host.call('terminal.read', { terminalId: id, maxLines: 200 })
    const prompt = lastPrompt(lines)
    if (prompt.waiting) return existing(prompt.folders)
    // An agent's screen can quote any prompt, so its text is never used.
    const { agents } = await orca.host.call('agents.list')
    const agent = agents.find((a) => a.terminalId === id)
    if (!agent) return existing(prompt.folders)
    return agent.agent === 'claude' && agent.sessionId ? claudeFolder(agent.sessionId) : null
  }
}
