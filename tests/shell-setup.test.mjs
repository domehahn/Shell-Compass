import assert from 'node:assert/strict'
import { test } from 'node:test'
import { registerHooks } from 'node:module'
import { mkdtempSync, readFileSync, writeFileSync, rmSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
registerHooks({ resolve: (name, context, next) => next(/^\.{1,2}\/[\w/-]+$/.test(name) ? name + '.ts' : name, context) })
const { manageShell } = await import('../src/shell-setup.ts')
for (const shell of ['zsh','pwsh','windows-powershell']) {
  test(shell + ' consent, install, update and removal', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'compass-setup-'))
    try {
      const profile = join(tmp, "user's profile")
      const root = join(tmp, 'bundles')
      const target = { shell, profile, label: shell }
      const original = Buffer.from('\ufeff# user config\r\n# last line without newline')
      writeFileSync(profile, original)
      const name = shell === 'zsh' ? 'shell-compass.zsh' : 'shell-compass.ps1'
      const one = { [name]: '# one\n' }, two = { [name]: '# two\n' }
      assert.equal(manageShell(target, 'status', root, one).state, 'off')
      assert.equal(existsSync(root), false)
      assert.deepEqual(readFileSync(profile), original)
      assert.equal(manageShell(target, 'enable', root, one).state, 'on')
      const first = readFileSync(profile)
      assert.match(first.toString(), /Shell Compass \(Orca managed\)/)
      assert.equal(manageShell(target, 'enable', root, one).state, 'on')
      assert.deepEqual(readFileSync(profile), first)
      assert.equal(manageShell(target, 'status', root, two).state, 'on')
      assert.notDeepEqual(readFileSync(profile), first)
      assert.equal(manageShell(target, 'disable', root, two).state, 'off')
      assert.deepEqual(readFileSync(profile), original)
    } finally { rmSync(tmp, { recursive: true, force: true }) }
  })
}
test('edited profile and legacy encoding are preserved', () => {
  const tmp = mkdtempSync(join(tmpdir(), 'compass-conflict-'))
  try {
    const profile = join(tmp, '.zshrc')
    const root = join(tmp, 'bundles')
    const target = { shell: 'zsh', profile, label: 'zsh' }
    const files = { 'shell-compass.zsh': '# one\n' }
    writeFileSync(profile, '# config\n')
    assert.equal(manageShell(target, 'enable', root, files).state, 'on')
    const edited = readFileSync(profile, 'utf8').replace('then source', 'then echo; source')
    writeFileSync(profile, edited)
    assert.equal(manageShell(target, 'status', root, files).state, 'conflict')
    assert.equal(manageShell(target, 'disable', root, files).state, 'conflict')
    assert.equal(readFileSync(profile, 'utf8'), edited)
    const legacy = Buffer.from([0xff,0xfe,0x23,0])
    writeFileSync(profile, legacy)
    assert.equal(manageShell(target, 'enable', root, files).state, 'conflict')
    assert.deepEqual(readFileSync(profile), legacy)
  } finally { rmSync(tmp, { recursive: true, force: true }) }
})

test('modified bundle is not overwritten or deleted; profile entry can be removed', () => {
  const tmp = mkdtempSync(join(tmpdir(), 'compass-tamper-'))
  try {
    const profile = join(tmp, '.zshrc')
    const root = join(tmp, 'bundles')
    const target = { shell: 'zsh', profile, label: 'zsh' }
    const files = { 'shell-compass.zsh': '# one\n' }
    assert.equal(manageShell(target, 'enable', root, files).state, 'on')
    const digest = readFileSync(profile, 'utf8').match(/# bundle: ([a-f0-9]{64})/)[1]
    const path = join(root, 'zsh', 'bundle-' + digest, 'shell-compass.zsh')
    writeFileSync(path, '# locally changed\n')
    assert.equal(manageShell(target, 'status', root, files).state, 'conflict')
    assert.equal(manageShell(target, 'enable', root, files).state, 'conflict')
    assert.equal(readFileSync(path, 'utf8'), '# locally changed\n')
    assert.equal(manageShell(target, 'disable', root, files).state, 'off')
    assert.equal(readFileSync(profile, 'utf8'), '')
    assert.equal(readFileSync(path, 'utf8'), '# locally changed\n')
  } finally { rmSync(tmp, { recursive: true, force: true }) }
})
test('manual installation is not duplicated', () => {
  const tmp = mkdtempSync(join(tmpdir(), 'compass-manual-'))
  try {
    const profile = join(tmp, '.zshrc')
    const root = join(tmp, 'bundles')
    const target = { shell: 'zsh', profile, label: 'zsh' }
    const original = 'source ~/manual/shell-compass.zsh\n'
    writeFileSync(profile, original)
    assert.equal(manageShell(target, 'enable', root).state, 'conflict')
    assert.equal(readFileSync(profile, 'utf8'), original)
    assert.equal(existsSync(root), false)
  } finally { rmSync(tmp, { recursive: true, force: true }) }
})
