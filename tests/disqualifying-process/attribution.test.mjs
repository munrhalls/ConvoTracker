import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { parseCodex } from '../../codex.mjs'
import { verify } from '../../accuracy.mjs'
import { entriesFor } from '../../usage.mjs'
import { periodStats, summarize } from '../../summary.mjs'

test('commentary and an aborted result cannot establish an answer count',()=>{
  const rows = readFileSync(new URL('fixtures/single.jsonl',import.meta.url),'utf8').trim().split('\n').map(JSON.parse)
  const message = phase => ({type:'response_item',timestamp:rows[1].timestamp,
    payload:{type:'message',role:'assistant',phase,content:[{text:'redacted'}]}})
  for (const aborted of [false,true]) {
    if (aborted) rows.at(-1).payload.type = 'turn_aborted'
    const events = [...rows.slice(0,2),message('commentary'),message('final_answer'),...rows.slice(2)]
    const entries = parseCodex(events.map(e=>JSON.stringify(e)).join('\n'))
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

const range = {from:0,to:10}, readings = {claude:[],codex:[]}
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
    const [p] = periodStats([e],range,readings).prov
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
      const s = summarize([e],range,readings)
      assert.equal(s.parts.reduce((n,p)=>n+p[3],0),10)
    }
  })
}

test('mixed providers conserve output independently and exclude turns outside the range',()=>{
  const a = entry('Claude Code',[4,1]), b = entry('Codex',[3])
  const outside = entry('Codex',[5])
  outside.turns[0].start = range.to
  const entries = [a,b,outside]
  const s = summarize(entries,range,readings)
  assert.deepEqual([s.output.measured,s.output.unallocated,s.output.answer,s.output.work],[8,7,6,1])
  assert.deepEqual(s.parts.slice(0,2).map(p=>p[3]),[8,7])
  assert.deepEqual(periodStats(entries,range,readings).prov.map(({output:o})=>[o.measured,o.unallocated]),[[5,5],[3,2]])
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
