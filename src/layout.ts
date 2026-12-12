// Asks Orca's own CLI which terminals are in front. The plugin API has no call for this.
import { runOrca } from './cli'

type Pane = { type: 'terminal'; handle: string; active?: boolean } | { type: 'pane-split'; first: Pane; second: Pane }
type Group = { type: 'group'; activeTabId: string | null; tabs: { tabId: string; panes: Pane }[] }
export type Layout = Group | { type: 'split'; first: Layout; second: Layout }
export type VisualLayout = { worktreeId: string; root: Layout }

/** A terminal in front of its tab group. `first`: it is in the group's first terminal tab, which
 *  Orca also reports when the tab in front is an editor or browser. */
export type Front = { id: string; first: boolean }

function activePane(pane: Pane): string | undefined {
  if (pane.type === 'terminal') return pane.active ? pane.handle : undefined
  return activePane(pane.first) ?? activePane(pane.second)
}

/** The terminal in front of each tab group, left to right. */
export function frontTerminals(root: Layout): Front[] {
  if (root.type === 'split') return [...frontTerminals(root.first), ...frontTerminals(root.second)]
  const at = root.tabs.findIndex((t) => t.tabId === root.activeTabId)
  const id = at < 0 ? undefined : activePane(root.tabs[at].panes)
  return id ? [{ id, first: at === 0 }] : []
}

export async function readLayouts(): Promise<VisualLayout[]> {
  return (await runOrca<{ visualLayouts?: VisualLayout[] }>('terminal', 'list', '--include-visual-layouts')).visualLayouts ?? []
}
