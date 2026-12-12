// What the panel may ask its worker, and what the worker tells the panel.
// The panel never takes a path apart: the worker knows the system's rules and sends what it needs.

/** A row of a folder. `path` is absolute and serves as its key. */
export type Item = { path: string; name: string; folder: boolean }

export type Listing = {
  path: string
  name: string
  /** The folder above, or null at the top of a drive or share. */
  above: string | null
  items: Item[]
  /** How many further items were left out. */
  omitted: number
}

/** A terminal and the folder it is in. */
export type Place = { id: string; folder: string }

declare module 'orca' {
  interface PluginRequests {
    /** Lists a folder. Given a file, lists the folder around it and names the file in `target`. */
    browse: { input: { path: string; dotfiles: boolean }; output: { listing: Listing; target: string | null } }
    /** The terminal to follow. Asking also keeps the worker watching for a few seconds more. */
    where: { output: { place: Place | null; fileManager: string } }
    /** Opens a file in an Orca editor tab, or shows it in the file manager outside all workspaces. */
    open: { input: { path: string }; output: { failed: string | null } }
    show: { input: { path: string }; output: { done: boolean } }
    copy: { input: { text: string }; output: { done: boolean } }
  }
  interface PluginPanelEvents {
    moved: Place
  }
}
