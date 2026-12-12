import { assert, mockHost, mountWorker, test } from 'orca/testing'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { claudeFolder, newestFolder } from './claude'
import { createPromptFolders, existing, lastPrompt, readPrompt } from './folders'
import { choose, createFollower, holdFront } from './follow'
import { frontTerminals, type Layout, type VisualLayout } from './layout'

const promptFolder = (line: string) => readPrompt([line])?.folders[0] ?? null

test('reads the folder from PowerShell and cmd prompts', () => {
  assert.equal(promptFolder('PS C:\\Program Files>'), 'C:\\Program Files')
  assert.equal(promptFolder('PS C:\\Über uns> cd "C:\\x"'), 'C:\\Über uns')
  assert.equal(promptFolder('(venv) PS D:\\a> '), 'D:\\a')
  assert.equal(promptFolder('[DBG]: PS C:\\a>>'), 'C:\\a')
  assert.equal(promptFolder('C:\\dev>dir'), 'C:\\dev')
})

test('ignores prompts that name no local folder', () => {
  for (const line of ['PS \\\\evil\\share>', 'PS Microsoft.PowerShell.Core\\FileSystem::\\\\evil\\share>', '[server]: PS C:\\a>', 'PS HKLM:\\SOFTWARE>', 'see PS C:\\a>', 'C:\\a|b>'])
    assert.equal(promptFolder(line), null)
})

test('the newest prompt wins, and is waiting only as the last line', () => {
  assert.deepEqual(lastPrompt(['PS C:\\a> cd b', 'PS C:\\a\\b>', '']), { folders: ['C:\\a\\b'], waiting: true })
  assert.deepEqual(lastPrompt(['PS C:\\a> npm run dev', 'ready']), { folders: ['C:\\a'], waiting: false })
  assert.deepEqual(lastPrompt([]), { folders: [], waiting: false })
})

test('joins a prompt that a narrow pane broke', async () => {
  const broken = lastPrompt(['PS C:\\a> cd x', 'PS C:\\Program', 'Files\\x>', ''])
  assert.deepEqual(broken, { folders: ['C:\\ProgramFiles\\x', 'C:\\Program Files\\x'], waiting: true })
  assert.deepEqual(lastPrompt(['C:\\long\\na', 'me>dir', 'out']), { folders: ['C:\\long\\name', 'C:\\long\\na me'], waiting: false })
  assert.equal(readPrompt(['C:\\a file.txt: error', 'b>']), null)
  const dir = mkdtempSync(join(tmpdir(), 'ft-'))
  mkdirSync(join(dir, 'a b'))
  assert.equal(await existing([join(dir, 'ab'), join(dir, 'a b')]), join(dir, 'a b'))
})

test('a Claude session is where the newest line of its log says', async () => {
  assert.equal(newestFolder('{"cwd":"C:\\\\one"}\n{"cwd":"C:\\\\two"}\n{"text":"no folder"}\n{"cwd":"C:\\\\thr'), 'C:\\two')
  // A folder that is only quoted in the conversation does not count.
  assert.equal(newestFolder('{"cwd":"C:\\\\one"}\n{"text":{"cwd":"C:\\\\quoted"}}'), 'C:\\one')
  const home = mkdtempSync(join(tmpdir(), 'ft-'))
  mkdirSync(join(home, 'projects', 'p'), { recursive: true })
  writeFileSync(join(home, 'projects', 'p', 'long.jsonl'), `{"cwd":"C:\\\\two"}\n{"text":"${'x'.repeat(300_000)}"}\n`)
  assert.equal(await claudeFolder('long', home), 'C:\\two')
  assert.equal(await claudeFolder('..\\long', home), null)
})

const tab = (id: string) => ({ tabId: `tab-${id}`, panes: { type: 'terminal' as const, handle: id, active: true } })
const group = (active: string, ...ids: string[]): Layout => ({ type: 'group', activeTabId: `tab-${active}`, tabs: ids.map(tab) })

test('finds the pane in front of each tab group', () => {
  assert.deepEqual(frontTerminals(group('b', 'a', 'b')), [{ id: 'b', first: false }])
  assert.deepEqual(frontTerminals({ type: 'split', first: group('a', 'a'), second: group('c', 'b', 'c') }).map((f) => f.id), ['a', 'c'])
  const panes = { type: 'pane-split' as const, first: { type: 'terminal' as const, handle: 'x' }, second: { type: 'terminal' as const, handle: 'y', active: true } }
  assert.equal(frontTerminals({ type: 'group', activeTabId: 't', tabs: [{ tabId: 't', panes }] })[0].id, 'y')
})

test('side by side, the panel follows the terminal that moved', () => {
  const a = { id: 'a', folder: 'C:\\a' }
  const b = { id: 'b', folder: 'C:\\b' }
  assert.equal(choose(new Map(), [a, b], null), a)
  assert.equal(choose(new Map([['a', 'C:\\a'], ['b', 'C:\\old']]), [a, b], a), b)
  assert.equal(choose(new Map([['a', 'C:\\a'], ['b', 'C:\\b']]), [a, b], b), b)
  assert.equal(holdFront([{ id: 'b', first: false }], [{ id: 'a', first: true }]), true)
  assert.equal(holdFront([{ id: 'b', first: false }], [{ id: 'c', first: false }]), false)
})

/** A follower over two terminals, `a` (first tab) and `b`; each `go` is one poll with a fresh layout. */
async function desk(agents: unknown[] = []) {
  const top = mkdtempSync(join(tmpdir(), 'ft-'))
  const [a, b, sub] = [join(top, 'a'), join(top, 'b'), join(top, 'a', 'sub')]
  for (const d of [a, b, sub]) mkdirSync(d)
  const lines: Record<string, string[]> = { a: [`PS ${a}>`], b: [`PS ${b}>`] }
  const host = mockHost({})
  host.respond('workspace.readContext', { workspaceId: 'w', branch: '', displayName: 'w', terminals: [{ id: 'a' }, { id: 'b' }] })
  host.respond('agents.list', { agents })
  let front = 'b'
  let follower!: ReturnType<typeof createFollower>
  let clock = 1e12
  const real = Date.now
  Date.now = () => clock
  const worker = await mountWorker(
    {
      default: (orca) => {
        const call = orca.host.call.bind(orca.host) as (m: string, p?: unknown) => Promise<unknown>
        const read = (m: string, p?: { terminalId: string }) =>
          m === 'terminal.read' ? Promise.resolve({ lines: lines[p!.terminalId], truncated: false }) : call(m, p)
        const layouts = async () => [{ worktreeId: 'w', root: group(front, 'a', 'b') }] as VisualLayout[]
        const api = { ...orca, host: { ...orca.host, call: read } } as unknown as typeof orca
        // Folders of the test computer, so the prompt is read here as `PS <folder>>` on any system.
        const folders = process.platform === 'win32' ? createPromptFolders(api) : async (id: string) => (id === 'b' && agents.length ? null : /^PS (.*)>$/.exec(lines[id].at(-1)!)?.[1] ?? null)
        follower = createFollower(api, () => {}, layouts, folders)
      }
    },
    { host }
  )
  return {
    a, b, sub,
    lines,
    hold: () => follower.holdTab(),
    async go(next = front) {
      front = next
      // The layout refreshes beside a poll, so the poll after it is the one that shows it.
      clock += 2000
      await follower.current()
      await new Promise((r) => setTimeout(r, 5))
      return (await follower.current())?.folder
    },
    async end() {
      follower.stop()
      Date.now = real
      await worker.deactivate()
    }
  }
}

test('follows tab switches and cd', async () => {
  const d = await desk()
  try {
    assert.equal(await d.go('b'), d.b)
    assert.equal(await d.go('a'), d.a)
    d.lines.a.push(`PS ${d.sub}>`)
    assert.equal(await d.go(), d.sub)
    d.lines.a = ['output without a prompt']
    assert.equal(await d.go(), d.sub)
  } finally {
    await d.end()
  }
})

test('opening a file does not move the panel to the first terminal', async () => {
  const d = await desk()
  try {
    assert.equal(await d.go('b'), d.b)
    d.hold()
    assert.equal(await d.go('a'), d.b)
    assert.equal(await d.go('a'), d.b)
    // Back to the terminal from before, then a real switch to the first one.
    assert.equal(await d.go('b'), d.b)
    assert.equal(await d.go('a'), d.a)
    // Held again, but a cd in the first terminal shows that it is in front.
    await d.go('b')
    d.hold()
    assert.equal(await d.go('a'), d.b)
    d.lines.a.push(`PS ${d.sub}>`)
    assert.equal(await d.go('a'), d.sub)
  } finally {
    await d.end()
  }
})

test("never reads a folder from an agent's screen", async () => {
  const d = await desk([{ terminalId: 'b', title: null, agent: 'codex', state: 'working', stateStartedAt: 0 }])
  try {
    d.lines.b = [`PS ${d.a}>`, '> type here']
    assert.equal(await d.go('b'), undefined)
  } finally {
    await d.end()
  }
})
