import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { backgroundUse, readClaude, transcript } from '../../claude.mjs'
import { background } from '../../conversation.mjs'
import { entriesFor } from '../../usage.mjs'

const usage = { input_tokens:4, cache_creation_input_tokens:10, cache_read_input_tokens:100, output_tokens:6 }
const at = s => new Date(Date.UTC(2026,0,1,10,0,s)).toISOString()
const ask = { type:'user', promptSource:'typed', timestamp:at(0), message:{ role:'user', content:'hi' } }
const answer = (id,s) => ({ type:'assistant', uuid:'u'+id, timestamp:at(s), message:{ id, model:'m-1', usage, content:[{type:'text',text:'ok'}] } })
const count = (input,read,write,output) => ({ inputTokens:input, cacheReadInputTokens:read, cacheCreationInputTokens:write, outputTokens:output })
const closed = modelUsage => ({ type:'cost-state', sessionId:'s', modelUsage })
const encode = rows => rows.map(r=>typeof r==='string' ? r : JSON.stringify(r)).join('\n')+'\n'
const read = (...rows) => {
  const findings = [], log = transcript(Buffer.from(encode(rows)),'s',findings)
  return { ...log, findings, background: backgroundUse(log.counter,log.turns,findings) }
}
const use = (...rows) => read(...rows).background
async function scan(t,logs) {
  const directory = await mkdtemp(join(tmpdir(),'convotracker-'))
  t.after(()=>rm(directory,{recursive:true}))
  for (const [id,rows] of Object.entries(logs)) await writeFile(join(directory,id+'.jsonl'),encode(rows))
  const findings = []
  return { entries: await readClaude(findings,directory), findings }
}
const page = b => background({ background:b }).replace(/<[^>]+>/g,' ').replace(/\s+/g,' ')

test('background use is the counter minus the listed calls, split by model',()=>{
  const b = use(ask,answer('a',1),closed({ 'm-1':count(5,214,10,7), 'helper-20260101':count(30,0,0,2) }))
  assert.deepEqual(b,{ status:'known', counted:268, listed:120, earlier:0, helper:32, total:148, usage:{ fresh:31, carried:114, write:0, output:3 } })
  const text = page(b)
  for (const part of ['+ 148 tokens','not included','268','120','116','32','in the background']) assert.ok(text.includes(part),part)
})

test('an exact match is none, not unknown',()=>{
  const b = use(ask,answer('a',1),closed({ 'm-1':count(4,100,10,6) }))
  assert.equal(b.total,0)
  assert.match(page(b),/None in this session/)
})

test('an open or resumed session is not known yet',()=>{
  assert.equal(use(ask,answer('a',1)).status,'pending')
  const old = closed({ 'm-1':count(9,900,10,6) })
  assert.equal(use(ask,answer('a',1),old,answer('b',2)).status,'pending')
  assert.match(page({status:'pending'}),/Not known yet/)
})

test('a counter that does not fit gives no number',()=>{
  const row = answer('a',1)
  for (const rows of [
    [ask,row,closed({ 'm-1':count(4,99,500,6) })],
    [ask,row,closed({ other:count(4,1000,10,6) })],
    [ask,row,closed({ 'm-1':count(4,'1000',10,6) })],
    [ask,row,'{"type":"assistant", broken',closed({ 'm-1':count(4,1000,10,6) })]
  ]) assert.deepEqual(use(...rows),{ status:'unclear' })
  assert.doesNotMatch(page({status:'unclear'}),/\d/)
})

test('totals never include background use, and other providers show nothing',()=>{
  const { trace, turns } = read(ask,answer('a',1),closed({ 'm-1':count(5,900,10,7) }))
  const [entry] = entriesFor(trace,turns)
  assert.equal(entry.usage.total,120)
  assert.equal(background({}),'')
  assert.equal(backgroundUse(undefined,[]).status,'pending')
})

test('a continued session starts from the earlier counter and never counts it as background',async t=>{
  const first = answer('a',1), copy = { ...first, requestSessionId:'old' }
  const old = [ask,first,closed({ 'm-1':count(5,150,10,7) }),{ type:'continued-in', continuedInSessionId:'new' }]
  const next = [ask,copy,answer('b',2),closed({ 'm-1':count(10,350,20,14) })]
  const { entries } = await scan(t,{ new:next, old })
  const [a,b] = ['old','new'].map(id=>entries.find(e=>e.id===id))
  assert.deepEqual([a,b].map(e=>e.usage.total),[120,120])
  assert.equal(a.background.total,52)
  assert.deepEqual([b.background.earlier,b.background.counted,b.background.listed,b.background.total],[172,222,120,102])
  assert.ok(page(b.background).includes('394'))
  // Without the earlier log its share is unknown.
  assert.equal((await scan(t,{ new:next })).entries.at(-1).background.status,'unclear')
  // Without copied calls the link in the earlier log is enough.
  const linked = await scan(t,{ old, new:[ask,answer('b',2),closed({ 'm-1':count(10,350,20,14) })] })
  assert.equal(linked.entries.find(e=>e.id==='new').background.total,102)
})

test('subagent tokens never show as background too, and give no number we cannot prove',async t=>{
  const directory = await mkdtemp(join(tmpdir(),'convotracker-'))
  t.after(()=>rm(directory,{recursive:true}))
  await mkdir(join(directory,'p/main/subagents'),{recursive:true})
  await writeFile(join(directory,'p/main.jsonl'),encode([ask,answer('a',1),closed({ 'm-1':count(8,200,20,12) })]))
  await writeFile(join(directory,'p/main/subagents/agent-x.jsonl'),encode([ask,answer('b',2)]))
  await writeFile(join(directory,'p/other.jsonl'),encode([ask,answer('c',3),closed({ 'm-1':count(5,100,10,6) })]))
  const entries = await readClaude([],directory), of = id => entries.find(e=>e.id===id)
  assert.deepEqual(['main','agent-x','other'].map(id=>of(id).usage.total),[120,120,120])
  assert.deepEqual(['main','agent-x','other'].map(id=>of(id).background?.status),['subagents',undefined,'known'])
  assert.match(page(of('main').background),/used subagents[\s\S]*no number/)
  assert.doesNotMatch(page(of('main').background),/\d/)
})
