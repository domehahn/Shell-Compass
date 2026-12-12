// Finds the folder a Claude Code session works in. Its process stays where it was started, but each
// line of the session's log names the folder at that moment.
import { open, readdir } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

/** How much of the end of the log to read; more only when the last lines are very long. */
const PARTS = [128 * 1024, 4 * 1024 * 1024]

const logs = new Map<string, string>()

async function findLog(sessionId: string, home: string): Promise<string | undefined> {
  const cached = logs.get(sessionId)
  if (cached) return cached
  const projects = path.join(home, 'projects')
  const wanted = `${sessionId}.jsonl`
  for (const project of await readdir(projects, { withFileTypes: true })) {
    if (!project.isDirectory()) continue
    const folder = path.join(projects, project.name)
    if ((await readdir(folder)).includes(wanted)) {
      logs.set(sessionId, path.join(folder, wanted))
      return logs.get(sessionId)
    }
  }
}

/** The folder named by the newest complete line that has one. */
export function newestFolder(log: string): string | null {
  for (const line of log.split('\n').reverse()) {
    if (!line.includes('"cwd"')) continue
    try {
      const { cwd } = JSON.parse(line)
      if (typeof cwd === 'string' && cwd) return cwd
    } catch {
      // The first line of the part read, or one still being written.
    }
  }
  return null
}

export async function claudeFolder(sessionId: string, home = process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude')): Promise<string | null> {
  const log = await findLog(sessionId, home).catch(() => undefined)
  if (!log) return null
  const file = await open(log).catch(() => null)
  if (!file) return null
  try {
    const { size } = await file.stat()
    for (const part of PARTS) {
      const length = Math.min(size, part)
      const { buffer, bytesRead } = await file.read({ buffer: Buffer.alloc(length), position: size - length })
      const folder = newestFolder(buffer.toString('utf8', 0, bytesRead))
      if (folder || length === size) return folder
    }
    return null
  } finally {
    await file.close()
  }
}
