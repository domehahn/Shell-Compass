// Runs Orca's own command line tool and returns its JSON answer.
import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'

/** Where the tool can be, best guess first: beside the Orca that runs this plugin. */
export function cliPaths(platform = process.platform, exec = process.execPath): string[] {
  if (platform === 'darwin') {
    const tool = '/Contents/Resources/bin/orca'
    // Helpers live inside the app: /Applications/Orca.app/Contents/Frameworks/Orca Helper.app/...
    const app = /^.*?\.app(?=\/)/.exec(exec)?.[0]
    return [...(app ? [app + tool] : []), `/Applications/Orca.app${tool}`, `${homedir()}/Applications/Orca.app${tool}`]
  }
  const tool = ['resources', 'bin', 'orca.exe']
  return [join(dirname(exec), ...tool), join(process.env.LOCALAPPDATA ?? '', 'Programs', 'orca', ...tool)]
}

export function runOrca<T>(...args: string[]): Promise<T> {
  const options = cliPaths()
  const cli = options.find((p) => existsSync(p))
  if (!cli) return Promise.reject(new Error(`Orca's command line tool is not in ${options.join(' or ')}`))
  // Always this computer's Orca, even if a paired server is set in the environment.
  const env = { ...process.env }
  delete env.ORCA_ENVIRONMENT
  delete env.ORCA_PAIRING_CODE
  return new Promise((done, fail) =>
    execFile(cli, [...args, '--json'], { env, windowsHide: true, timeout: 10_000, maxBuffer: 16 * 1024 * 1024 }, (err, stdout) => {
      if (err) return fail(err)
      try {
        done(JSON.parse(stdout).result)
      } catch (bad) {
        fail(bad as Error)
      }
    })
  )
}
