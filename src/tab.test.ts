import { assert, test } from 'orca/testing'
import { goTo, openTab } from './tab'

test('a folder name stays text in the new terminal', () => {
  assert.equal(goTo("C:\\it's $(x) [id]", true), "cd -LiteralPath 'C:\\it''s $(x) [id]'")
  assert.equal(goTo('C:\\a’; calc; ‘b', true), "cd -LiteralPath 'C:\\a’’; calc; ‘‘b'")
  assert.equal(goTo("/tmp/it's $(x)", false), "cd '/tmp/it'\\''s $(x)'")
  for (const windows of [true, false]) assert.throws(() => goTo('/a\ncalc', windows), /control characters/)
})

test('opens the tab in the workspace on screen and shows it', async () => {
  const calls: string[][] = []
  const run = async (...args: string[]) => void calls.push(args)
  await openTab('/a b', 'w1', run, false)
  assert.deepEqual(calls, [['terminal', 'create', '--worktree', 'id:w1', '--command', "cd '/a b'", '--focus']])
  await openTab('C:\\a', 'w1', run, true)
  assert.match(calls[1].join(' '), /--shell (pwsh|powershell)\.exe --command cd -LiteralPath 'C:\\a' --focus$/)
})
