// The Windows and macOS programs the panel uses. Full paths, so a program of the same name elsewhere never runs.
import { execFile, spawn } from 'node:child_process'
import { join } from 'node:path'

const MAC = process.platform === 'darwin'
const WINDOWS = process.env.SystemRoot ?? 'C:\\Windows'

/** Puts text on the clipboard. The text travels in a variable, so it is never run as a command.
 *  (clip.exe would be faster, but it puts its byte order mark on the clipboard too.) */
export function copyText(text: string): Promise<boolean> {
  if (MAC) return copyOnMac(text)
  return new Promise((done) =>
    execFile(
      join(WINDOWS, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
      ['-NoProfile', '-NonInteractive', '-Command', 'Set-Clipboard -Value $env:SHELL_COMPASS_TEXT -ErrorAction Stop'],
      { windowsHide: true, timeout: 10_000, env: { ...process.env, SHELL_COMPASS_TEXT: text } },
      (err) => done(!err)
    )
  )
}

function copyOnMac(text: string): Promise<boolean> {
  return new Promise((done) => {
    // Apps get no locale on macOS, and without one pbcopy garbles umlauts.
    const p = spawn('/usr/bin/pbcopy', [], { env: { ...process.env, LC_ALL: 'en_US.UTF-8' }, stdio: ['pipe', 'ignore', 'ignore'] })
    p.on('close', (code) => done(code === 0))
    p.on('error', () => done(false))
    p.stdin.on('error', () => {})
    p.stdin.end(text)
  })
}

/** Selects the item in Windows Explorer or Finder; never opens it. */
export function reveal(path: string): Promise<boolean> {
  if (MAC) return new Promise((done) => execFile('/usr/bin/open', ['-R', path], (err) => done(!err)))
  return new Promise((done) => {
    // Explorer needs the quotes around the path only. A Windows file name cannot hold a quote.
    if (path.includes('"')) return done(false)
    const p = spawn(join(WINDOWS, 'explorer.exe'), [`/select,"${path}"`], { windowsVerbatimArguments: true, detached: true, stdio: 'ignore' })
    p.on('error', () => done(false))
    // Explorer's exit code says nothing: it is 1 on success too.
    p.on('spawn', () => {
      p.unref()
      done(true)
    })
  })
}
