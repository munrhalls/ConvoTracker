import { sum } from './usage.mjs'

const hour = 3600000
export const presets = ['Today','Last 2 days','Last 7 days','This week','Last month','Last 6 months']

// All ranges include their first millisecond and exclude their upper boundary.
export function resolveWindow(preset, entries, now = Date.now()) {
  const d = new Date(now)
  d.setHours(0,0,0,0)
  const daysBefore = n => new Date(d).setDate(d.getDate()-n)
  let from = +d, to = now+1
  if (preset === 'Last 2 days') from = daysBefore(1)
  if (preset === 'Last 7 days') from = daysBefore(6)
  if (preset === 'This week') from = daysBefore((d.getDay()+6)%7)
  if (preset === 'This month') from = new Date(d).setDate(1)
  if (preset === 'Last month') {
    from = new Date(d.getFullYear(), d.getMonth()-1, 1).getTime()
    to = new Date(d.getFullYear(), d.getMonth(), 1).getTime()
  }
  if (preset === 'Last 6 months') {
    const m = new Date(d)
    m.setMonth(m.getMonth()-6)
    from = +m
  }
  return { from, to }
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

// Keep the full entry for notes and navigation, even on a continuation day.
function inWindow({from,to}) {
  return time => time >= from && time < to
}

export function dayStats(entries,time) {
  const from = new Date(time).setHours(0,0,0,0)
  const to = new Date(time).setHours(24,0,0,0)
  const inside = inWindow({from,to})
  const cards = []
  let active = 0, count = 0
  for (const entry of entries) {
    if (inside(entry.start)) {
      count++
      active += entry.end-entry.start
    }
    const turns = entry.turns.filter(t => inside(t.start))
    if (turns.length) cards.push({entry, turns, provider:entry.provider, usage:sum(turns),
      start:turns[0].start, end:turns.at(-1).end})
  }
  return {cards, count, active, usage:sum(cards)}
}

// A normalized zero may be a reader default. Require the original detail.
export function callOutput(provider,call) {
  const codex = provider==='Codex'
  const raw = call.evidence?.usage
  const n = codex ? raw?.reasoning_output_tokens : raw?.output_tokens_details?.thinking_tokens
  const parsed = codex ? call.usage.reasoning : call.thinkingTokens
  const output = call.usage.output
  const invalid = n != null && (!Number.isSafeInteger(n) || n<0 || n>output || (parsed!=null && n!==parsed))
  const measured = invalid || n==null || parsed==null ? null : n
  return {measured,unallocated:output-(measured??0),invalid}
}

function aggregateOutput(items) {
  let measured = null, unknown = 0, invalid = false
  let unallocated = 0, answer = 0, work = 0
  for (const item of items) {
    if (item.measured!=null) measured = (measured??0)+item.measured
    unknown += item.unknown ?? Number(item.measured==null)
    unallocated += item.unallocated
    invalid ||= item.invalid
    answer += item.answer ?? 0
    work += item.work ?? 0
  }
  return {measured,unknown,unallocated,invalid,answer,work}
}

export function outputParts(entry,turn) {
  const calls = turn.calls.map(c=>callOutput(entry.provider,c))
  const split = aggregateOutput(calls)
  const last = turn.calls.at(-1)
  if ((split.measured??0)+split.unallocated !== turn.usage.output) {
    split.invalid = true
    split.measured = null
    split.unallocated = turn.usage.output
  }
  if (!split.invalid) {
    if (turn.result && !turn.aborted && last && !last.tools.length && !last.compaction && calls.at(-1).measured!=null) {
      split.answer = calls.at(-1).unallocated
    }
    split.work = split.unallocated-split.answer
  }
  return split
}

export function summarize(entries, range, readings) {
  const inside = inWindow(range)
  const traces = new Map(), turns = []
  let active = 0, count = 0, tools = 0
  const splits = []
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
      splits.push(outputParts(entry,turn))
      for (const call of turn.calls) tools += call.tools.length
      turns.push({entry,entryIndex,turn,index,usage:turn.usage})
      trace.turns.push(turn)
    })
    if (trace.count || trace.turns.length) traces.set(key,trace)
  })
  const usage = sum(turns)
  const output = aggregateOutput(splits)
  const parts = [
    ['Accumulated context','earlier turns, re-read on every call','rd',usage.carried],
    ['New context','prompts and tool results, cached','wr',usage.write],
    ['Fresh input','input that was not cached','in',usage.fresh],
    ['Reported thinking or reasoning','included in output','rs',output.measured??0],
    ['Unallocated output','purpose unknown','out',output.unallocated]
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
  return { count, active, tools, usage, providers, parts, output, ...timeline(range,turns),
    traces:[...traces.values()].sort(byCost), turns:turns.sort(byCost) }
}

export function periodStats(entries, range, readings) {
  const all = summarize(entries, range, readings)
  const pk = c => all.providers.find(x => x.color === c)?.peaks.secondary ?? null
  return {
    total: all.usage.total,
    count: all.count,
    active: all.active,
    tools: all.tools,
    turns: all.turns.filter(t => !t.turn.continued).length,
    quota: { 'Claude Code': pk('claude'), Codex: pk('codex') },
    prov: ['Claude Code','Codex']
      .map(p => {
        const {usage,output} = summarize(entries.filter(e => e.provider === p), range, readings)
        return {p,u:usage,output}
      })
      .filter(x => x.u.total > 0),
  }
}

// Each earlier period stops at the same point as the running one. Periods that
// begin before the first log are left out: a missing log is not a quiet day.
export function trend(entries, preset, range, readings) {
  const running = ['Today','This week','This month'].includes(preset)
  if (running && range.to-range.from < hour) return { early:true }
  const total = summarize(entries, range, readings).usage.total
  const back = (time,days) => { const d = new Date(time); return d.setDate(d.getDate()-days) }
  const span = range.to-range.from
  let bases, unit, note, whole
  if (preset === 'Today' || preset === 'This week') {
    const [step,most,name] = preset === 'Today' ? [1,7,'day'] : [7,4,'week']
    const first = new Date(entries.reduce((n,e) => Math.min(n,e.start),Infinity)).setHours(0,0,0,0)
    bases = Array.from({length:most},(_,i) => [back(range.from,step*(i+1)),back(range.to,step*(i+1))]).filter(([from]) => from >= first)
    whole = bases.map(([from]) => [from,back(from,-step)])
    unit = 'your usual by '+new Date(range.to).toLocaleTimeString('en-GB',{...(step===7 && {weekday:'short'}),hour:'2-digit',minute:'2-digit'})
    note = `avg of previous ${bases.length} ${name}${bases.length===1 ? '' : 's'} by this ${step===1 ? 'time' : 'point'}:`
  } else if (preset === 'This month') {
    const f = new Date(range.from), to = new Date(range.to)
    const first = new Date(entries.reduce((n,e) => Math.min(n,e.start),Infinity)).setHours(0,0,0,0)
    const base = [f.setMonth(f.getMonth()-1), Math.min(to.setMonth(to.getMonth()-1),range.from)]
    bases = base[0] >= first ? [base] : []
    const last = new Date(base[1]-1).getDate()
    unit = 'last month, same days'
    note = `${last===1 ? '1' : '1–'+last} of last month:`
  } else {
    const units = {
      'Last 2 days': 'the 2 days before',
      'Last 7 days': 'the 7 days before',
      'Last month': 'the month before',
      'Last 6 months': 'the 6 months before',
    }
    bases = [[range.from-span, range.from]]
    unit = units[preset] ?? 'the span before'
    note = 'previous span:'
  }
  const mean = list => list.reduce((n,[from,to]) => n+summarize(entries,{from,to},readings).usage.total,0)/list.length
  const avg = mean(bases)
  // Against almost nothing, normal use looks like an alarm.
  if (whole && avg < mean(whole)/20) return { early:true }
  return avg > 0 ? { ratio: total/avg, avg, unit, note } : null
}

// Conversations by the tokens of their turns inside the range, largest first.
export function rankConversations(entries, range) {
  const inside = inWindow(range)
  return entries.map(entry => {
    const turns = entry.turns.filter(t => inside(t.start))
    return { entry, turns, usage:sum(turns) }
  }).filter(r => r.usage.total > 0).sort((a,b) => b.usage.total-a.usage.total)
}

// Failed checks that touch these turns. A failure that belongs to no turn, such
// as a damaged log line, can affect any of them, so every conversation shows it.
export function failedChecks(result, entryIndex, turns) {
  if (!result) return []
  const failed = list => list.filter(i => i.grade === 'Disqualified')
  const key = i => [i.rule,i.field,i.line].join()
  const placed = new Set(result.turns.flatMap(t => failed(t.issues).map(key)))
  return [...result.turns.filter(t => t.entryIndex === entryIndex && (!turns || turns.includes(t.index))).flatMap(t => failed(t.issues)),
    ...failed(result.issues).filter(i => i.entryIndex === undefined ? !placed.has(key(i)) : i.entryIndex === entryIndex)]
}

// What the check of one conversation found: numbers compared per stage, wrong ones, and
// numbers with nothing in the log to compare them with.
export function checkResult(result, entryIndex) {
  const stages = result?.compared?.[entryIndex]
  if (!stages) return null
  const missing = result.turns.filter(t => t.entryIndex === entryIndex).flatMap(t => t.issues)
    .filter(i => i.grade === 'Partial' && (i.rule === 'missing-source' || i.rule === 'source-component'))
  return { stages, compared:Object.values(stages).reduce((a,b) => a+b,0), wrong:failedChecks(result,entryIndex), missing:missing.length, source:!missing.some(i => i.rule === 'missing-source') }
}

// Shown words only. Code and logs keep the original values.
const REASONS = {
  'call-count':'An AI call of the log is missing here, or counted twice.',
  'wrong-session':'An AI call is counted in the wrong session.',
  'wrong-turn':'An AI call is in the wrong turn.',
  'wrong-conversation':'A turn is in the wrong conversation.',
  'turn-time':'A turn has another start or end in the log.',
  'entry-time':'The conversation has another start or end in the log.',
  'tool-count':'The number of AI tool calls differs from the log.',
  'page':'A number on this page differs from the log.',
  'invalid-json':'A line of the log is damaged and cannot be read.',
  'unreadable-folder':'The log folder could not be opened. It may not be yours to read.',
  'unreadable-log':'The log file could not be opened. It may be in use, too large, or not yours to read.',
  'invalid-record':'A record in the log is damaged and cannot be read.',
  'orphan-usage':'The log has token use with no prompt before it.',
  'unmatched-usage':'The log has token use that belongs to no AI call.',
  'duplicate-id':'The log lists the same AI call twice.',
  'conflicting-id':'The log lists the same AI call twice, with different numbers.',
  'missing-observed-call':'An AI call that was here before is gone from the log.',
  'output-overlap':'The log reports more thinking than output.',
  'invalid-output-allocation':'The log reports thinking that does not fit its output.'
}
export const reason = rule => REASONS[rule] ?? (/^(source|turn|entry|day|summary)-(total|component|sum)$/.test(rule) ? 'A number differs from the log.'
  : /mismatch|counter/.test(rule) ? 'The token counts do not add up.' : 'The log has a record that does not fit.')

// The two values of a wrong number, in words. Times are kept in milliseconds.
export function issueValues({ field, actual, expected }) {
  const show = n => typeof n !== 'number' ? String(n ?? 'not given')
    : field === 'start' || field === 'end' ? dayText(n)+' '+new Date(n).toTimeString().slice(0,8) : n.toLocaleString('en-US')
  return [show(actual),show(expected)]
}

// Local calendar date, as used in addresses.
export function dayText(time) {
  const d = new Date(time)
  return [d.getFullYear(),d.getMonth()+1,d.getDate()].map(n => String(n).padStart(2,'0')).join('-')
}
