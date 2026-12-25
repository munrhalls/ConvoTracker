// What the check found, in the words of the screens. accuracy.mjs does the checking.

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
  'output-overlap':'The log reports more thinking than output.'
}
export const reason = rule => REASONS[rule] ?? (/^(source|turn|entry|period)-(total|component|sum)$/.test(rule) ? 'A number differs from the log.'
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
