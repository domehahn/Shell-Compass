// What the panel may ask its worker, and what the worker tells the panel.
// The panel never takes a path apart: the worker knows the system's rules and sends what it needs.

/** A row of a folder. `path` is absolute and serves as its key. */
export type Item = {
  path: string
  name: string
  folder: boolean
  /** Only for a folder that is a Git repository: its branch, or the start of the commit it is on. */
  branch?: string
}

export type Listing = {
  path: string
  name: string
  /** The folder above, or null at the top of a drive or share. */
  above: string | null
  /** As in `Item`. */
  branch?: string
  items: Item[]
  /** How many further items were left out. */
  omitted: number
}

/** A terminal and the folder it is in. */
export type Place = { id: string; folder: string }

/** What Git says about a file, or about what is in a folder. */
export type Mark = 'modified' | 'added' | 'renamed' | 'untracked' | 'deleted' | 'conflict'

/** How a branch stands to the one it was pushed to, as far as the last fetch knows. */
export type Tracking = { upstream: string; ahead: number; behind: number; gone: boolean }

/** `items`: marks by path. `inside`: folders whose whole contents have the same mark. */
export type Marks = { items: Record<string, Mark>; inside: Record<string, Mark> }

import type { ShellKind, ShellStatus } from './shell-setup'

declare module 'orca' {
  interface PluginRequests {
    shellStatus: { output: { shells: ShellStatus[] } }
    shellConfigure: { input: { shell: ShellKind; profile: string; enabled: boolean }; output: ShellStatus }
    /** Lists a folder. Given a file, lists the folder around it and names the file in `target`. */
    browse: { input: { path: string; dotfiles: boolean }; output: { listing: Listing; target: string | null } }
    /** What Git says about the rows of these folders. The first one is the root of the tree. */
    marks: { input: { folders: string[] }; output: Marks }
    /** The branches of a repository one can switch to: all but the current one, the newest first. */
    branches: { input: { path: string }; output: { names: string[]; failed: string | null } }
    /** For repositories by their top folder: how far the current branch is ahead of and behind its upstream. */
    tracking: { input: { paths: string[] }; output: Record<string, Tracking> }
    switch: { input: { path: string; branch: string }; output: { failed: string | null } }
    /** The terminal to follow. Asking also keeps the worker watching for a few seconds more. */
    where: { output: { place: Place | null; fileManager: string } }
    /** Opens a file in an Orca editor tab, or shows it in the file manager outside all workspaces. */
    open: { input: { path: string }; output: { failed: string | null } }
    /** Opens a new terminal tab in a folder. */
    tab: { input: { path: string }; output: { failed: string | null } }
    show: { input: { path: string }; output: { done: boolean } }
    copy: { input: { text: string }; output: { done: boolean } }
  }
  interface PluginPanelEvents {
    moved: Place
  }
}
