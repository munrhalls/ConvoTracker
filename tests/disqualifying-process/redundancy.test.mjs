import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { transcript } from '../../claude.mjs'
import { parseCodex } from '../../codex.mjs'
import { entriesFor } from '../../usage.mjs'
import { verify } from '../../accuracy.mjs'

const rows = name => readFileSync(new URL('./fixtures/'+name+'.jsonl',import.meta.url),'utf8').trim().split('\n').map(JSON.parse)
const encode = list => list.map(row=>JSON.stringify(row)).join('\n')
function stream(change) {
  const list = rows('claude/stream'), findings = []
  for (const row of list.slice(1)) change(row.message.usage)
  const {trace,turns} = transcript(Buffer.from(encode(list)),'stream',findings)
  const [result] = verify(entriesFor(trace,turns),findings)
  return {result,findings}
}

test('Claude single iteration drift disqualifies only the contradictory component once per message', () => {
  for (const [field,key] of Object.entries({input_tokens:'fresh',output_tokens:'output',
    cache_creation_input_tokens:'write',cache_read_input_tokens:'carried'})) {
    const {result,findings} = stream(u=>u.iterations[0][field]++)
    assert.deepEqual(findings.map(f=>[f.rule,f.field,f.line]),[['iteration-component-mismatch',field,2]])
    for (const r of [result,...result.turns]) {
      assert.equal(r.components[key],'Disqualified')
      assert.equal(r.anatomy,'Disqualified')
      assert.equal(r.total,'Partial')
    }
    assert.deepEqual(result.turns[0].lines,[2,3])
  }
})

test('Claude balanced message transfer survives sums but contradicts two iteration fields', () => {
  const {result} = stream(u=>{ u.input_tokens--; u.output_tokens++ })
  assert.equal(result.arithmetic,'Verified')
  assert.deepEqual(result.issues.map(i=>i.field).sort(),['input_tokens','output_tokens'])
})

test('Claude shared errors, missing fields and multiple iterations cannot establish a contradiction', () => {
  for (const change of [
    u=>{ u.input_tokens++; u.iterations[0].input_tokens++ },
    u=>{ u.iterations[0].input_tokens++; delete u.iterations[0].output_tokens },
    u=>{ u.iterations[0].input_tokens++; delete u.cache_read_input_tokens },
    u=>{ u.iterations[0].input_tokens++; u.iterations.push({...u.iterations[0]}) },
    u=>{ u.iterations[0].input_tokens++; u.iterations[0].type = 'other' },
    u=>{ u.iterations[0].input_tokens++; u.iterations = {...u.iterations,length:1} },
    u=>{ delete u.iterations },
    u=>{ u.iterations = [] }
  ]) assert.ok(!stream(change).findings.some(f=>f.rule.startsWith('iteration-')))
})

function adjacent(change, expected = []) {
  const list = rows('single'), findings = []
  const {cache_write_input_tokens,...last} = list[2].payload.usage
  list.splice(3,0,{type:'event_msg',timestamp:list[3].timestamp,payload:{type:'token_count',info:{last_token_usage:last}}})
  change(list,last)
  const entries = parseCodex(encode(list),findings)
  assert.deepEqual(findings.map(f=>f.rule),expected)
  assert.equal(entries.length,1)
  assert.equal(entries[0].turns[0].calls.length,1)
  return entries[0].turns[0].calls[0].evidence
}

test('Codex reports adjacent differences without assuming identity or counting another call', () => {
  for (const field of ['input_tokens','cached_input_tokens','output_tokens','reasoning_output_tokens','total_tokens']) {
    const evidence = adjacent((list,last)=>last[field]++)
    assert.equal(evidence.line,3)
    assert.deepEqual(evidence.adjacent,{line:4,differences:{[field]:evidence.usage[field]+1}})
  }
  assert.deepEqual(adjacent((list,last)=>{ last.input_tokens--; last.output_tokens++ }).adjacent,
    {line:4,differences:{input_tokens:13364,output_tokens:120}})
})

test('Codex stale and duplicate events cannot certify a match or replace the immediate neighbor', () => {
  const evidence = adjacent((list,last)=>{
    list.splice(4,0,structuredClone(list[3]))
    last.output_tokens++
    list.splice(2,0,structuredClone(list[3]))
  })
  assert.deepEqual(evidence.adjacent,{line:5,differences:{output_tokens:120}})
  for (const change of [
    ()=>{},
    (list,last)=>{
      const p = list[2].payload
      for (const u of [last,p.usage,p.turn_token_usage,p.thread_token_usage]) u.cached_input_tokens++
    },
    (list,last)=>{ last.output_tokens++; list.splice(3,0,{type:'event_msg',payload:{},timestamp:list[3].timestamp}) },
    (list,last)=>{ last.output_tokens++; delete last.cached_input_tokens },
    (list,last)=>{ last.output_tokens++; last.input_tokens='1' },
    (list,last)=>{ last.output_tokens++; list.splice(3,0,{...list[3],type:'response_item'}) },
    (list,last)=>{ last.output_tokens++; list[3].payload.type='other' },
    (list,last)=>{ last.output_tokens++; list[3].type='response_item' }
  ]) assert.equal(adjacent(change).adjacent,undefined)
  const incomplete = adjacent((list,last)=>{
    last.output_tokens++
    delete list[2].payload.usage.reasoning_output_tokens
  },['missing-count'])
  assert.equal(incomplete.adjacent,undefined)
})

// Real logs hold such records. The next call re-reads exactly what the iteration says.
test('Claude zero message uses the counts of its only iteration', () => {
  const list = rows('claude/stream').slice(0,2), findings = []
  const u = list[1].message.usage, real = u.input_tokens+u.output_tokens+u.cache_read_input_tokens+u.cache_creation_input_tokens
  u.input_tokens = u.output_tokens = u.cache_read_input_tokens = u.cache_creation_input_tokens = 0
  const {turns} = transcript(Buffer.from(encode(list)),'stream',findings)
  assert.deepEqual(findings.map(f=>f.rule),['usage-from-iteration'])
  assert.equal(turns.flatMap(t=>t.calls)[0].usage.total,real)
  u.iterations.push({...u.iterations[0]})
  const two = []
  assert.equal(transcript(Buffer.from(encode(list)),'stream',two).turns.flatMap(t=>t.calls).length,0)
  assert.deepEqual(two.map(f=>f.rule),['zero-usage'])
})
