import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readClaude } from './claude.mjs'
import { readClaudeQuota } from './claude-quota.mjs'
import { readCodex } from './codex.mjs'
import { presets, resolveWindow, summarize, trend } from './summary.mjs'

const total = (list, get) => list.reduce((n,row) => n+get(row),0)
const hour = 3600000
const now = new Date(2026,11,20,15,30).getTime()

test('Summary totals, rankings and chart selections match local calls', async () => {
  const [claude,codex,samples] = await Promise.all([readClaude(),readCodex(),readClaudeQuota()])
  const entries = [...claude,...codex]
  const turns = entries.flatMap(e => e.turns)
  const readings = {claude:samples,codex:codex.flatMap(e => e.turns.flatMap(t => t.readings))}
  // Starts for Today, Last 2 days, Last 7 days, This week, Last month, Last 6 months at now = 2026-12-20 15:30 local.
  const starts = [
    +new Date(2026,11,20),
    +new Date(2026,11,19),
    +new Date(2026,11,14),
    +new Date(2026,11,14),
    +new Date(2026,10,1),
    +new Date(2026,5,20),
  ]
  const units = ['hour','hour','day','day','day','day']
  assert.equal(presets.length,starts.length)
  for (const [i,preset] of presets.entries()) {
    const range = resolveWindow(preset,entries,now)
    assert.equal(range.from, starts[i], preset)
    const s = summarize(entries,range,readings)
    const end = preset === 'Last month' ? +new Date(2026,11,1) : now+1
    assert.equal(range.to, end, preset)
    const inside = item => item.start>=starts[i] && item.start<end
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
    const answers = selected.filter(t=>t.result && !t.aborted).map(t=>t.calls.at(-1)).filter(Boolean)
    const detail = c=>c.id ? c.thinkingTokens : c.evidence.usage.reasoning_output_tokens
    const answerTotal = total(answers,c=>{
      if (c.compaction || c.tools.length || detail(c)==null) return 0
      return c.usage.output-detail(c)
    })
    assert.equal(s.output.answer,answerTotal)
    assert.equal(s.output.measured??0,total(calls,c=>detail(c)??0))
    assert.equal(s.output.work+s.output.answer,s.output.unallocated)
    assert.equal(s.output.unallocated+(s.output.measured??0),s.usage.output)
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
    assert.equal(s.unit,units[i])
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

test('Last month resolves to the previous calendar month', () => {
  const range = resolveWindow('Last month',[],now)
  assert.equal(range.from,new Date(2026,10,1).getTime())
  assert.equal(range.to,new Date(2026,11,1).getTime())
})

test('trend returns null when there is no earlier data', () => {
  const range = resolveWindow('Today',[],now)
  assert.equal(trend([],'Today',range,{claude:[],codex:[]}),null)
})
