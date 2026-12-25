import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { readClaude } from '../../claude.mjs'
import { readCodex } from '../../codex.mjs'

const script = fileURLToPath(new URL('../../docs/made-logs.mjs',import.meta.url))

// The README quotes these numbers next to the screenshot.
test('the made-up logs read without a finding and match the README',async t => {
  const folder = mkdtempSync(join(tmpdir(),'made-logs-')), root = join(folder,'logs'), before = process.env.CODEX_HOME
  t.after(() => {
    if (before === undefined) delete process.env.CODEX_HOME
    else process.env.CODEX_HOME = before
    rmSync(folder,{ recursive:true, force:true })
  })
  execFileSync(process.execPath,[script,root])
  assert.notEqual(spawnSync(process.execPath,[script,root]).status,0,'an existing folder is refused')
  process.env.CODEX_HOME = join(root,'codex')
  const findings = [], claude = await readClaude(findings,join(root,'claude','projects')), codex = await readCodex(findings)
  assert.deepEqual(findings,[])
  assert.deepEqual([claude.length,codex.length],[15,8])
  const { calls } = claude.find(entry => entry.title === 'Add a wish list to the book page').turns[2]
  const sum = field => calls.reduce((all,call) => all+call.usage[field],0)
  assert.deepEqual([calls.length,sum('total'),Math.round(sum('carried')/sum('total')*100)],[9,813773,95])
})
