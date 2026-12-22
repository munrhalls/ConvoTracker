import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { parseCodex } from '../../codex.mjs'
import { readClaude } from '../../claude.mjs'
import { entriesFor, sum } from '../../usage.mjs'
import { summarize, dayStats } from '../../summary.mjs'
import { verify } from '../../accuracy.mjs'

process.env.TZ = 'Europe/Warsaw'
const empty = {claude:[],codex:[]}
function midnight(from,to) {
  return entriesFor({provider:'Codex',id:'night'}, [from-60000,from,to-60000,to].map((start,i) => {
    const total = [7,11,13,17][i]
    const usage = {fresh:total,carried:0,write:0,output:0,reasoning:0,total}
    return {start,end:start+1000,readings:[],prompt:'prompt '+i,calls:[{usage,tools:[]}]}
  }))
}

for (const [month,date,hours] of [[0,2,24],[2,29,23],[9,25,25]]) {
  test('Day and Summary conserve turn starts across '+hours+' hours', () => {
    const from = +new Date(2026,month,date), to = +new Date(2026,month,date+1)
    assert.equal(to-from,hours*3600000)
    const entries = midnight(from,to)
    const s = summarize(entries,{from,to},empty)
    assert.equal(s.usage.total,24)
    const d = dayStats(entries,from+12345)
    assert.equal(d.usage.total,24)
    assert.deepEqual(d.usage,s.usage)
    assert.equal(d.active,61000)
    assert.equal(d.count,1)
    assert.deepEqual(d.cards.map(c=>c.usage.total),[11,13])
    assert.equal(d.cards[0].entry,entries[0])
    assert.equal(d.cards[0].turns[0],entries[0].turns[1])
    assert.equal(s.providers[0].total,24)
    assert.equal(s.traces[0].usage.total,24)
    assert.equal(s.buckets.reduce((n,b)=>n+b.total,0),24)
    assert.equal(s.parts.reduce((n,p)=>n+p[3],0),24)
  })
}

const fixtures = new URL('./fixtures/', import.meta.url)
const codex = (name='single') => parseCodex(readFileSync(new URL(name+'.jsonl',fixtures),'utf8'))
const claude = (findings=[]) => readClaude(findings,fileURLToPath(new URL('claude/',fixtures)))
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

test('continuation-only day keeps calendar, provider, note and turn identity', async t => {
  const from = +new Date(2026,0,2)
  const entries = midnight(from,from+86400000).slice(0,1)
  const listeners = {}
  const body = {}
  const stub = {scrollTop:0,scrollIntoView(){}}
  globalThis.document = {
    body, defaultView:{location:{hash:''},history:{pushState(){},replaceState(){}},clearTimeout,addEventListener(){}},
    addEventListener(name,fn) { listeners[name]=fn },
    getElementById:()=>stub, querySelector:()=>stub, querySelectorAll:()=>[]
  }
  t.after(()=>{ delete globalThis.document })
  t.mock.method(globalThis,'fetch',async()=>({ok:true,json:async()=>({entries,notes:{},claudeReadings:[]})}))
  await import('../../app.mjs')
  function click(action,value) {
    const el = {dataset:{action,value},hasAttribute:()=>false}
    listeners.click({target:{closest:()=>el}})
    return body.innerHTML
  }
  const day = click('pick',from)
  assert.ok(day.includes('data-note="Codex:night:'+(from-60000)+'"'))
  assert.match(day,/Codex 11 · 100%/)
  assert.match(day,/title="11">11/)
  assert.ok(click('cal').includes('data-action="pick" data-value="'+from+'"'))
  const expanded = click('expand',0)
  assert.match(expanded,/data-action="turn" data-value="1"/)
  assert.doesNotMatch(expanded,/prompt 0/)
  assert.match(click('turn',1),/Turn 2 of 2/)
  assert.match(click('back'),/class="tr h"/)
  click('turn',1)
  click('turn',0)
  assert.match(click('back'),/prompt 0/)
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

test('both providers conserve raw calls through cards, traces, providers and chart', async () => {
  const findings = []
  const entries = [...codex(),...codex('tools'),...await claude(findings)]
  const before = structuredClone(entries)
  const results = verify(entries,findings)
  assert.deepEqual(entries,before)
  assert.ok(results.every(r=>r.arithmetic==='Verified'))
  for (const card of entries) {
    const from = new Date(card.start).setHours(0,0,0,0), to = new Date(from).setHours(24,0,0,0)
    const s = summarize(entries,{from,to},empty)
    const d = dayStats(entries,from)
    const calls = entries.flatMap(e=>e.turns.filter(t=>t.start>=from && t.start<to).flatMap(t=>t.calls))
    const usage = sum(calls)
    assert.deepEqual(d.usage,usage)
    assert.deepEqual(s.usage,usage)
    assert.deepEqual(sum(s.traces),usage)
    assert.equal(s.providers.reduce((n,p)=>n+p.total,0),usage.total)
    assert.equal(s.buckets.reduce((n,b)=>n+b.claude+b.codex,0),usage.total)
    assert.equal(s.parts.reduce((n,p)=>n+p[3],0),usage.total)
  }
})
