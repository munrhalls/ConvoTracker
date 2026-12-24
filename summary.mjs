import { sum } from './usage.mjs'

export const presets = ['Today','Last 2 days','Last 7 days','This week','This month','Last month','Last 6 months']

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
  let unallocated = 0
  for (const item of items) {
    if (item.measured!=null) measured = (measured??0)+item.measured
    unknown += Number(item.measured==null)
    unallocated += item.unallocated
    invalid ||= item.invalid
  }
  return {measured,unknown,unallocated,invalid,answer:0,work:0}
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

// Entry counts and durations use entry starts. Token counts follow turn starts,
// even if an entry crosses the boundary of the period.
export function summarize(entries, range) {
  const inside = inWindow(range), started = entries.filter(e => inside(e.start))
  const turns = entries.flatMap(e => e.turns.filter(t => inside(t.start)))
  const usage = sum(turns)
  return { count:started.length, active:started.reduce((n,e) => n+e.end-e.start,0), usage }
}

// Conversations by the tokens of their turns inside the range, largest first.
export function rankConversations(entries, range) {
  const inside = inWindow(range)
  return entries.map(entry => {
    const turns = entry.turns.filter(t => inside(t.start))
    return { entry, turns, usage:sum(turns) }
  }).filter(r => r.turns.length).sort((a,b) => b.usage.total-a.usage.total)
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
