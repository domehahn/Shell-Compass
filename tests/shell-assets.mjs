import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
const files = names => Object.fromEntries(names.map(name => [name, readFileSync(new URL('../shell/' + name, import.meta.url), 'utf8')]))
const assets = { zsh: files(['shell-compass.zsh']), powershell: files(['shell-compass.ps1','CdPredictor.cs']) }
const generated = "// Generated from shell/ files. No runtime downloads.\nexport const assets = " + JSON.stringify(assets, null, 2) + " as const\n"
const target = new URL('../src/shell-assets.ts', import.meta.url)
if (process.argv.includes('--write')) writeFileSync(target, generated)
else assert.equal(readFileSync(target, 'utf8'), generated, 'Regenerate bundled shell assets')
