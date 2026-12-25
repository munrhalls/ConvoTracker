export const IDLE_GAP = 15 * 60_000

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
