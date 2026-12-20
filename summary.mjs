import { sum } from './usage.mjs'

const hour = 3600000
export const presets = ['1 h','3 h','6 h','12 h','Today','This week','This month','All time']

// All ranges include their first millisecond and exclude their upper boundary.
export function resolveWindow(preset, entries, now = Date.now()) {
  const d = new Date(now)
  d.setHours(0,0,0,0)
  let from = +d
  if (preset.endsWith(' h')) from = now - parseInt(preset,10)*hour
  if (preset === 'This week') from = d.setDate(d.getDate() - (d.getDay()+6)%7)
  if (preset === 'This month') from = d.setDate(1)
  if (preset === 'All time') from = entries.reduce((min,e) => Math.min(min,e.start),now)
  return { from, to: now+1 }
}

function timeline({from,to}, turns) {
  const span = to-from
  const unit = span < 3*hour ? '10 minutes' : span <= 48*hour ? 'hour' : 'day'
  const step = unit === 'hour' ? hour : hour/6
  const daily = unit === 'day'
  const floor = time => daily ? new Date(time).setHours(0,0,0,0) : Math.floor(time/step)*step
  const buckets = new Map()
  for (let time = floor(from); time < to;) {
    const next = daily ? new Date(time).setHours(24,0,0,0) : time+step
    buckets.set(time, { from: Math.max(time,from), to: Math.min(next,to), claude:0, codex:0, total:0 })
    time = next
  }
  for (const {entry,turn} of turns) {
    const b = buckets.get(floor(turn.start))
    b[entry.provider === 'Codex' ? 'codex' : 'claude'] += turn.usage.total
    b.total += turn.usage.total
  }
  return { unit, buckets: [...buckets.values()] }
}

function answerTokens(entry,turn) {
  const last = turn.calls.at(-1)
  if (!turn.result || !last || last.tools.length || last.compaction) return 0
  if (entry.provider === 'Codex') return last.usage.output - last.usage.reasoning
  // Incomplete Claude responses with unmeasured thinking stay in work.
  if (last.thinking && last.thinkingTokens == null) return 0
  return last.usage.output - (last.thinkingTokens ?? 0)
}

export function summarize(entries, range, readings) {
  const inside = time => time >= range.from && time < range.to
  const traces = new Map(), turns = []
  let active = 0, count = 0, tools = 0, answer = 0
  // Entry counts and durations use entry starts. Token and tool counts
  // follow turn starts, even if an entry crosses the window boundary.
  entries.forEach((entry,entryIndex) => {
    const key = entry.provider + ':' + entry.id
    const trace = traces.get(key) ?? { entry, count:0, active:0, turns:[] }
    if (inside(entry.start)) {
      count++
      trace.count++
      active += entry.end - entry.start
      trace.active += entry.end - entry.start
    }
    entry.turns.forEach((turn,index) => {
      if (!inside(turn.start)) return
      answer += answerTokens(entry,turn)
      for (const call of turn.calls) tools += call.tools.length
      turns.push({entry,entryIndex,turn,index,usage:turn.usage})
      trace.turns.push(turn)
    })
    if (trace.count || trace.turns.length) traces.set(key,trace)
  })
  const usage = sum(turns)
  const parts = [
    ['Accumulated context','earlier turns, re-read on every call','rd',usage.carried],
    ['New context','prompts and tool results, cached','wr',usage.write],
    ['Fresh input','input that was not cached','in',usage.fresh],
    ['Output as work','thinking and tool calls','out',usage.output-usage.reasoning-answer],
    ['Output as answer','final text of each turn','out',answer],
    ['Reasoning','Codex reasoning tokens','rs',usage.reasoning]
  ].sort((a,b) => b[3]-a[3])
  const providers = []
  for (const [color,provider] of [['claude','Claude Code'],['codex','Codex']]) {
    const peaks = {}
    for (const r of readings[color]) {
      if (!inside(r.time)) continue
      for (const k of ['primary','secondary']) {
        if (r[k]) peaks[k] = Math.max(peaks[k] ?? 0, r[k].used)
      }
    }
    const group = turns.filter(t => t.entry.provider === provider)
    if (group.length || Object.keys(peaks).length) providers.push({color,peaks,total:sum(group).total})
  }
  for (const trace of traces.values()) trace.usage = sum(trace.turns)
  const byCost = (a,b) => b.usage.total-a.usage.total
  return { count, active, tools, usage, providers, parts, ...timeline(range,turns),
    traces:[...traces.values()].sort(byCost), turns:turns.sort(byCost) }
}
