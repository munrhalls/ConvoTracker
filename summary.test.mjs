import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readClaude } from './claude.mjs'
import { readClaudeQuota } from './claude-quota.mjs'
import { readCodex } from './codex.mjs'
import { presets, resolveWindow, summarize } from './summary.mjs'

const total = (list, get) => list.reduce((n,row) => n+get(row),0)
const hour = 3600000

test('Summary totals, rankings and chart selections match local calls', async t => {
  const [claude,codex,samples] = await Promise.all([readClaude(),readCodex(),readClaudeQuota()])
  const entries = [...claude,...codex]
  const turns = entries.flatMap(e => e.turns)
  const readings = {claude:samples,codex:codex.flatMap(e => e.turns.flatMap(t => t.readings))}
  const now = Date.now()
  const date = new Date(now)
  const midnight = new Date(date.getFullYear(),date.getMonth(),date.getDate())
  const monday = new Date(midnight)
  while (monday.getDay() !== 1) monday.setDate(monday.getDate()-1)
  const starts = [now-hour,now-3*hour,now-6*hour,now-12*hour,+midnight,+monday,
    +new Date(date.getFullYear(),date.getMonth(),1), Math.min(...entries.map(e=>e.start))]
  assert.equal(presets.length,starts.length)
  for (const [i,preset] of presets.entries()) {
    const range = resolveWindow(preset,entries,now)
    assert.equal(range.from, starts[i], preset)
    const s = summarize(entries,range,readings)
    const inside = item => item.start>=starts[i] && item.start<=now
    const included = entries.filter(inside)
    const selected = turns.filter(inside)
    const calls = selected.flatMap(t=>t.calls)
    const expected = total(calls,c=>c.usage.total)
    assert.equal(s.count,included.length)
    assert.equal(s.active,total(included,e=>e.end-e.start))
    assert.equal(s.tools,total(calls,c=>c.tools.length))
    assert.equal(s.turns.length,selected.length)
    assert.equal(s.usage.total,expected)
    assert.equal(total(s.providers,p=>p.total),expected)
    assert.equal(total(s.parts,p=>p[3]),expected)
    assert.ok(s.parts.every((p,j)=>p[3]>=0 && (!j || p[3]<=s.parts[j-1][3])))
    const answers = selected.filter(t=>t.result).map(t=>t.calls.at(-1)).filter(Boolean)
    const answerTotal = total(answers,c=>{
      if (c.compaction || c.tools.length || (c.id && c.thinking && c.thinkingTokens==null)) return 0
      return c.usage.output - c.usage.reasoning - (c.thinkingTokens ?? 0)
    })
    assert.equal(s.parts.find(p=>p[0]==='Output as answer')[3],answerTotal)
    assert.equal(s.parts.find(p=>p[0]==='Reasoning')[3],total(calls,c=>c.usage.reasoning))
    assert.equal(total(s.traces,r=>r.usage.total),expected)
    assert.equal(total(s.buckets,b=>b.total),expected)
    assert.equal(total(s.traces,r=>r.count),included.length)
    for (const list of [s.traces,s.turns]) {
      assert.ok(list.every((r,j)=>!j || r.usage.total<=list[j-1].usage.total))
    }
    for (const p of s.providers) {
      const source = p.color==='claude' ? claude : codex
      assert.equal(p.total,total(source.flatMap(e=>e.turns).filter(inside),turn=>turn.usage.total))
      const samples = readings[p.color].filter(r=>r.time>=starts[i] && r.time<=now)
      for (const k of ['primary','secondary']) {
        const used = samples.filter(r=>r[k]).map(r=>r[k].used)
        assert.equal(p.peaks[k], used.length ? Math.max(...used) : undefined)
      }
    }
    for (const b of s.buckets) {
      assert.equal(b.claude+b.codex,b.total)
      assert.equal(summarize(entries,b,readings).usage.total,b.total)
    }
    if (i<4) assert.equal(s.unit,i===0?'10 minutes':'hour')
    if (preset==='All time') {
      assert.equal(expected,total(included,e=>e.usage.total))
      for (const row of s.traces) {
        const group = included.filter(e=>e.provider===row.entry.provider && e.id===row.entry.id)
        assert.equal(row.count,group.length)
        assert.equal(row.usage.total,total(group,e=>e.usage.total))
      }
      t.diagnostic(JSON.stringify({entries:s.count,turns:s.turns.length,tokens:expected}))
    }
  }

  // Put the lower boundary exactly on an observed turn inside a longer entry.
  const entry = entries.find(e=>e.turns.length>1 && e.turns[1].start>e.start)
  const start = entry.turns[1].start
  for (const [span,unit] of [[3*hour-1,'10 minutes'],[3*hour,'hour'],[48*hour,'hour'],[48*hour+1,'day']]) {
    const s = summarize(entries,{from:start,to:start+span},readings)
    assert.equal(s.unit,unit)
    assert.ok(s.turns.some(r=>r.turn===entry.turns[1]))
    assert.ok(!s.turns.some(r=>r.turn===entry.turns[0]))
  }
})
