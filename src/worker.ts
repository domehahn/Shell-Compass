// The part of the plugin that runs outside the panel, with the rights of the person using Orca.
import type { OrcaWorkerApi } from 'orca/worker'
import './protocol'
import { browse, locate } from './browse'
import { createFollower } from './follow'
import { listBranches, readMarks, readTracking, switchBranch } from './git'
import { copyText, reveal } from './system'
import { openTab } from './tab'
import { detectShells, manageShell } from './shell-setup'

const fileManager = process.platform === 'darwin' ? 'Finder' : 'Explorer'

export default function start(orca: OrcaWorkerApi): void {
  const { panels, host } = orca
  const follower = createFollower(orca, (place) => panels.post('moved', place))

  async function openFile(path: string): Promise<string | null> {
    const [screen, all] = await Promise.all([host.call('workspace.readContext'), host.call('workspace.list')])
    const spot = locate(path, all.workspaces, screen?.workspaceId)
    if (!spot) {
      // Only shown, never started: it may be a program, and Orca may have administrator rights.
      return (await reveal(path)) ? null : `${fileManager} did not start`
    }
    follower.holdTab()
    return host.call('editor.open', spot).then(
      () => null,
      (reason: Error) => reason.message
    )
  }

  // Resolve only host-selected profiles; never accept an arbitrary path from the panel.
  panels.handle('shellStatus', () => ({ shells: detectShells().map(target => manageShell(target, 'status')) }))
  panels.handle('shellConfigure', ({ shell, profile, enabled }) => {
    if (typeof enabled !== 'boolean') throw new Error('Invalid setup action')
    const target = detectShells().find(item => item.shell === shell)
    if (!target || target.profile !== profile) throw new Error('Shell or profile changed; reopen the panel before approving')
    return manageShell(target, enabled ? 'enable' : 'disable')
  })

  panels.handle('browse', ({ path, dotfiles }) => browse(path, dotfiles))
  panels.handle('marks', ({ folders }) => readMarks(folders))
  panels.handle('tracking', ({ paths }) => readTracking(paths))
  panels.handle('branches', ({ path }) =>
    listBranches(path).then(
      (names) => ({ names, failed: null }),
      (reason: Error) => ({ names: [], failed: reason.message })
    )
  )
  panels.handle('switch', ({ path, branch }) =>
    switchBranch(path, branch).then(
      () => ({ failed: null }),
      (reason: Error) => ({ failed: reason.message })
    )
  )
  panels.handle('where', async () => ({ place: await follower.current(), fileManager }))
  panels.handle('open', async ({ path }) => ({ failed: await openFile(path) }))
  panels.handle('tab', async ({ path }) => {
    try {
      const screen = await host.call('workspace.readContext')
      if (!screen?.workspaceId) throw new Error('No workspace is open')
      await openTab(path, screen.workspaceId)
      return { failed: null }
    } catch (reason) {
      return { failed: (reason as Error).message }
    }
  })
  panels.handle('show', async ({ path }) => ({ done: await reveal(path) }))
  panels.handle('copy', async ({ text }) => ({ done: await copyText(text) }))
}
