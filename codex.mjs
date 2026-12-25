import { readFile } from 'node:fs/promises'
import { basename, join, win32 } from 'node:path'
import { codexHome, logFiles, readLog } from './local-files.mjs'
import { codexFields, checkUsage, validId, validCount } from './read-evidence.mjs'
import { isDeepStrictEqual } from 'node:util'
import { entriesFor } from './usage.mjs'
import { parsed } from './file-cache.mjs'
import { codexLog } from './log-codex.mjs'

function usage(u) {
  const carried = u.cached_input_tokens ?? 0
  const write = u.cache_write_input_tokens ?? 0
  const fresh = u.input_tokens - carried - write
  const output = u.output_tokens
  const reasoning = u.reasoning_output_tokens ?? 0
  const total = u.total_tokens
  if (![carried, write, fresh, output, reasoning, total].every(n => Number.isSafeInteger(n) && n >= 0)
      || reasoning > output || carried + write + fresh + output !== total) {
    return null
  }
  return { carried, write, fresh, output, reasoning, total }
}

// Reconstruct provider fields from the buckets the tracker actually displays.
function addCall(counts, cost) {
  counts.input_tokens += cost.fresh + cost.carried + cost.write
  counts.cached_input_tokens += cost.carried
  counts.cache_write_input_tokens += cost.write
  counts.output_tokens += cost.output
  counts.reasoning_output_tokens += cost.reasoning
  counts.total_tokens += cost.total
}

function emptyCounts() {
  return Object.fromEntries(codexFields.map(field => [field,0]))
}

function compareCounters(scope, counts, counter, report) {
  if (counter === undefined) return report('missing-counter', undefined, { scope })
  if (!counter || typeof counter !== 'object' || Array.isArray(counter)) {
    return report('invalid-counter', undefined, { scope })
  }
  for (const field of codexFields) {
    const reported = counter[field]
    const calculated = counts[field]
    if (reported === undefined) report('missing-counter', field, { scope })
    else if (!validCount(reported)) report('invalid-counter', field, { scope })
    else if (reported !== calculated) {
      const kind = field === 'total_tokens' ? 'total' : 'component'
      report(scope+'-'+kind+'-mismatch', field, { scope, calculated, reported })
    }
  }
  for (const field of Object.keys(counter)) {
    if (/token/i.test(field) && !codexFields.includes(field)) report('unknown-token-field', field, { scope })
  }
}

// Quota events have no reliable response link. Keep differences for inspection
// only, never a pass, failure or extra call.
const lastFields = codexFields.filter(k => k !== 'cache_write_input_tokens')
function inspectNeighbor(evidence, last, line) {
  if (evidence?.line !== line-1 || !last) return
  const u = evidence.usage
  if (!lastFields.every(k => validCount(u[k]) && validCount(last[k]))) return
  const differences = {}
  for (const k of lastFields) {
    if (u[k] !== last[k]) differences[k] = last[k]
  }
  if (Object.keys(differences).length) evidence.adjacent = { line, differences }
}

function tool(p) {
  let argument = p.input ?? p.arguments ?? ''
  if (p.arguments) {
    try {
      const a = JSON.parse(p.arguments)
      argument = a.cmd ?? a.command ?? a.path ?? a.pattern ?? a.q ?? ''
    } catch { /* Plain command */ }
  }
  return { name: p.name, argument: String(argument).trim().split('\n')[0].slice(0, 160) }
}

const text = blocks => blocks.filter(b => b.text).map(b => b.text).join('\n')

export function parseCodex(source, findings = [], file) {
  const turns = []
  const trace = { provider: 'Codex' }
  const seen = new Map()
  let turn, tools, thinking, lastTotal = 0
  // Modern logs also emit token_count for quota updates with no new call.
  const hasRecords = /"type"\s*:\s*"token_usage_record"/.test(source)
  const threadCounts = emptyCounts()
  let line, turnCounts
  function report(rule, field, details) {
    findings.push({ provider: trace.provider, trace: trace.id, file, line, rule, field, ...details })
  }
  function call(u, time, record) {
    if (!checkUsage(u, trace.provider, report)) return
    if (!Number.isFinite(time)) return report('invalid-time')
    const cost = usage(u)
    if (!cost) return report('invalid-split')
    const responseId = record?.response_id
    if (record) {
      seen.set(responseId, u)
      for (const field of codexFields) {
        if (!Object.hasOwn(u,field)) report('missing-count',field)
      }
      addCall(turnCounts, cost)
    }
    addCall(threadCounts, cost)
    turn.calls.push({ time, tools, thinking: thinking || cost.reasoning > 0, usage: cost,
      evidence: { line, responseId, usage: u,
        turn: record?.turn_token_usage, thread: record?.thread_token_usage } })
    tools = []
    thinking = false
  }
  const lines = source.split('\n')
  for (const [i, raw] of lines.entries()) {
    line = i+1
    if (!raw.trim()) continue
    let row
    try { row = JSON.parse(raw) }
    catch {
      report(i === lines.length - 1 ? 'incomplete-line' : 'invalid-json')
      continue
    }
    if (!row?.payload) {
      report('invalid-record')
      continue
    }
    const { type, payload: p } = row
    const time = Date.parse(row.timestamp)
    if (type === 'session_meta') {
      // The log of a subagent also holds its parent's record, after its own.
      if (trace.id) {
        trace.forkedFrom = p.id
        continue
      }
      if (!validId(p.id)) report('missing-trace-id')
      trace.id = p.id
      trace.project = win32.basename(p.cwd || '')
      if (p.originator === 'codex_exec') trace.scripted = true
      continue
    }
    if (type === 'event_msg' && p.type === 'task_started') {
      if (!validId(p.turn_id) || !Number.isFinite(time)) {
        report(!validId(p.turn_id) ? 'missing-turn-id' : 'invalid-time')
        turn = null
        continue
      }
      turn = { id: p.turn_id, start: time, end: time, prompt: '', result: '', calls: [], readings: [] }
      turnCounts = emptyCounts()
      turns.push(turn)
      tools = []
      thinking = false
    }
    if (type === 'token_usage_record') {
      if (!turn || !validId(p.turn_id) || p.turn_id !== turn.id) {
        report('orphan-usage')
        continue
      }
      if (!validId(p.response_id)) report('missing-id')
      else if (seen.has(p.response_id)) {
        report(isDeepStrictEqual(seen.get(p.response_id),p.usage) ? 'duplicate-id' : 'conflicting-id')
      } else call(p.usage, time, p)
      compareCounters('thread', threadCounts, p.thread_token_usage, report)
      compareCounters('turn', turnCounts, p.turn_token_usage, report)
      if (Number.isFinite(time)) turn.end = time
      continue
    }
    if (Object.hasOwn(p,'usage')) report('unmatched-usage')
    if (!turn) {
      if (!hasRecords && p.type === 'token_count' && p.info?.last_token_usage) report('orphan-usage')
      continue
    }
    if (Number.isFinite(time)) turn.end = time
    else report('invalid-time')
    if (type === 'compacted') {
      // The preceding usage record already includes the compaction cost.
      // Some tasks continue into a normal prompt, others end here.
      if (turn.calls.length) turn.calls.at(-1).compaction = true
    } else if (type === 'turn_context') {
      turn.model = p.model
      turn.effort = p.effort
    } else if (type === 'response_item') {
      if (p.type === 'message' && p.role === 'assistant' && p.phase !== 'commentary') turn.result = text(p.content)
      if (p.type === 'agent_message' && !turn.prompt && !turn.calls.length) turn.prompt = text(p.content)
      if (p.type === 'reasoning') thinking = true
      if (p.type === 'function_call' || p.type === 'custom_tool_call') tools.push(tool(p))
    } else if (type === 'event_msg') {
      if (p.type === 'item_completed' && p.item.type === 'UserMessage' && !turn.prompt) {
        turn.prompt = text(p.item.content)
        turn.promptTime = time
        if (!turn.calls.length) turn.start = time
      }
      if (p.type === 'token_count') {
        if (hasRecords) inspectNeighbor(turn.calls.at(-1)?.evidence, p.info?.last_token_usage, line)
        const total = p.info?.total_token_usage?.total_tokens
        if (!hasRecords && p.info) {
          if (!validCount(total) || total < lastTotal) report('invalid-counter')
          else if (total > lastTotal) {
            report('legacy-counter')
            call(p.info.last_token_usage, time)
            if (threadCounts.total_tokens !== total) report('thread-total-mismatch')
          }
        }
        if (validCount(total)) lastTotal = total
        const q = p.rate_limits
        if (q && (!q.limit_id || q.limit_id === 'codex')) {
          const reading = { time }
          for (const k of ['primary', 'secondary']) {
            const v = q[k]
            if (v?.window_minutes === (k === 'primary' ? 300 : 10080) && Number.isFinite(v.used_percent)) {
              reading[k] = { used: v.used_percent, reset: v.resets_at * 1000 }
            }
          }
          turn.readings.push(reading)
        }
      }
      if (p.type === 'task_complete' || p.type === 'turn_aborted') {
        if (p.type === 'turn_aborted') turn.aborted = true
        if (p.last_agent_message) turn.result = p.last_agent_message
        turn = null
      }
    }
  }
  trace.title = turns.find(t => t.prompt)?.prompt.trim().split('\n')[0].slice(0, 90) || trace.id
  return entriesFor(trace, turns.filter(t => t.prompt || t.calls.length || t.result))
}

// `logs` receives what the second reader found, for accuracy.mjs.
export async function readCodex(findings = [], logs = []) {
  const root = join(codexHome(), 'sessions')
  const entries = []
  for (const path of await logFiles(root, 'Codex', findings)) {
    if (!/^rollout-.*\.jsonl$/.test(basename(path))) continue
    try {
      const file = join(root, path)
      const log = await readLog(() => parsed(file, async found => {
        const text = String(await readFile(file))
        return { entries: parseCodex(text, found, basename(path)), log: codexLog(text) }
      }), 'Codex', basename(path, '.jsonl'), findings)
      if (!log) continue
      entries.push(...log.value.entries)
      logs.push({ provider: 'Codex', ...log.value.log })
      findings.push(...log.findings)
    } catch (error) {
      throw new Error('Could not read ' + basename(path), { cause: error })
    }
  }
  return entries.sort((a, b) => b.start - a.start)
}
