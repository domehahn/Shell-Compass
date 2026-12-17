// Explicit panel action for profile changes; refresh only an intact, opted-in block.
import { createHash, randomUUID } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { existsSync, lstatSync, readFileSync, mkdirSync, writeFileSync, renameSync, unlinkSync, rmdirSync, readdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, isAbsolute, join } from 'node:path'
import { TextDecoder } from 'node:util'
import { assets } from './shell-assets'

export type ShellKind = 'zsh' | 'pwsh' | 'windows-powershell'
export type ShellTarget = { shell: ShellKind; label: string; profile: string }
export type ShellStatus = ShellTarget & { state: 'off' | 'on' | 'conflict'; message: string }
type Files = Record<string, string>
type Action = 'status' | 'enable' | 'disable'
const BEGIN = '# >>> Shell Compass (Orca managed) >>>'
const END = '# <<< Shell Compass (Orca managed) <<<'
const rootPath = () => join(homedir(), '.shell-compass-orca')

function file(path: string): Buffer | null {
  try {
    const stat = lstatSync(path)
    if (!stat.isFile() || stat.isSymbolicLink() || stat.size > 2 * 1024 * 1024) throw new Error('Unsupported file: ' + path)
    return readFileSync(path)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw error
  }
}
function directory(path: string, create = false): boolean {
  if (create) mkdirSync(path, { recursive: true, mode: 0o700 })
  try {
    const stat = lstatSync(path)
    if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error('Not a regular directory: ' + path)
    return true
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false
    throw error
  }
}
function hash(files: Files): string {
  return createHash('sha256').update(JSON.stringify(Object.entries(files).sort(([a],[b]) => a < b ? -1 : a > b ? 1 : 0))).digest('hex')
}
function bundle(root: string, digest: string): string {
  if (!/^[a-f0-9]{64}$/.test(digest)) throw new Error('Invalid bundle identifier')
  return join(root, 'bundle-' + digest)
}
function quote(path: string, shell: ShellKind): string {
  if (/[\r\n\0]/.test(path)) throw new Error('Unsupported profile or bundle path')
  return "'" + (shell === 'zsh' ? path.replace(/'/g, "'\\''") : path.replace(/'/g, "''")) + "'"
}
function block(target: ShellTarget, root: string, digest: string, eol = '\n'): string {
  const script = join(bundle(root, digest), target.shell === 'zsh' ? 'shell-compass.zsh' : 'shell-compass.ps1')
  const literal = quote(script, target.shell)
  const loader = target.shell === 'zsh'
    ? 'if [[ -f ' + literal + ' ]]; then source ' + literal + '; fi'
    : 'if (Test-Path -LiteralPath ' + literal + ' -PathType Leaf) { . ' + literal + ' }'
  return [BEGIN, '# bundle: ' + digest, loader, END].join(eol)
}
function readProfile(target: ShellTarget, root: string) {
  const bytes = file(target.profile)
  const bom = bytes?.subarray(0, 3).equals(Buffer.from([0xef,0xbb,0xbf])) ?? false
  const text = bytes ? new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bom ? bytes.subarray(3) : bytes) : ''
  if (text.includes('\0')) throw new Error('Unsupported profile encoding; use UTF-8')
  const eol = text.includes('\r\n') ? '\r\n' : '\n'
  const start = text.indexOf(BEGIN)
  if (start < 0 && !text.includes(END)) return { bytes, bom, text, eol, digest: '', from: text.length, to: text.length }
  const end = text.indexOf(END, start + BEGIN.length)
  if (start < 0 || end < 0 || text.indexOf(BEGIN, start + BEGIN.length) >= 0 || text.indexOf(END, end + END.length) >= 0)
    throw new Error('Multiple or incomplete managed markers; inspect the profile manually')
  const finish = end + END.length
  const actual = text.slice(start, finish)
  const digest = actual.match(/# bundle: ([a-f0-9]{64})\r?\n/)?.[1] ?? ''
  if (!digest || actual !== block(target, root, digest, eol) ||
      (start > 0 && text[start - 1] !== '\n') || (finish < text.length && !text.slice(finish).startsWith(eol)))
    throw new Error('Managed block was edited; inspect the profile manually')
  const from = start >= eol.length && text.slice(start - eol.length, start) === eol ? start - eol.length : start
  const to = text.slice(finish).startsWith(eol) ? finish + eol.length : finish
  return { bytes, bom, text, eol, digest, from, to }
}
function saveProfile(target: ShellTarget, before: ReturnType<typeof readProfile>, text: string) {
  mkdirSync(dirname(target.profile), { recursive: true })
  const temp = join(dirname(target.profile), '.shell-compass-' + randomUUID() + '.tmp')
  const mode = before.bytes ? lstatSync(target.profile).mode & 0o777 : 0o600
  const data = Buffer.concat([before.bom ? Buffer.from([0xef,0xbb,0xbf]) : Buffer.alloc(0), Buffer.from(text)])
  try {
    writeFileSync(temp, data, { flag: 'wx', mode })
    const current = file(target.profile)
    if (before.bytes ? !current?.equals(before.bytes) : current !== null) throw new Error('Profile changed during setup; retry')
    renameSync(temp, target.profile)
  } finally {
    try { unlinkSync(temp) } catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error }
  }
}
function verified(root: string, digest: string, names: string[]): boolean {
  if (!directory(root) || !directory(bundle(root, digest))) return false
  const folder = bundle(root, digest)
  if (readdirSync(folder).sort().join('\0') !== [...names].sort().join('\0')) return false
  const found: Files = {}
  for (const name of names) {
    const bytes = file(join(folder, name))
    if (!bytes) return false
    found[name] = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes)
  }
  return hash(found) === digest
}
function stage(root: string, digest: string, files: Files) {
  directory(root, true)
  const folder = bundle(root, digest)
  if (directory(folder)) {
    if (!verified(root, digest, Object.keys(files))) throw new Error('Managed bundle has unexpected contents; inspect it manually')
    return
  }
  const temp = join(root, '.stage-' + randomUUID())
  mkdirSync(temp, { mode: 0o700 })
  try {
    for (const [name, data] of Object.entries(files)) writeFileSync(join(temp, name), data, { flag: 'wx', mode: 0o600 })
    renameSync(temp, folder)
  } finally {
    if (existsSync(temp)) {
      for (const name of Object.keys(files)) if (existsSync(join(temp, name))) unlinkSync(join(temp, name))
      rmdirSync(temp)
    }
  }
}
function clean(root: string, digest: string, names: string[]) {
  if (!verified(root, digest, names)) return false
  const folder = bundle(root, digest)
  for (const name of names) unlinkSync(join(folder, name))
  rmdirSync(folder)
  return true
}
export function manageShell(target: ShellTarget, action: Action, root = rootPath(), files: Files = target.shell === 'zsh' ? assets.zsh : assets.powershell): ShellStatus {
  try {
    directory(root)
    root = join(root, target.shell)
    const before = readProfile(target, root)
    const desired = hash(files)
    const names = Object.keys(files)
    if (action === 'disable') {
      if (!before.digest) return { ...target, state: 'off', message: 'Not enabled' }
      saveProfile(target, before, before.text.slice(0, before.from) + before.text.slice(before.to))
      let removed = false
      try {
        removed = clean(root, before.digest, names)
        if (directory(root)) for (const item of readdirSync(root)) {
          const old = item.match(/^bundle-([a-f0-9]{64})$/)?.[1]
          if (old && !clean(root, old, names)) removed = false
        }
      } catch { removed = false }
      return { ...target, state: 'off', message: removed ? 'Removed; open a new terminal' : 'Profile entry removed; bundle files were retained for manual inspection' }
    }
    if (!before.digest && /(?:shell-compass\.zsh|shell-compass\.ps1)/i.test(before.text))
      return { ...target, state: 'conflict', message: 'Possible manual integration already in this profile; remove its source line before enabling managed setup' }
    if (!before.digest && action === 'status') return { ...target, state: 'off', message: 'Not enabled' }
    if (before.digest && !verified(root, before.digest, names))
      return { ...target, state: 'conflict', message: 'Managed files missing or modified; remove the integration before enabling again' }
    if (before.digest === desired) return { ...target, state: 'on', message: 'Enabled' }
    stage(root, desired, files)
    const entry = before.eol + block(target, root, desired, before.eol) + before.eol
    saveProfile(target, before, before.text.slice(0, before.from) + entry + before.text.slice(before.to))
    // Retain previous bundles until explicit removal; existing shells may still need them.
    return { ...target, state: 'on', message: 'Enabled / updated; open a new terminal' }
  } catch (error) {
    return { ...target, state: 'conflict', message: (error as Error).message }
  }
}

export function detectShells(): ShellTarget[] {
  if (process.platform === 'darwin') {
    const zdot = process.env.ZDOTDIR
    const base = zdot && isAbsolute(zdot) ? zdot : homedir()
    return [{ shell: 'zsh', label: 'zsh', profile: join(base, '.zshrc') }]
  }
  if (process.platform !== 'win32') return []
  const candidates: [ShellKind, string, string][] = [
    ['pwsh', 'PowerShell 7', join(process.env.ProgramFiles ?? 'C:\\Program Files', 'PowerShell', '7', 'pwsh.exe')],
    ['windows-powershell', 'Windows PowerShell 5.1 (Tab completion only)', join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')]
  ]
  const targets: ShellTarget[] = []
  for (const [shell, label, executable] of candidates) {
    if (!existsSync(executable)) continue
    try {
      const profile = execFileSync(executable, ['-NoLogo','-NoProfile','-NonInteractive','-Command','[Console]::OutputEncoding = [System.Text.Encoding]::UTF8; $PROFILE.CurrentUserAllHosts'], { encoding: 'utf8', windowsHide: true, timeout: 5000 }).trim()
      if (isAbsolute(profile) && !/[\r\n\0]/.test(profile)) targets.push({ shell, label, profile })
    } catch { /* do not guess the profile */ }
  }
  return targets
}
