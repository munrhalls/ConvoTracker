import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseCodex } from '../../codex.mjs'
import { verify } from '../../accuracy.mjs'
import { entriesFor, sum } from '../../usage.mjs'
import { periodStats, summarize } from '../../summary.mjs'
import { claudeFixtures as claude, encode, fixture, rows } from '../helpers.mjs'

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

test('verified arithmetic needs source lines and cannot establish coverage or answer attribution', () => {
  const entries = codex(), [r] = verify(entries,[])
  assert.deepEqual(r,verify(entries,[])[0])
  assert.equal(r.arithmetic,'Verified')
  assert.equal(r.components.fresh,'Verified')
  assert.equal(r.components.answer,'Partial')
  assert.equal(r.anatomy,'Partial')
  assert.equal(r.total,'Partial')
  assert.equal(r.coverage,'Partial')
  assert.deepEqual(r.turns[0].lines,[3])
  assert.ok(r.turns[0].passed.includes('source-total'))
  for (const line of [0,-1,1.5,undefined]) {
    const [entry] = codex()
    entry.turns[0].calls[0].evidence.line = line
    assert.equal(verify([entry],[])[0].arithmetic,'Partial')
  }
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

test('reasoning and thinking shifts cannot create negative answer or work', async () => {
  for (const entry of [codex()[0],(await claude())[0]]) {
    const [turn] = entry.turns, call = turn.calls.at(-1)
    turn.result = 'answer'
    const codexCall = entry.provider==='Codex'
    const field = codexCall ? 'reasoning' : 'thinking'
    for (const n of [codexCall ? 1 : call.thinkingTokens-1,call.usage.output+1,-1]) {
      if (codexCall) call.usage.reasoning = n
      else call.thinkingTokens = n
      turn.usage = entry.usage = sum(turn.calls)
      const [r] = verify([entry],[])
      assert.equal(r.components[field],'Disqualified')
      assert.equal(r.arithmetic,'Verified')
      const s = summarize([entry],{from:turn.start,to:turn.start+1},empty)
      assert.ok(s.parts.every(p=>p[3]>=0))
      assert.equal(s.parts.reduce((n,p)=>n+p[3],0),s.usage.total)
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

test('exclusive sum and output overlap catch contradictions even with matching source fields', () => {
  const [entry] = codex(), [turn] = entry.turns, [call] = turn.calls
  call.usage.fresh++
  call.usage.reasoning = call.evidence.usage.reasoning_output_tokens = call.usage.output+1
  turn.usage = entry.usage = sum(turn.calls)
  const [r] = verify([entry],[])
  for (const rule of ['exclusive-sum','output-overlap','invalid-output-allocation']) {
    assert.ok(r.issues.some(i=>i.rule===rule))
  }
  assert.equal(r.components.work,'Disqualified')
  assert.equal(r.turns[0].work,0)
  assert.equal(r.components.reasoning,'Disqualified')
})

test('commentary and an aborted result cannot establish an answer count',()=>{
  const list = rows('single')
  const message = phase => ({type:'response_item',timestamp:list[1].timestamp,
    payload:{type:'message',role:'assistant',phase,content:[{text:'redacted'}]}})
  for (const aborted of [false,true]) {
    if (aborted) list.at(-1).payload.type = 'turn_aborted'
    const events = [...list.slice(0,2),message('commentary'),message('final_answer'),...list.slice(2)]
    const entries = parseCodex(encode(events))
    const [t] = verify(entries,[])[0].turns
    assert.equal(t.unallocated,119)
    assert.equal(t.components.answer,'Partial')
    assert.equal(t.answer,aborted ? 0 : 119)
  }
})

function entry(provider,details,last={}) {
  const codex = provider==='Codex'
  const calls = details.map((n,i)=>{
    const usage = {fresh:0,carried:0,write:0,output:5,total:5,reasoning:codex ? n??0 : 0}
    const raw = {input_tokens:0,output_tokens:5,...(codex
      ? {cached_input_tokens:0,cache_write_input_tokens:0,total_tokens:5,reasoning_output_tokens:n}
      : {cache_read_input_tokens:0,cache_creation_input_tokens:0,output_tokens_details:{thinking_tokens:n}})}
    return {tools:[],usage,thinkingTokens:codex ? undefined : n,evidence:{line:i+1,lines:[i+1],usage:raw}}
  })
  Object.assign(calls.at(-1),last)
  return entriesFor({provider,id:'test'},[{start:1,end:2,result:'text',calls}])[0]
}

const range = {from:0,to:10}

for (const provider of ['Codex','Claude Code']) {
  test(provider+' distinguishes unknown, zero and mixed measurements through Summary',()=>{
    for (const n of [undefined,0,3,5]) {
      const [r] = verify([entry(provider,[n])],[])
      const [t] = r.turns
      assert.equal(t.measured,n??null)
      assert.equal(t.unallocated,5-(n??0))
      assert.equal(t.answer,n==null ? 0 : 5-n)
      assert.equal(r.components[provider==='Codex'?'reasoning':'thinking'],n==null?'Partial':'Verified')
    }
    const e = entry(provider,[3,undefined,2])
    const [t] = verify([e],[])[0].turns
    assert.deepEqual([t.measured,t.unknown,t.unallocated,t.work,t.answer],[5,1,10,7,3])
    const [p] = periodStats([e],range,empty).prov
    assert.deepEqual([p.output.measured,p.output.unknown,p.output.unallocated],[5,1,10])
    assert.equal(p.u.output,15)
    for (const last of [{tools:[{}]},{compaction:true}]) {
      assert.equal(verify([entry(provider,[2],last)],[])[0].turns[0].answer,0)
    }
  })

  test(provider+' rejects impossible subsets even when another call could absorb them',()=>{
    for (const n of [-1,0.5,6]) {
      const e = entry(provider,[n,2])
      const [r] = verify([e],[])
      assert.equal(r.components.answer,'Disqualified')
      assert.equal(r.turns[0].measured,2)
      assert.equal(r.turns[0].unallocated,8)
      const s = summarize([e],range,empty)
      assert.equal(s.parts.reduce((n,p)=>n+p[3],0),10)
    }
  })
}

test('mixed providers conserve output independently and exclude turns outside the range',()=>{
  const a = entry('Claude Code',[4,1]), b = entry('Codex',[3])
  const outside = entry('Codex',[5])
  outside.turns[0].start = range.to
  const entries = [a,b,outside]
  const s = summarize(entries,range,empty)
  assert.deepEqual([s.output.measured,s.output.unallocated,s.output.answer,s.output.work],[8,7,6,1])
  assert.deepEqual(s.parts.slice(0,2).map(p=>p[3]),[8,7])
  assert.deepEqual(periodStats(entries,range,empty).prov.map(({output:o})=>[o.measured,o.unallocated]),[[5,5],[3,2]])
  a.turns[0].usage.output--
  assert.equal(verify([a],[])[0].components.answer,'Disqualified')
  b.turns[0].calls[0].usage.reasoning++
  assert.equal(verify([b],[])[0].components.answer,'Disqualified')
})

test('missing parsed thinking cannot support a measured subset',()=>{
  const e = entry('Claude Code',[3])
  delete e.turns[0].calls[0].thinkingTokens
  const [t] = verify([e],[])[0].turns
  assert.equal(t.measured,null)
  assert.equal(t.components.thinking,'Partial')
  assert.equal(t.unallocated,5)
})
