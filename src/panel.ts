// The sidebar panel: an address line, a filter and the tree. Orca's own Tree cannot colour single rows.
import './protocol'
import type { Mark } from './protocol'
import type { ShellStatus } from './shell-setup'
import { branchHint, branchLabel, createTree, type Ask, type Row, type Saved } from './tree'

const LOOK_AGAIN = 4000

const MARKS: Record<Mark, [letter: string, meaning: string]> = {
  modified: ['M', 'changed'],
  added: ['A', 'added'],
  renamed: ['R', 'renamed'],
  untracked: ['U', 'new'],
  deleted: ['D', 'deleted'],
  conflict: ['!', 'conflict']
}

const STYLE = `
:root { color-scheme: light; --modified: #895503; --new: #007100; --deleted: #ad0707; }
:root.dark { color-scheme: dark; --modified: #e2c08d; --new: #73c991; --deleted: #f07178; }
/* Not --orca-muted-foreground: in some themes that is nearly as bright as the text. */
:root { --quiet: color-mix(in srgb, var(--orca-foreground) 55%, var(--orca-background)); }
* { box-sizing: border-box; }
html, body { height: 100%; margin: 0; }
body { display: flex; flex-direction: column; gap: 6px; padding: 8px; overflow: hidden; font: 13px var(--orca-font-sans, system-ui, sans-serif); color: var(--orca-foreground); background: var(--orca-background); }
.bar { display: flex; align-items: center; gap: 2px; min-height: 24px; }
.bar button { flex: none; display: grid; place-items: center; width: 24px; height: 24px; padding: 0; border: 0; border-radius: 4px; color: var(--quiet); background: none; }
.bar button:hover:enabled, .bar button[aria-pressed=true] { color: var(--orca-foreground); background: var(--orca-accent); }
.bar button:disabled { opacity: .4; }
.bar span { min-width: 0; margin-left: 6px; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
#name { font-weight: 500; }
#shell-setup { flex: none; max-height: 36%; overflow: auto; border: 1px solid var(--orca-border); border-radius: 6px; padding: 5px 8px; }
#shell-setup summary { cursor: pointer; }
#shell-setup p { margin: 4px 0; overflow-wrap: anywhere; font-size: 11px; }
#shell-setup button { margin: 3px 4px 4px 0; font: inherit; color: inherit; background: var(--orca-muted); border: 1px solid var(--orca-border); border-radius: 4px; padding: 3px 6px; cursor: pointer; }
#where { font-size: 11px; color: var(--quiet); }
input { flex: none; width: 100%; height: 28px; padding: 0 8px; border: 1px solid var(--orca-input); border-radius: 6px; font: inherit; color: inherit; background: none; }
input::placeholder { color: var(--quiet); }
:focus-visible { outline: 1px solid var(--orca-ring); outline-offset: -1px; }
#tree[aria-busy=true] { opacity: .5; }
#problem { white-space: pre-line; max-height: 30%; overflow: auto; flex: none; padding: 6px 8px; border: 1px solid var(--orca-border); border-left: 3px solid var(--modified); border-radius: 4px; overflow-wrap: anywhere; }
#problem:empty { display: none; }
#tree { scrollbar-width: thin; flex: 1; min-height: 0; overflow: auto; outline-offset: 0; user-select: none; }
.row { display: flex; align-items: center; gap: 5px; height: 22px; padding-right: 8px; border-radius: 4px; cursor: default; }
.row:hover { background: var(--orca-muted); }
.row[aria-selected=true] { background: var(--orca-accent); }
.row svg { flex: none; color: var(--quiet); }
.row .turn { transition: transform .1s; }
.row[aria-expanded=true] .turn { transform: rotate(90deg); }
.row.file .turn { visibility: hidden; }
.row .label { flex: 1; min-width: 0; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.row .label { flex: 1 1 auto; }
.branch { flex: 0 1 auto; max-width: 45%; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; font-size: 11px; color: var(--quiet); }
.branch:empty { display: none; }
.row .sign { flex: none; width: 1em; text-align: center; font-size: 11px; font-weight: 600; }
.quiet { color: var(--quiet); }
.modified { color: var(--modified); }
.added, .renamed, .untracked { color: var(--new); }
.deleted, .conflict { color: var(--deleted); }
@media (prefers-reduced-motion: reduce) { .row .turn { transition: none; } }
`

const SHAPES = {
  up: 'M12 19V5M5 12l7-7 7 7',
  again: 'M20 11a8 8 0 1 0-2 6M20 5v6h-6',
  close: 'M7 20l5-5 5 5M7 4l5 5 5-5',
  dots: 'M5 12h.01M12 12h.01M19 12h.01',
  copy: 'M9 9h11v11H9zM5 15H4V4h11v1',
  show: 'M14 4h6v6M20 4l-9 9M18 14v6H4V6h6',
  turn: 'M9 6l6 6-6 6',
  folder: 'M3 6h6l2 2h10v11H3z',
  file: 'M6 3h8l4 4v14H6zM14 3v4h4',
  branch: 'M7 8v8M7 8a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM7 20a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM17 8a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM17 8c0 5-10 3-10 8'
}

function shape(name: keyof typeof SHAPES, size = 14, className = ''): SVGElement {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  const given = { viewBox: '0 0 24 24', width: size, height: size, fill: 'none', stroke: 'currentColor', 'stroke-width': name === 'dots' ? 4 : 2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true', class: className }
  for (const [k, v] of Object.entries(given)) svg.setAttribute(k, String(v))
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path')
  path.setAttribute('d', SHAPES[name])
  svg.append(path)
  return svg
}

function make<K extends keyof HTMLElementTagNameMap>(tag: K, given: Partial<HTMLElementTagNameMap[K]> = {}, ...inner: (Node | string)[]): HTMLElementTagNameMap[K] {
  const node = Object.assign(document.createElement(tag), given)
  node.append(...inner)
  return node
}

function button(icon: keyof typeof SHAPES, press: () => unknown): HTMLButtonElement {
  return make('button', { type: 'button', onclick: () => void press() }, shape(icon))
}

function say(node: HTMLElement, text: string): void {
  node.title = text
  node.setAttribute('aria-label', text)
}

async function open(): Promise<void> {
  const ask = ((name: string, input?: never) => orca.plugin.request(name, input, name === 'switch' ? { timeoutMs: 120_000 } : {})) as unknown as Ask
  const workspace = await orca.host.call('workspace.readContext').catch(() => null)
  const place = `view:${workspace?.workspaceId ?? ''}`
  const tree = createTree(ask, draw, (view) => void orca.storage.set(place, view).catch(() => {}))
  const { state } = tree

  const up = button('up', () => state.listings[state.root]?.above && tree.moveTo(state.listings[state.root].above!))
  const again = button('again', () => tree.reload())
  const closeAll = button('close', tree.closeAll)
  const dots = button('dots', () => {
    void orca.storage.set('dotfiles', !state.dotfiles).catch(() => {})
    return tree.showDotfiles(!state.dotfiles)
  })
  const copy = button('copy', () => ask('copy', { text: tree.current() }))
  const show = button('show', () => ask('show', { path: tree.current() }))
  say(up, 'Folder above')
  say(again, 'Read again')
  say(closeAll, 'Close all folders')
  say(copy, 'Copy path')
  const name = make('span', { id: 'name' })
  const branch = make('span', { className: 'branch' })
  const where = make('span', { id: 'where' })
  const problem = make('div', { id: 'problem' })
  problem.setAttribute('role', 'status')
  const address = make('input', { spellcheck: false, placeholder: 'Path, then Enter', onkeydown: (e) => void (e.key === 'Enter' && !e.isComposing && tree.moveTo(address.value)) })
  const filter = make('input', { type: 'search', spellcheck: false, placeholder: 'Filter by name', oninput: () => tree.setFilter(filter.value) })
  address.setAttribute('aria-label', 'Address')
  filter.setAttribute('aria-label', 'Filter')
  const list = make('div', { id: 'tree', tabIndex: 0 })
  list.setAttribute('role', 'tree')

  const setupSummary = make('summary', {}, 'Shell suggestions — loading…')
  const setupRows = make('div')
  const setup = make('details', { id: 'shell-setup' }, setupSummary,
    make('p', {}, 'Optional: install cd suggestions into your user shell profile. Applies to new terminals, including outside Orca. Approved plugin updates refresh managed files when this panel opens. Remove here before uninstalling Orca’s plugin.'),
    setupRows)
  let shells: ShellStatus[] = []
  let setupBusy = false
  function renderSetup(): void {
    setupSummary.textContent = 'Shell suggestions — ' + (shells.length ? shells.map(s => s.label + ': ' + s.state).join(', ') : 'not available')
    setupRows.replaceChildren()
    for (const s of shells) {
      const install = make('button', { type: 'button', textContent: 'Enable in profile', disabled: setupBusy || s.state !== 'off' })
      const remove = make('button', { type: 'button', textContent: 'Remove from profile', disabled: setupBusy || s.state === 'off' })
      const change = async (enabled: boolean) => {
        setupBusy = true
        renderSetup()
        try {
          const next = await ask('shellConfigure', { shell: s.shell, profile: s.profile, enabled })
          shells = shells.map(item => item.shell === s.shell ? next : item)
        } catch (error) {
          shells = shells.map(item => item.shell === s.shell ? { ...item, message: String(error) } : item)
        } finally { setupBusy = false; renderSetup() }
      }
      install.onclick = () => void change(true)
      remove.onclick = () => void change(false)
      setupRows.append(make('p', {}, s.label + ' — ' + s.profile), make('p', {}, s.message), install, remove)
    }
  }
  void ask('shellStatus').then(result => { shells = result.shells; setup.open = shells.some(s => s.state !== 'on'); renderSetup() }, error => {
    setupSummary.textContent = 'Shell suggestions — setup unavailable'
    setupRows.textContent = String(error)
  })

  const lines = new Map<string, HTMLElement>()
  let shownRoot = ''
  let shownPick = ''

  /** The key of the highlighted row. */
  function chosen(): string {
    const list = state.branches
    return list && list.at >= 0 ? `branch ${list.names[list.at]} of ${list.of}` : state.picked
  }

  function line(row: Row): HTMLElement {
    let node = lines.get(row.path)
    if (!node) {
      node = make('div', {}, shape('turn', 12, 'turn'), shape(row.choice ? 'branch' : row.folder ? 'folder' : 'file'), make('span', { className: 'label' }), make('span', { className: 'branch' }), make('span', { className: 'sign' }))
      node.dataset.path = row.path
      node.setAttribute('role', 'treeitem')
      lines.set(row.path, node)
    }
    const [letter, meaning] = row.mark ? MARKS[row.mark] : ['', '']
    const look = row.mark ?? (row.quiet ? 'quiet' : '')
    const [label, branch, sign] = Array.from(node.children).slice(2) as HTMLElement[]
    node.className = `row ${row.folder ? 'folder' : 'file'}`
    node.style.paddingLeft = `${4 + row.depth * 12}px`
    const shown = row.branch ? branchLabel(row.branch, row.tracking) : ''
    if (branch.textContent !== shown) branch.textContent = shown
    node.title = row.note ? '' : row.choice ? `Enter or double click: switch to ${row.choice}` : row.branch ? `${row.path}\n${branchHint(row.branch, row.tracking)}\nPress b for other branches` : row.mark ? `${row.path}\n${row.folder ? `contains: ${meaning}` : meaning}` : row.path
    node.setAttribute('aria-level', String(row.depth + 1))
    node.setAttribute('aria-selected', String(row.path === chosen()))
    if (row.folder) node.setAttribute('aria-expanded', String(row.open))
    if (label.textContent !== row.name) label.textContent = row.name
    label.className = `label ${look}`
    sign.className = `sign ${look}`
    const text = row.folder && letter ? '•' : letter
    if (sign.textContent !== text) sign.textContent = text
    return node
  }

  function draw(): void {
    const here = state.listings[state.root]
    name.textContent = here?.name ?? ''
    const tracking = state.tracking[state.root]
    branch.textContent = here?.branch ? branchLabel(here.branch, tracking) : ''
    branch.title = here?.branch ? branchHint(here.branch, tracking) : ''
    list.setAttribute('aria-busy', String(state.busy))
    where.textContent = where.title = tree.current()
    problem.textContent = state.problem
    if (state.root !== shownRoot) {
      address.value = state.root
      filter.value = state.filter
      lines.clear()
    }
    up.disabled = !here?.above
    closeAll.disabled = !state.open.length
    copy.disabled = show.disabled = !tree.current()
    dots.setAttribute('aria-pressed', String(state.dotfiles))
    say(dots, state.dotfiles ? 'Hide names that start with a dot' : 'Show names that start with a dot')
    say(show, `Show in ${state.fileManager}`)
    list.setAttribute('aria-label', `Contents of ${here?.name ?? 'the folder'}`)

    const rows = tree.rows()
    const nodes = rows.map(line)
    // Rows that stay keep their element, so a redraw never swallows a click.
    nodes.forEach((node, i) => list.children[i] !== node && list.insertBefore(node, list.children[i] ?? null))
    while (list.children.length > nodes.length) list.lastChild!.remove()
    if (lines.size > rows.length * 2 + 500) {
      const used = new Set(rows.map((r) => r.path))
      for (const path of lines.keys()) if (!used.has(path)) lines.delete(path)
    }
    const picked = lines.get(chosen())
    nodes.forEach((node, i) => (node.id = `row${i}`))
    if (picked?.isConnected) list.setAttribute('aria-activedescendant', picked.id)
    else list.removeAttribute('aria-activedescendant')
    if (state.root !== shownRoot) list.scrollTop = 0
    if (chosen() !== shownPick && picked?.isConnected) picked.scrollIntoView({ block: 'nearest' })
    shownRoot = state.root
    shownPick = chosen()
  }

  list.onclick = (e) => {
    const row = (e.target as Element).closest<HTMLElement>('.row')
    const path = row?.dataset.path
    const item = tree.rows().find((r) => r.path === path)
    if (!path || !item || item.note) return
    if (item.choice) {
      tree.chooseBranch(state.branches!.names.indexOf(item.choice))
      if (e.detail === 2) void tree.switchBranch()
      return
    }
    // The second click of a double click arrives on its own after the first.
    if (e.detail === 2) void tree.enter(path)
    else if (e.detail < 2) void tree.pick(path)
  }
  list.onkeydown = (e) => {
    if (!e.ctrlKey && !e.metaKey && !e.altKey && tree.key(e.key)) e.preventDefault()
  }

  document.head.append(make('style', { textContent: STYLE }))
  document.body.replaceChildren(make('div', { className: 'bar' }, up, again, closeAll, dots, name, branch), address, filter, setup, problem, list, make('div', { className: 'bar' }, copy, show, where))

  const [saved, dotfiles] = await Promise.all([orca.storage.get(place), orca.storage.get('dotfiles')]).catch(() => [null, null])
  orca.plugin.on('moved', (p) => void tree.follow(p))
  await tree.start(saved as Saved | null, dotfiles !== false)

  // Orca closes the page while the panel is hidden, so this runs only while it can be seen.
  for (;;) {
    const before = Date.now()
    await tree.askWhere()
    await tree.reload(true)
    // A very large repository is looked at less often.
    const took = Date.now() - before
    await new Promise((next) => setTimeout(next, Math.max(LOOK_AGAIN, took * 5)))
  }
}

void open()
