import { test } from 'node:test'
import assert from 'node:assert/strict'
import { backgroundUse, transcript } from '../../claude.mjs'
import { background } from '../../conversation.mjs'
import { entriesFor } from '../../usage.mjs'

const usage = { input_tokens:4, cache_creation_input_tokens:10, cache_read_input_tokens:100, output_tokens:6 }
const at = s => new Date(Date.UTC(2026,0,1,10,0,s)).toISOString()
const ask = { type:'user', promptSource:'typed', timestamp:at(0), message:{ role:'user', content:'hi' } }
const answer = (id,s) => ({ type:'assistant', uuid:'u'+id, timestamp:at(s), message:{ id, model:'m-1', usage, content:[{type:'text',text:'ok'}] } })
const count = (input,read,write,output) => ({ inputTokens:input, cacheReadInputTokens:read, cacheCreationInputTokens:write, outputTokens:output })
const closed = modelUsage => ({ type:'cost-state', sessionId:'s', modelUsage })
const read = (...rows) => transcript(Buffer.from(rows.map(r=>typeof r==='string' ? r : JSON.stringify(r)).join('\n')+'\n'),'s',[])
const use = (...rows) => read(...rows).trace.background
const page = b => background({ background:b }).replace(/<[^>]+>/g,' ').replace(/\s+/g,' ')

test('background use is the counter minus the listed calls, split by model',()=>{
  const b = use(ask,answer('a',1),closed({ 'm-1':count(5,214,10,7), 'helper-20260101':count(30,0,0,2) }))
  assert.deepEqual(b,{ status:'known', counted:268, listed:120, helper:32, total:148, usage:{ fresh:31, carried:114, write:0, output:3 } })
  const text = page(b)
  for (const part of ['+ 148 tokens','not included','268','120','116','32','on its own, without a prompt from you']) assert.ok(text.includes(part),part)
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
