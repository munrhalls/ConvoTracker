import { test } from 'node:test'
import assert from 'node:assert/strict'
import { codex, damagedRecords, encode, rows } from '../helpers.mjs'
import { parseCodex } from '../../codex.mjs'

damagedRecords('Codex',codex,rows('single').slice(0,3),3,'response_id')

for (const name of ['single','tools']) {
  test('Codex '+name+' preserves each source line, response ID and usage exactly once', () => {
    const list = rows(name)
    const { findings, accepted } = codex(list)
    assert.deepEqual(findings, [])
    const records = list.flatMap(({type,payload},i) => type === 'token_usage_record'
      ? [{line:i+1, responseId:payload.response_id, usage:payload.usage,
          turn:payload.turn_token_usage, thread:payload.thread_token_usage}] : [])
    assert.ok(records.length)
    assert.deepEqual(accepted.map(c => c.evidence), records)
    assert.equal(accepted.flatMap(c => c.tools).length, list.filter(r => r.type === 'response_item').length)
  })
}

test('Codex detects a deleted middle call at the next cumulative counter', () => {
  const list = rows('tools')
  list.splice(5,1)
  const { findings } = codex(list)
  assert.equal(findings[0].rule, 'thread-total-mismatch')
  assert.equal(findings[0].line, 7)
})

test('Codex mismatched turn IDs cannot attach to the open turn', () => {
  const list = rows('single')
  list[2].payload.turn_id = 'different'
  const { findings, accepted } = codex(list)
  assert.equal(findings[0].rule,'orphan-usage')
  assert.equal(accepted.length,0)
})

test('Codex legacy quota repeats cannot create extra calls or imply modern ID coverage', () => {
  const list = rows('single').slice(0,3)
  const record = list.pop()
  const info = {last_token_usage:record.payload.usage,total_token_usage:record.payload.thread_token_usage}
  const event = {type:'event_msg',timestamp:record.timestamp,payload:{type:'token_count',info}}
  const { findings, accepted } = codex([...list,event,event])
  assert.deepEqual(findings.map(f => f.rule),['legacy-counter'])
  assert.equal(accepted.length,1)
  assert.equal(accepted[0].evidence.line,3)
  assert.deepEqual(codex([...list,record,event]).findings,[])
})

test('Moving one fresh token to cache keeps the total but contradicts both Codex counters', () => {
  const list = rows('single')
  list[2].payload.usage.cached_input_tokens++
  const { findings, accepted } = codex(list)
  assert.equal(accepted[0].usage.total, list[2].payload.thread_token_usage.total_tokens)
  assert.deepEqual(findings.map(f => [f.rule,f.field,f.line,f.calculated,f.reported]), [
    ['thread-component-mismatch','cached_input_tokens',3,1,0],
    ['turn-component-mismatch','cached_input_tokens',3,1,0]
  ])
})

for (const scope of ['turn','thread']) {
  test('Codex detects missing, invalid and contradictory '+scope+' counters independently for every field', () => {
    const base = rows('single')
    const name = scope+'_token_usage'
    for (const field of Object.keys(base[2].payload.usage)) {
      for (const bad of [undefined,null,-1,0.5,'0',2**53,'mismatch']) {
        const list = structuredClone(base)
        const counter = list[2].payload[name]
        counter[field] = bad === 'mismatch' ? counter[field]+1 : bad
        const { findings, accepted } = codex(list)
        const mismatch = scope+(field === 'total_tokens' ? '-total-mismatch' : '-component-mismatch')
        const rule = bad === undefined ? 'missing-counter' : bad === 'mismatch' ? mismatch : 'invalid-counter'
        assert.deepEqual(findings.map(f => [f.rule,f.scope,f.field]),[[rule,scope,field]])
        assert.equal(accepted.length,1)
      }
    }
    delete base[2].payload[name]
    assert.deepEqual(codex(base).findings.map(f => [f.rule,f.scope]),[['missing-counter',scope]])
  })
}

test('Codex resets turn counters while keeping thread history across task boundaries', () => {
  const list = rows('single')
  const [start,record,end] = structuredClone(list.slice(1))
  for (const row of [start,record,end]) row.payload.turn_id = 'next'
  record.payload.response_id = 'another'
  const thread = record.payload.thread_token_usage
  for (const field of Object.keys(thread)) thread[field] *= 2
  list.push(start,record,end)
  assert.deepEqual(codex(list).findings,[])
  record.payload.turn_token_usage.output_tokens++
  assert.deepEqual(codex(list).findings.map(f => [f.rule,f.line]),[['turn-component-mismatch',6]])
})

test('Codex reports absent source components even when both counters say zero', () => {
  const list = rows('single')
  delete list[2].payload.usage.reasoning_output_tokens
  assert.deepEqual(codex(list).findings.map(f => [f.rule,f.field]),[['missing-count','reasoning_output_tokens']])
})

test('Codex distinguishes cache writes from reads and keeps reasoning inside output', () => {
  const list = rows('single')
  const p = list[2].payload
  for (const counts of [p.usage,p.turn_token_usage,p.thread_token_usage]) {
    counts.cache_write_input_tokens = 2
    counts.cached_input_tokens = 3
    counts.reasoning_output_tokens = 4
  }
  assert.deepEqual(codex(list).findings,[])
  p.usage.cached_input_tokens--
  p.usage.cache_write_input_tokens++
  p.usage.reasoning_output_tokens--
  for (const scope of ['turn','thread']) {
    const changed = codex(list).findings.filter(f => f.scope === scope)
    assert.deepEqual(changed.map(f => f.field),['cached_input_tokens','cache_write_input_tokens','reasoning_output_tokens'])
  }
})

test('Malformed or unfamiliar counter shapes remain visible', () => {
  const list = rows('single')
  list[2].payload.thread_token_usage = []
  list[2].payload.turn_token_usage.other_tokens = 4
  assert.deepEqual(codex(list).findings.map(f => [f.rule,f.scope,f.field]),[
    ['invalid-counter','thread',undefined],
    ['unknown-token-field','turn','other_tokens']
  ])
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

test('Codex counts the log leaves out add nothing to the total', () => {
  const list = rows('single'), u = list[2].payload.usage
  delete u.cached_input_tokens
  delete u.cache_write_input_tokens
  const { accepted } = codex(list)
  assert.deepEqual([accepted[0].usage.carried,accepted[0].usage.write,accepted[0].usage.fresh,accepted[0].usage.total],[0,0,13365,13484])
})

test('Codex parts that cannot fit together are refused, not repaired', () => {
  for (const change of [
    u => u.total_tokens++,
    u => u.cached_input_tokens = u.input_tokens+1,
    u => u.reasoning_output_tokens = u.output_tokens+1
  ]) {
    const list = rows('single')
    change(list[2].payload.usage)
    const { findings, accepted } = codex(list)
    assert.equal(accepted.length,0)
    assert.equal(findings[0].rule,'invalid-split')
  }
  const list = rows('single'), { usage, turn_token_usage, thread_token_usage } = list[2].payload
  for (const u of [usage,turn_token_usage,thread_token_usage]) u.reasoning_output_tokens = u.output_tokens
  assert.deepEqual(codex(list).findings,[])
})
