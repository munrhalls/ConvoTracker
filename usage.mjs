export const IDLE_GAP = 15 * 60_000

// Object.groupBy only exists in browsers from 2024 on.
export function groupBy(list, key) {
  const groups = Object.create(null)
  for (const item of list) (groups[key(item)] ??= []).push(item)
  return groups
}

// Why a turn without a typed prompt ran, as [short reason, detail]. A typed turn has no startedBy.
export function starter({ startedBy }) {
  if (!startedBy) return
  const { kind, detail } = startedBy
  if (kind === 'task_notification') return ['A background task reported back', detail]
  if (kind === 'peer') return ['Another Claude session sent a message', detail]
  if (kind === 'auto_continuation' && detail === 'limit') return ['Claude Code continued after your usage limit reset', '']
  return ['Claude Code started this turn itself', '']
}
export const NO_PROMPT = 'No prompt in the log'

// Status-line commands run asynchronously. Allow one second for the final
// response update, but never assign it across a session or next turn start.
export function attachClaudeQuota(entries, readings) {
  const sessions = groupBy(entries.filter(e => e.provider === 'Claude Code'), e => e.id)
  for (const [id, samples] of Object.entries(groupBy(readings, r => r.session))) {
    if (!sessions[id]) continue
    const turns = sessions[id].flatMap(e => e.turns).sort((a,b) => a.start-b.start)
    let i = -1
    for (const sample of samples) {
      while (turns[i+1]?.start <= sample.time) i++
      if (i < 0) continue
      const turn = turns[i]
      if (sample.time <= turn.end + 1000) turn.readings.push(sample)
    }
  }
}

// Four exclusive costs. Reasoning is a subset of output.
export function sum(items) {
  const result = { carried: 0, write: 0, fresh: 0, output: 0, reasoning: 0, total: 0 }
  for (const item of items) {
    for (const k in result) result[k] += item.usage[k]
  }
  return result
}

export function entriesFor(trace, turns) {
  const entries = []
  for (const turn of turns) {
    turn.usage = sum(turn.calls)
    let entry = entries.at(-1)
    const gap = entry ? turn.start - entry.end : 0
    if (!entry || gap >= IDLE_GAP) {
      entry = { ...trace, start: turn.start, gap, turns: [] }
      entries.push(entry)
    }
    entry.turns.push(turn)
    entry.end = turn.end
  }
  for (const entry of entries) entry.usage = sum(entry.turns)
  return entries
}
