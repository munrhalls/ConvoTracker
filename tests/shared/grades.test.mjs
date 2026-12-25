import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseCodex } from '../../codex.mjs'
import { sum } from '../../usage.mjs'
import { check as verify, claudeFixtures as claude, fixture } from '../helpers.mjs'

const empty = {claude:[],codex:[]}
const codex = (name='single') => parseCodex(fixture(name))
const buckets = ['fresh','carried','write','output']

test('all one-token transfers preserve total but contradict raw components', async () => {
  let transfers = 0, calls = 0
  for (const entry of [...codex(),...codex('tools'),...await claude()]) {
    for (const turn of entry.turns) for (const {usage} of turn.calls) {
      calls++
      for (const a of buckets) for (const b of buckets) {
        if (a===b || !usage[a]) continue
        usage[a]--
        usage[b]++
        turn.usage = sum(turn.calls)
        entry.usage = sum(entry.turns)
        const [result] = verify([entry],[])
        assert.equal(result.arithmetic,'Verified')
        assert.equal(result.anatomy,'Disqualified')
        assert.equal(result.components[a],'Disqualified')
        assert.equal(result.components[b],'Disqualified')
        usage[a]++
        usage[b]--
        transfers++
      }
      turn.usage = sum(turn.calls)
      entry.usage = sum(entry.turns)
    }
  }
  assert.deepEqual([calls,transfers],[13,120])
})

test('raw total, turn and entry mismatches fail independently', () => {
  for (const [level,rule] of [['call','source-total'],['turn','turn-total'],['entry','entry-total']]) {
    const [entry] = codex(), [turn] = entry.turns
    const target = {call:turn.calls[0],turn,entry}[level]
    target.usage.total++
    const [r] = verify([entry],[])
    assert.equal(r.arithmetic,'Disqualified')
    assert.ok(r.issues.some(i=>i.rule===rule))
    assert.equal(r.total,'Disqualified')
  }
})

test('verified arithmetic needs source lines and cannot establish coverage', () => {
  const entries = codex(), [r] = verify(entries,[])
  assert.deepEqual(r,verify(entries,[])[0])
  assert.equal(r.arithmetic,'Verified')
  assert.equal(r.components.fresh,'Verified')
  assert.equal(r.anatomy,'Partial')
  assert.equal(r.total,'Partial')
  assert.equal(r.coverage,'Partial')
  assert.deepEqual(r.turns[0].lines,[3])
  assert.deepEqual(r.turns[0].passed,['call','turn'])
  delete entries[0].turns[0].calls[0].evidence
  assert.equal(verify(entries,[])[0].arithmetic,'Partial')
})

test('omission, repetition, drift and rejected records survive aggregation', () => {
  const [entry] = codex(), [turn] = entry.turns
  const finding = {provider:entry.provider,trace:entry.id,line:3}
  for (const rule of ['missing-observed-call','duplicate-id','unknown-token-field','thread-total-mismatch']) {
    const [r] = verify([entry],[{...finding,rule,line:rule==='missing-observed-call'?undefined:3}])
    assert.equal(r.total,'Disqualified')
    assert.equal(r.turns[0].total,'Disqualified')
    assert.ok(r.issues.some(i=>i.rule===rule))
  }
  const [rejected] = verify([],[{...finding,rule:'orphan-usage'}])
  assert.equal(rejected.coverage,'Disqualified')
  assert.equal(rejected.arithmetic,'Partial')
  assert.equal(rejected.issues[0].line,3)
  turn.calls.push(turn.calls[0])
  turn.usage = entry.usage = sum(turn.calls)
  assert.equal(verify([entry],[])[0].coverage,'Disqualified')
  turn.calls.length = 0
  assert.equal(verify([entry],[])[0].arithmetic,'Disqualified')
})

test('a wrong count of reasoning or thinking fails, and the total stays right', async () => {
  for (const entry of [codex()[0],(await claude())[0]]) {
    const [turn] = entry.turns, call = turn.calls.at(-1)
    const codexCall = entry.provider==='Codex'
    const field = codexCall ? 'reasoning' : 'thinking'
    for (const n of [codexCall ? 1 : call.thinkingTokens-1,call.usage.output+1,-1]) {
      if (codexCall) call.usage.reasoning = n
      else call.thinkingTokens = n
      turn.usage = entry.usage = sum(turn.calls)
      const [r] = verify([entry],[])
      assert.equal(r.components[field],'Disqualified')
      assert.equal(r.arithmetic,'Verified')
    }
  }
})

test('incomplete splits, counter contradictions and empty turns stay scoped', async () => {
  const [entry] = await claude(), [turn] = entry.turns
  const finding = {provider:entry.provider,trace:entry.id,line:2}
  const [r] = verify([entry],[{...finding,rule:'cache-creation-mismatch',field:'cache_creation_input_tokens'}])
  assert.equal(r.components.write,'Disqualified')
  assert.equal(r.turns[0].components.write,'Disqualified')
  assert.equal(r.total,'Partial')
  delete turn.calls[0].thinkingTokens
  delete turn.calls[0].evidence.usage.output_tokens_details
  assert.equal(verify([entry],[])[0].components.thinking,'Partial')
  turn.calls = []
  turn.usage = entry.usage = sum([])
  const [empty] = verify([entry],[])
  assert.equal(empty.components.fresh,'Partial')
  assert.equal(empty.arithmetic,'Partial')
})

test('a balanced component shift at either aggregate fails without changing call grades', () => {
  for (const scope of ['turn','entry']) {
    const [entry] = codex()
    const {usage} = scope==='turn' ? entry.turns[0] : entry
    usage.carried++
    usage.fresh--
    const [r] = verify([entry],[])
    assert.equal(r.arithmetic,'Verified')
    assert.equal(r.components.carried,'Disqualified')
    assert.ok(r.issues.some(i=>i.rule===scope+'-component'))
  }
})

test('component counter disagreement disqualifies its field independently of totals', () => {
  const [entry] = codex()
  const finding = {provider:entry.provider,trace:entry.id,line:3,scope:'thread',
    rule:'thread-component-mismatch',field:'cached_input_tokens'}
  const [r] = verify([entry],[finding])
  assert.equal(r.total,'Partial')
  assert.equal(r.components.carried,'Disqualified')
  assert.equal(r.turns[0].components.carried,'Disqualified')
  assert.equal(r.components.output,'Verified')
})

test('a count that differs from its log line fails', () => {
  const [entry] = codex(), [turn] = entry.turns, [call] = turn.calls
  call.usage.fresh++
  turn.usage = entry.usage = sum(turn.calls)
  const [r] = verify([entry],[])
  assert.ok(r.issues.some(i=>i.rule==='source-component' && i.field==='fresh'))
})
