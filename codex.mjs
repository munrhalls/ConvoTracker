import { readdir, readFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { homedir } from 'node:os'
import { entriesFor } from './usage.mjs'

function usage(u) {
  const carried = u.cached_input_tokens ?? 0
  const write = u.cache_write_input_tokens ?? 0
  const fresh = u.input_tokens - carried - write
  const output = u.output_tokens
  const reasoning = u.reasoning_output_tokens ?? 0
  const total = u.total_tokens
  if (![carried, write, fresh, output, reasoning, total].every(n => Number.isSafeInteger(n) && n >= 0)
      || reasoning > output || carried + write + fresh + output !== total) {
    throw new Error('Invalid Codex token split')
  }
  return { carried, write, fresh, output, reasoning, total }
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

export function parseCodex(source) {
  const turns = []
  const trace = { provider: 'Codex' }
  const seen = new Set()
  let turn, tools, thinking, lastTotal = 0
  // Modern logs also emit token_count for quota updates with no new call.
  const hasRecords = /"type"\s*:\s*"token_usage_record"/.test(source)
  function call(u, time) {
    const cost = usage(u)
    turn.calls.push({ time, tools, thinking: thinking || cost.reasoning > 0, usage: cost })
    tools = []
    thinking = false
  }
  const lines = source.split('\n')
  for (const [i, line] of lines.entries()) {
    if (!line.trim()) continue
    let row
    try { row = JSON.parse(line) }
    catch (error) {
      if (i === lines.length - 1) break // snapshot taken while the CLI was writing
      throw error
    }
    const { type, payload: p } = row
    const time = Date.parse(row.timestamp)
    if (type === 'session_meta') {
      trace.id = p.id
      trace.project = basename(p.cwd || '')
      continue
    }
    if (type === 'event_msg' && p.type === 'task_started') {
      turn = { id: p.turn_id, start: time, end: time, prompt: '', result: '', calls: [], readings: [] }
      turns.push(turn)
      tools = []
      thinking = false
    }
    if (!turn) continue
    turn.end = time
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
    } else if (type === 'token_usage_record') {
      if (p.response_id && seen.has(p.response_id)) continue
      seen.add(p.response_id)
      call(p.usage, time)
    } else if (type === 'event_msg') {
      if (p.type === 'item_completed' && p.item.type === 'UserMessage' && !turn.prompt) {
        turn.prompt = text(p.item.content)
        turn.promptTime = time
        if (!turn.calls.length) turn.start = time
      }
      if (p.type === 'token_count') {
        const total = p.info?.total_token_usage?.total_tokens
        if (!hasRecords && total > lastTotal) call(p.info.last_token_usage, time)
        if (total != null) lastTotal = total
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
        if (p.last_agent_message) turn.result = p.last_agent_message
        turn = null
      }
    }
  }
  trace.title = turns.find(t => t.prompt)?.prompt.trim().split('\n')[0].slice(0, 90) || trace.id
  return entriesFor(trace, turns.filter(t => t.prompt || t.calls.length || t.result))
}

export async function readCodex() {
  const root = join(homedir(), '.codex', 'sessions')
  const entries = []
  for (const path of await readdir(root, { recursive: true })) {
    if (!/^rollout-.*\.jsonl$/.test(basename(path))) continue
    try {
      entries.push(...parseCodex(await readFile(join(root, path), 'utf8')))
    } catch (error) {
      throw new Error('Could not read ' + basename(path), { cause: error })
    }
  }
  return entries.sort((a, b) => b.start - a.start)
}
