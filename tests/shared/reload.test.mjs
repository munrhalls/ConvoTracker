import { test } from 'node:test'
import assert from 'node:assert/strict'
import { appendFileSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { readClaude } from '../../claude.mjs'
import { readCodex } from '../../codex.mjs'
import { parsed } from '../../file-cache.mjs'

const fixture = name => new URL('../fixtures/'+name,import.meta.url)
function folder(t) {
  const dir = mkdtempSync(join(tmpdir(),'reload-'))
  t.after(()=>rmSync(dir,{recursive:true}))
  return dir
}
async function scan(read) {
  const findings = []
  return JSON.stringify([await read(findings),findings])
}
// A copy at a new path has never been read, so it shows what a full read gives.
async function fresh(t,dir,names) {
  const copy = folder(t)
  for (const name of names) copyFileSync(join(dir,name),join(copy,name))
  return scan(f=>readClaude(f,copy))
}

test('a repeated Claude scan equals a full read, also after logs change or go away',async t=>{
  const dir = folder(t), names = ['fork.jsonl','stream.jsonl']
  for (const name of names) copyFileSync(fixture('claude/'+name),join(dir,name))
  const again = () => scan(f=>readClaude(f,dir))
  const first = await again()
  assert.ok(JSON.parse(first)[0].length && JSON.parse(first)[1].length)
  assert.equal(await again(),first)
  assert.equal(await again(),first)

  appendFileSync(join(dir,'stream.jsonl'),'{"type":"user",\n')
  const appended = await again()
  assert.notEqual(appended,first)
  assert.equal(appended,await fresh(t,dir,names))

  rmSync(join(dir,'fork.jsonl'))
  assert.equal(await again(),await fresh(t,dir,['stream.jsonl']))
})

test('a repeated Codex scan equals the first and picks up a new record',async t=>{
  const home = folder(t), before = process.env.HOME
  process.env.HOME = home
  t.after(()=>{ process.env.HOME = before })
  const dir = join(home,'.codex','sessions'), file = join(dir,'rollout-1.jsonl')
  mkdirSync(dir,{recursive:true})
  writeFileSync(file,readFileSync(fixture('single.jsonl'),'utf8').trimEnd()+'\nnot json\n')
  const first = await scan(readCodex)
  assert.ok(JSON.parse(first)[0].length && JSON.parse(first)[1].length)
  assert.equal(await scan(readCodex),first)
  appendFileSync(file,'also not json\n')
  assert.equal(JSON.parse(await scan(readCodex))[1].length,JSON.parse(first)[1].length+1)
})

test('a rewrite of the same size and modified time is read again',async t=>{
  const file = join(folder(t),'log')
  const read = () => parsed(file,async()=>readFileSync(file,'utf8'))
  writeFileSync(file,'one')
  const { atime, mtime } = statSync(file)
  assert.equal((await read()).value,'one')
  await new Promise(r=>setTimeout(r,20))
  writeFileSync(file,'two')
  utimesSync(file,atime,mtime)
  assert.equal((await read()).value,'two')
})

test('a write during or right after a read is not lost',async t=>{
  const file = join(folder(t),'log')
  writeFileSync(file,'')
  for (let i=1; i<=50; i++) {
    appendFileSync(file,'x')
    await parsed(file,async()=>{
      const text = readFileSync(file,'utf8')
      appendFileSync(file,'x')
      return text
    })
    assert.equal((await parsed(file,async()=>readFileSync(file,'utf8'))).value.length,2*i)
  }
})
