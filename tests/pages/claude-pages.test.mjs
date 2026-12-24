import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { evidenceClaude, facts, howItWorksClaude } from '../../claude-pages.mjs'
import { howItWorks } from '../../how-it-works.mjs'

const example = JSON.parse(readFileSync(new URL('../../claude-example.json',import.meta.url),'utf8'))
const how = await howItWorksClaude(), proof = evidenceClaude()

test('the example totals are the ones Claude Code recorded',()=>{
  const f = facts(), sum = list => list.reduce((a,b)=>a+b,0)
  const turns = example.turns.map(calls=>sum(calls.flatMap(c=>c.usage)))
  assert.deepEqual([f.total,f.turns.map(t=>t.total)],[sum(turns),turns])
  assert.equal(sum(f.gap),sum(example.counter[example.model])-sum(turns))
  assert.equal(f.total,633630)
  assert.deepEqual(f.turns.map(t=>t.total),[167466,185375,198942,81847])
  assert.deepEqual(f.gap,[96,72,40924,78])
  for (const n of ['633,630','587,706','167,466','185,375','198,942','81,847','38,989']) assert.ok(how.includes(n),n)
  for (const n of ['633,630','674,800','41,170','964,652','37,810 + 475 = 38,285']) assert.ok(proof.includes(n),n)
})

test('a lost, repeated or altered call stops both pages',()=>{
  for (const damage of [
    d=>d.turns[1].splice(2,1),
    d=>d.turns[1].splice(2,0,d.turns[1][2]),
    d=>d.turns.at(-1).pop(),
    d=>{ d.turns[2][1].usage[2]++ },
    d=>{ d.turns[2][1].lines++ },
    d=>{ d.requests++ },
    d=>{ d.counter[d.model][2]++ }
  ]) {
    const copy = structuredClone(example)
    damage(copy)
    assert.throws(()=>facts(copy))
  }
})

test('every field link on the Claude page has exactly one target',()=>{
  const links = new Set([...how.matchAll(/href="#([^"]+)"/g)].map(m=>m[1]))
  // Five fields and the part on usage.
  assert.equal(links.size,6)
  for (const id of links) assert.equal(how.split(`id="${id}"`).length,2,id)
})

test('the Claude pages hold no broken values, trace values, IDs or blocked scripts',()=>{
  for (const page of [how,proof]) {
    assert.doesNotMatch(page,/undefined|NaN|\/home\/|toolu_|msg_|58d0f4a2|\son\w+="/)
    assert.doesNotMatch(page,/<script(?! type="module" src="\/(?:how-wedges|estimate)\.mjs"><\/script>)/)
  }
  assert.doesNotMatch(JSON.stringify(example),/[0-9a-f]{8}-|toolu_|msg_|\//)
})

test('the Codex and Claude pages link to each other',async()=>{
  assert.match(await howItWorks(),/href="\/how-it-works\/claude"/)
  assert.match(how,/href="\/how-it-works"/)
})
