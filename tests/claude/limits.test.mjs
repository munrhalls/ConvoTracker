import { test } from 'node:test'
import assert from 'node:assert/strict'
import { copyFileSync, mkdtempSync, rmSync } from 'node:fs'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { pathToFileURL } from 'node:url'
import { claudeSetup } from '../../claude-quota.mjs'
import { attachClaudeQuota } from '../../usage.mjs'

test('the status line saves only the limits, and only valid ones are read back',async t=>{
  // A copy writes its data beside itself, never in the real data folder.
  const folder = mkdtempSync(join(tmpdir(),'limits-')), script = join(folder,'claude-quota.mjs')
  t.after(()=>rmSync(folder,{ recursive:true }))
  for (const name of ['claude-quota.mjs','local-files.mjs']) copyFileSync(new URL('../../'+name,import.meta.url),join(folder,name))
  const send = input => execFileSync(process.execPath,[script],{ input:typeof input==='string' ? input : JSON.stringify(input) })
  const { readClaudeQuota } = await import(pathToFileURL(script))
  assert.deepEqual(await readClaudeQuota(),[])
  send('not json')
  send({ session_id:'s', cwd:'/private', rate_limits:{ five_hour:{ used_percentage:12, resets_at:2000 }, seven_day:{ used_percentage:101, resets_at:3000 } } })
  send({ session_id:'s', rate_limits:{ seven_day:{ used_percentage:-1, resets_at:3000 } } })
  const saved = await readClaudeQuota()
  assert.deepEqual(saved.map(({ time, ...r })=>[Number.isSafeInteger(time),r]),[[true,{ session:'s', primary:{ used:12, reset:2000000 } }]])
})

test('a reading belongs to its own session and turn, up to a second late',()=>{
  const entry = id => ({ provider:'Claude Code', id, turns:[[10,20],[5000,6000]].map(([start,end])=>({ start, end, readings:[] })) })
  const entries = [entry('a'),entry('b')]
  attachClaudeQuota(entries,[5,15,1020,1021,5000,7001].map(time=>({ session:'a', time })))
  assert.deepEqual(entries.map(e=>e.turns.map(turn=>turn.readings.map(r=>r.time))),[[[15,1020],[5000]],[[],[]]])
})

test('the limit steps know a missing, foreign and connected status line',async t=>{
  const directory = await mkdtemp(join(tmpdir(),'convotracker-'))
  t.after(()=>rm(directory,{recursive:true}))
  const file = join(directory,'settings.json'), script = join(directory,'line.sh')
  const state = async command => {
    await writeFile(file,JSON.stringify({ secret:'x', statusLine:command && { type:'command', command } }))
    const result = await claudeSetup(file)
    assert.deepEqual(Object.keys(result),['state','script'])
    return result.state
  }
  assert.equal((await claudeSetup(join(directory,'none.json'))).state,'off')
  assert.equal(await state(),'off')
  assert.equal(await state('node /x/claude-quota.mjs'),'on')
  await writeFile(script,'echo hi')
  assert.equal(await state('bash '+script),'other')
  await writeFile(script,'input=$(cat)\nprintf %s "$input" | node /x/claude-quota.mjs')
  assert.equal(await state('bash '+script),'on')
})
