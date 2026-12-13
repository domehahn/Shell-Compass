import { assert, test } from 'orca/testing'
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, rename, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { branchOf } from './browse'
import { listBranches, parseStatus, parseTracking, readMarks, readTracking, switchBranch } from './git'

async function withRepository(run: (top: string, git: (...args: string[]) => void) => Promise<void>): Promise<void> {
  const top = await mkdtemp(path.join(os.tmpdir(), 'marks-'))
  const git = (...args: string[]) => void execFileSync('git', ['-C', top, '-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...args], { stdio: 'pipe' })
  try {
    git('init', '-q')
    await run(top, git)
  } finally {
    await rm(top, { recursive: true, force: true, maxRetries: 5 })
  }
}

test('reads what git reports', () => {
  assert.deepEqual(parseStatus(' M a b\0R  new\0old\0?? dir/\0UU both\0A  x\0 D gone\0AD y\0'), [
    ['a b', 'modified'],
    ['new', 'renamed'],
    ['dir/', 'untracked'],
    ['both', 'conflict'],
    ['x', 'added'],
    ['gone', 'deleted'],
    ['y', 'added']
  ])
  assert.deepEqual(parseStatus(''), [])
})

test('marks changed files and the folders around them', () =>
  withRepository(async (top, git) => {
    const at = (...p: string[]) => path.join(top, ...p)
    for (const d of ['src/deep', 'calm', 'lost']) await mkdir(at(d), { recursive: true })
    for (const f of ['src/deep/ü b.ts', 'src/old.ts', 'calm/x', 'lost/x', 'same']) await writeFile(at(f), `first ${f}`)
    git('add', '.')
    git('commit', '-qm', 'one')
    assert.deepEqual(await readMarks([top]), { items: {}, inside: {} })

    await writeFile(at('src/deep/ü b.ts'), 'second version')
    await rename(at('src/old.ts'), at('src/new.ts'))
    git('add', '-A', 'src/old.ts', 'src/new.ts')
    await rm(at('lost/x'))
    await mkdir(at('fresh/sub'), { recursive: true })
    await writeFile(at('fresh/sub/y'), '')
    assert.deepEqual((await readMarks([top])).items, { [at('src')]: 'modified', [at('lost')]: 'deleted', [at('fresh')]: 'untracked' })

    const open = await readMarks([top, at('src'), at('src', 'deep'), at('fresh')])
    assert.equal(open.items[at('src', 'new.ts')], 'renamed')
    assert.equal(open.items[at('src', 'deep')], 'modified')
    assert.equal(open.items[at('src', 'deep', 'ü b.ts')], 'modified')
    assert.deepEqual(open.inside, { [at('fresh')]: 'untracked' })

    // The tree may start below the top of the repository, also in a folder that is new as a whole.
    assert.deepEqual((await readMarks([at('src')])).items, { [at('src', 'deep')]: 'modified', [at('src', 'new.ts')]: 'renamed' })
    assert.deepEqual((await readMarks([at('fresh', 'sub')])).inside, { [at('fresh', 'sub')]: 'untracked' })
  }))

test('knows a repository opened below a plain folder', () =>
  withRepository(async (top) => {
    await writeFile(path.join(top, 'n'), '')
    const above = path.dirname(top)
    assert.deepEqual(await readMarks([above]), { items: {}, inside: {} })
    assert.deepEqual((await readMarks([above, top])).items, { [path.join(top, 'n')]: 'untracked' })
  }))

test('does not start programs that a repository names', () =>
  withRepository(async (top, git) => {
    const sign = path.join(top, 'ran')
    const command = `sh -c 'echo x >> "${sign.replaceAll('\\', '/')}"; cat'`
    await writeFile(path.join(top, '.gitattributes'), '* filter=evil\n')
    await writeFile(path.join(top, 'f'), 'one')
    git('add', '.')
    git('commit', '-qm', 'one')
    git('config', 'filter.evil.clean', command)
    git('config', 'filter.evil.required', 'true')
    git('config', 'core.fsmonitor', command)
    await writeFile(path.join(top, 'f'), 'two')
    assert.equal((await readMarks([top])).items[path.join(top, 'f')], 'modified')
    assert.equal(existsSync(sign), false)
    // The trap works: git on its own does start it.
    git('status')
    assert.equal(existsSync(sign), true)
  }))

test('lists the other branches and switches', () =>
  withRepository(async (top, git) => {
    const file = path.join(top, 'f')
    git('checkout', '-q', '-b', 'main')
    await writeFile(file, 'one')
    git('add', '.')
    git('commit', '-qm', 'one')
    for (const b of ['fix/ä', 'other']) git('branch', b)
    for (const r of ['main', 'far']) git('update-ref', `refs/remotes/origin/${r}`, 'HEAD')
    git('symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/main')
    assert.equal(await branchOf(top), 'main')
    assert.deepEqual((await listBranches(top)).sort(), ['fix/ä', 'origin/far', 'other'])

    await switchBranch(top, 'fix/ä')
    assert.equal(await branchOf(top), 'fix/ä')
    await writeFile(file, 'two')
    git('commit', '-qam', 'two')
    await writeFile(file, 'not saved')
    await assert.rejects(switchBranch(top, 'other'), /f/)
    assert.equal(await branchOf(top), 'fix/ä')
    git('checkout', '-q', 'f')
    for (const bad of ['--detach', 'HEAD', 'nothing']) await assert.rejects(switchBranch(top, bad), /no such branch/)

    // One worktree inside another: its `.git` is a file.
    git('worktree', 'add', '-q', path.join(top, 'wt'), 'other')
    assert.equal(await branchOf(path.join(top, 'wt')), 'other')
    git('checkout', '-q', '--detach')
    assert.match((await branchOf(top))!, /^[0-9a-f]{7}$/)
    assert.equal(await branchOf(path.join(top, 'nothing')), undefined)
  }))

test('reads how a branch stands to its upstream', () => {
  assert.deepEqual(parseTracking('origin/main', 'ahead 2, behind 13'), { upstream: 'origin/main', ahead: 2, behind: 13, gone: false })
  assert.deepEqual(parseTracking('origin/main', 'behind 1'), { upstream: 'origin/main', ahead: 0, behind: 1, gone: false })
  assert.deepEqual(parseTracking('origin/x', 'gone'), { upstream: 'origin/x', ahead: 0, behind: 0, gone: true })
  assert.deepEqual(parseTracking('origin/main', ''), { upstream: 'origin/main', ahead: 0, behind: 0, gone: false })
  assert.equal(parseTracking('', ''), null)
})

test('counts commits ahead of and behind the upstream without fetching', () =>
  withRepository(async (top, git) => {
    const file = path.join(top, 'f')
    git('checkout', '-q', '-b', 'main')
    await writeFile(file, 'one')
    git('add', '.')
    git('commit', '-qm', 'one')
    git('update-ref', 'refs/remotes/origin/main', 'HEAD')
    git('config', 'branch.main.remote', 'origin')
    git('config', 'branch.main.merge', 'refs/heads/main')
    git('config', 'remote.origin.url', path.join(top, 'nowhere'))
    git('config', 'remote.origin.fetch', '+refs/heads/*:refs/remotes/origin/*')
    assert.deepEqual(await readTracking([top]), { [top]: { upstream: 'origin/main', ahead: 0, behind: 0, gone: false } })

    // The server moved on by one commit, and two were made here.
    git('commit', '-q', '--allow-empty', '-m', 'there')
    git('update-ref', 'refs/remotes/origin/main', 'HEAD')
    git('reset', '-q', '--hard', 'HEAD~1')
    for (const m of ['a', 'b']) git('commit', '-q', '--allow-empty', '-m', m)
    assert.deepEqual((await readTracking([top]))[top], { upstream: 'origin/main', ahead: 2, behind: 1, gone: false })

    git('update-ref', '-d', 'refs/remotes/origin/main')
    assert.deepEqual((await readTracking([top]))[top], { upstream: 'origin/main', ahead: 0, behind: 0, gone: true })

    // No upstream, a detached head, and no repository at all give nothing.
    git('checkout', '-q', '-b', 'alone')
    git('checkout', '-q', '--detach')
    const plain = await mkdtemp(path.join(os.tmpdir(), 'plain-'))
    assert.deepEqual(await readTracking([top, plain]), {})
    git('checkout', '-q', 'alone')
    assert.deepEqual(await readTracking([top]), {})
    await rm(plain, { recursive: true })
  }))
