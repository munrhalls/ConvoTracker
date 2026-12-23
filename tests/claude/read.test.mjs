import { test } from 'node:test'
import assert from 'node:assert/strict'
import { calls, claude, claudeFixtures, damagedRecords, encode, rows } from '../helpers.mjs'
import { transcript } from '../../claude.mjs'
import { verify } from '../../accuracy.mjs'
import { entriesFor } from '../../usage.mjs'

damagedRecords('Claude',claude,rows('claude/stream').slice(0,2),2,'id')

test('Claude stream fragments merge, copied fork history counts once, new work survives', async () => {
  const findings = []
  const entries = await claudeFixtures(findings)
  const accepted = calls(entries)
  assert.deepEqual(accepted.map(c => c.id), [rows('claude/stream')[1].message.id,rows('claude/fork')[2].message.id])
  assert.deepEqual(accepted[0].evidence, {lines:[2,3],usage:rows('claude/stream')[1].message.usage})
  assert.deepEqual(findings, [{provider:'Claude Code',trace:'fork',line:2,rule:'copied-id',firstTrace:'stream',firstLine:2}])
})

test('Claude checks nested thinking counts and unknown fields', () => {
  const list = rows('claude/stream').slice(0,2)
  const details = list[1].message.usage.output_tokens_details
  details.hidden_tokens = 12
  assert.equal(claude(list).findings[0].field,'output_tokens_details.hidden_tokens')
  details.thinking_tokens = -1
  assert.equal(claude(list).accepted.length,0)
})

function streamWith(change) {
  const list = rows('claude/stream')
  for (const row of list.slice(1)) change(row.message.usage)
  const { findings, accepted } = claude(list)
  assert.equal(accepted.length,1)
  assert.deepEqual(accepted[0].evidence,{lines:[2,3],usage:list[1].message.usage})
  return { call:accepted[0], issues:findings.map(f => [f.line,f.rule,f.field]) }
}

test('Claude cache lifetimes must account for writes exactly once per merged call', () => {
  for (const delta of [1,-1]) {
    const { call, issues } = streamWith(u => u.cache_creation.ephemeral_1h_input_tokens += delta)
    assert.equal(call.usage.total,107371)
    assert.deepEqual(issues,[[2,'cache-creation-mismatch','cache_creation_input_tokens']])
  }
  assert.deepEqual(streamWith(u => {
    u.cache_creation.ephemeral_1h_input_tokens--
    u.cache_creation.ephemeral_5m_input_tokens++
  }).issues,[])
})

test('Claude thinking can equal output but cannot exceed it or make an answer negative', () => {
  const { call, issues } = streamWith(u => u.output_tokens_details.thinking_tokens = u.output_tokens+1)
  assert.equal(call.usage.total,107371)
  assert.deepEqual(issues,[[2,'invalid-split','output_tokens_details.thinking_tokens']])
  assert.equal(call.thinkingTokens,undefined)
  assert.deepEqual(streamWith(u => u.output_tokens_details.thinking_tokens = u.output_tokens).issues,[])
})

test('Claude missing component evidence differs from measured zero and contradictory counts', () => {
  for (const field of ['cache_read_input_tokens','cache_creation_input_tokens',
    'cache_creation.ephemeral_1h_input_tokens','cache_creation.ephemeral_5m_input_tokens',
    'output_tokens_details.thinking_tokens']) {
    const [parent,child] = field.split('.')
    const { issues } = streamWith(u => child ? delete u[parent][child] : delete u[parent])
    assert.deepEqual(issues,[[2,'missing-count',field]])
  }
  const { call, issues } = streamWith(u => {
    delete u.output_tokens_details
    delete u.cache_creation
  })
  assert.equal(call.thinkingTokens,undefined)
  assert.deepEqual(issues,[[2,'missing-count','cache_creation'],[2,'missing-count','output_tokens_details.thinking_tokens']])
  assert.deepEqual(streamWith(u => u.output_tokens_details.thinking_tokens = 0).issues,[])
})

test('Claude incomplete cache details still cannot exceed all writes', () => {
  const { issues } = streamWith(u => {
    delete u.cache_creation.ephemeral_5m_input_tokens
    u.cache_creation.ephemeral_1h_input_tokens++
  })
  assert.deepEqual(issues,[[2,'missing-count','cache_creation.ephemeral_5m_input_tokens'],
    [2,'cache-creation-mismatch','cache_creation_input_tokens']])
})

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

test('Claude piece with other counts is reported once and never joins the call', () => {
  const list = rows('claude/stream')
  list[2].message.usage.output_tokens++
  const { findings, accepted } = claude(list)
  assert.deepEqual(findings.map(f => [f.rule,f.line]),[['conflicting-id',3]])
  assert.deepEqual(accepted[0].evidence.lines,[2])
})

test('Claude counts the log leaves out add nothing to the total', () => {
  const list = rows('claude/stream').slice(0,2), u = list[1].message.usage
  delete u.cache_creation_input_tokens
  delete u.cache_read_input_tokens
  delete u.iterations
  const { accepted } = claude(list)
  assert.deepEqual([accepted[0].usage.write,accepted[0].usage.carried,accepted[0].usage.total],[0,0,u.input_tokens+u.output_tokens])
})
