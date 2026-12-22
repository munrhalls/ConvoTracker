import { readdir, readFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { homedir } from 'node:os'
import { claudeFields, checkUsage, validId, validCount } from './read-evidence.mjs'
import { isDeepStrictEqual } from 'node:util'
import { entriesFor, IDLE_GAP } from './usage.mjs'
import { parsed } from './file-cache.mjs'

const root = join(homedir(), '.claude', 'projects')

function usage(u) {
  const carried = u.cache_read_input_tokens ?? 0
  const write = u.cache_creation_input_tokens ?? 0
  const fresh = u.input_tokens
  const output = u.output_tokens
  return { carried, write, fresh, output, reasoning: 0, total: carried + write + fresh + output }
}

// Check once per accepted message. Fragments retain their original line numbers.
function checkComponents(u, flag) {
  const iteration = Array.isArray(u.iterations) && u.iterations.length === 1 && u.iterations[0]
  if (iteration?.type === 'message' && claudeFields.every(k => validCount(u[k]) && validCount(iteration[k]))) {
    for (const k of claudeFields) {
      if (u[k] !== iteration[k]) flag('iteration-component-mismatch',k)
    }
  }

  const writes = u.cache_creation_input_tokens
  if (u.cache_read_input_tokens === undefined) flag('missing-count','cache_read_input_tokens')
  if (writes === undefined) flag('missing-count','cache_creation_input_tokens')
  if (!u.cache_creation) {
    flag('missing-count','cache_creation')
  } else {
    const { ephemeral_1h_input_tokens: hour, ephemeral_5m_input_tokens: short } = u.cache_creation
    if (hour === undefined) flag('missing-count','cache_creation.ephemeral_1h_input_tokens')
    if (short === undefined) flag('missing-count','cache_creation.ephemeral_5m_input_tokens')
    const known = (hour ?? 0) + (short ?? 0)
    const complete = hour !== undefined && short !== undefined
    if (writes !== undefined && (known > writes || (complete && known < writes))) {
      flag('cache-creation-mismatch','cache_creation_input_tokens')
    }
  }

  const thinking = u.output_tokens_details?.thinking_tokens
  if (thinking === undefined) flag('missing-count','output_tokens_details.thinking_tokens')
  else if (thinking > u.output_tokens) flag('invalid-split','output_tokens_details.thinking_tokens')
  else return thinking
}

function tool({ name, input = {} }) {
  const arg = input.file_path ?? input.pattern ?? input.command ?? input.path ?? input.query ?? input.url ?? ''
  return { name, argument: String(arg).split('\n')[0].slice(0, 160) }
}

// Skip large request snapshots and attachments without decoding their contents.
function* messages(buffer, report) {
  let start = 0, line = 0
  while (start < buffer.length) {
    const end = buffer.indexOf(10, start)
    const bytes = buffer.subarray(start, end < 0 ? buffer.length : end)
    start += bytes.length + 1
    line++
    const head = bytes.subarray(0, 512).toString()
    if (!/"(?:role|type)"\s*:\s*"(?:user|assistant|ai-title|custom-title|system|cost-state)"/.test(head) && !bytes.includes('"usage"')) continue
    let row
    try { row = JSON.parse(bytes) }
    catch {
      report(line, end < 0 ? 'incomplete-line' : 'invalid-json')
      yield { type: 'missing-prompt', line }
      continue
    }
    yield { ...row, line }
  }
}

const parts = ['fresh','carried','write','output']
// A lost or rejected call would look like background use.
const lossy = /^(?:invalid-|incomplete-|conflicting-id|missing-id|unmatched-usage)/

// Claude Code calls the AI on its own too (recaps, prompt suggestions) and logs no
// usage for those calls. Its session counter includes them, so the difference is
// their sum. The counter has no times: never assign the difference to a turn or day.
export function backgroundUse(counter, turns, problems = []) {
  if (!counter) return { status: 'pending' }
  const listed = new Map(), counted = new Map()
  const add = (map, model, values) => map.set(model, (map.get(model) ?? [0,0,0,0]).map((n,i) => n+values[i]))
  for (const turn of turns) for (const { usage } of turn.calls) add(listed, turn.model, parts.map(k => usage[k]))
  for (const [model, u] of Object.entries(counter)) {
    const values = [u?.inputTokens, u?.cacheReadInputTokens, u?.cacheCreationInputTokens, u?.outputTokens]
    if (!values.every(validCount)) return { status: 'unclear' }
    add(counted, model.replace(/\[1m\]$/, '').replace(/-\d{8}$/, ''), values)
  }
  const total = map => [...map.values()].flat().reduce((a,b) => a+b, 0)
  const result = { status: 'known', counted: total(counted), listed: total(listed), helper: 0, usage: { fresh: 0, carried: 0, write: 0, output: 0 } }
  for (const [model, values] of listed) {
    const own = counted.get(model.replace(/-\d{8}$/, ''))
    if (!own || own.some((n,i) => n < values[i])) return { status: 'unclear' }
  }
  if (problems.some(p => lossy.test(p.rule))) return { status: 'unclear' }
  const answering = new Set([...listed.keys()].map(m => m.replace(/-\d{8}$/, '')))
  for (const [model, values] of counted) {
    parts.forEach((k,i) => { result.usage[k] += values[i] })
    if (!answering.has(model)) result.helper += values.reduce((a,b) => a+b)
  }
  for (const values of listed.values()) parts.forEach((k,i) => { result.usage[k] -= values[i] })
  result.total = result.counted-result.listed
  return result
}

export function transcript(buffer, id, findings = []) {
  const trace = { id, provider: 'Claude Code' }
  const turns = []
  function report(line, rule, field) {
    findings.push({ provider: trace.provider, trace: id, line, rule, field })
  }
  const calls = new Map()
  const fragments = new Set()
  let turn, customTitle, previous, counter
  const known = findings.length
  function begin(time, prompt = '') {
    turn = { start: time, end: time, prompt, result: '', calls: [], readings: [] }
    turns.push(turn)
  }
  for (const r of messages(buffer, report)) {
    if (r.type === 'ai-title') trace.title = r.aiTitle
    if (r.type === 'custom-title') customTitle = r.customTitle
    if (r.type === 'cost-state') counter = r.modelUsage
    // The counter is written when the session closes. A later call makes it old.
    if (r.type === 'assistant') counter = undefined
    if (r.type === 'missing-prompt' || r.subtype === 'turn_duration') turn = null
    if (r.type !== 'assistant' && r.message?.usage) report(r.line, 'unmatched-usage')
    if (r.type !== 'user' && r.type !== 'assistant') continue
    const time = Date.parse(r.timestamp)
    if (!Number.isFinite(time) || !r.message) {
      report(r.line, !r.message ? 'invalid-record' : 'invalid-time')
      turn = null
      continue
    }
    if (time - previous >= IDLE_GAP) turn = null
    previous = time
    if (r.cwd) trace.project ??= basename(r.cwd)
    const m = r.message
    if (r.type === 'user') {
      // Automatic work still consumes tokens, but has no typed prompt.
      if (r.promptSource === 'system') {
        if (!turn) begin(time)
        continue
      }
      if (r.isMeta || r.isCompactSummary || (r.rowSource === 'local' && !r.promptSource)) continue
      const blocks = Array.isArray(m.content) ? m.content : []
      if (blocks.some(b => b.type === 'tool_result') || r.interruptedMessageId) {
        if (turn) turn.end = Math.max(turn.end, time)
        continue
      }
      const prompt = typeof m.content === 'string' ? m.content :
        blocks.filter(b => b.type === 'text').map(b => b.text).join('\n')
      if (!r.promptSource && r.turnOrigin === 'human' && prompt.startsWith('<command-message>')) {
        const name = prompt.match(/<command-name>(.*?)<\/command-name>/s)?.[1]
        const args = prompt.match(/<command-args>(.*?)<\/command-args>/s)?.[1]
        if (name) begin(time, [name, args].filter(Boolean).join(' '))
        continue
      }
      if (!r.promptSource && /^(<|\[Request interrupted)/.test(prompt)) continue
      begin(time, prompt)
      continue
    }
    if (m.model === '<synthetic>') continue
    const flag = (rule,field) => report(r.line,rule,field)
    if (!checkUsage(m.usage, trace.provider, flag)) continue
    if (!validId(m.id)) {
      flag('missing-id')
      continue
    }
    const cost = usage(m.usage)
    if (!validCount(cost.total)) {
      flag('invalid-split')
      continue
    }
    if (!cost.total) {
      flag('zero-usage')
      continue
    }
    let call = calls.get(m.id)
    if (call) {
      if (!isDeepStrictEqual(call.evidence.usage,m.usage)) {
        flag('conflicting-id')
        continue
      }
      if (!turn || turn.calls.at(-1) !== call || !validId(r.uuid) || fragments.has(r.uuid)) {
        flag('duplicate-id')
        continue
      }
      call.evidence.lines.push(r.line)
    } else {
      if (!turn) {
        flag('orphan-usage')
        begin(time)
      }
      turn.model = m.model
      turn.effort = r.perTurnEffort ?? r.effort
      call = { id: m.id, time, usage: cost, tools: [], thinking: false, text: '' }
      call.evidence = { lines: [r.line], usage: m.usage }
      call.thinkingTokens = checkComponents(m.usage, flag)
      turn.calls.push(call)
      calls.set(m.id, call)
    }
    fragments.add(r.uuid)
    turn.end = Math.max(turn.end, time)
    if (!Array.isArray(m.content)) {
      flag('invalid-content')
      continue
    }
    for (const b of m.content) {
      if (b.type === 'thinking' || b.type === 'redacted_thinking') call.thinking = true
      if (b.type === 'tool_use') call.tools.push(tool(b))
      if (b.type === 'text') call.text += b.text
    }
  }
  trace.title = customTitle || trace.title || turns.find(t => t.prompt)?.prompt.split('\n')[0].slice(0,90) || id
  trace.background = backgroundUse(counter, turns, findings.slice(known))
  return { trace, turns }
}

export async function readClaude(findings = [], directory = root) {
  const sessions = []
  for (const path of await readdir(directory, { recursive: true })) {
    if (!path.endsWith('.jsonl')) continue
    const file = join(directory, path)
    const log = await parsed(file, async found => transcript(await readFile(file), basename(path, '.jsonl'), found))
    findings.push(...log.findings)
    if (log.value.turns.length) sessions.push(log.value)
  }
  // Derived transcripts can contain copies of earlier sessions' responses.
  sessions.sort((a,b) => a.turns[0].start - b.turns[0].start)
  const seen = new Map()
  const entries = []
  for (const { trace, turns } of sessions) {
    const unique = []
    for (const read of turns) {
      // The next scan reuses what was read, so merge into a copy.
      const turn = { ...read }
      const original = turn.calls.length
      turn.calls = turn.calls.filter(c => {
        const first = seen.get(c.id)
        if (first) {
          const same = isDeepStrictEqual(first.usage,c.evidence.usage)
          findings.push({ provider: trace.provider, trace: trace.id, line: c.evidence.lines[0],
            rule: same ? 'copied-id' : 'conflicting-id', firstTrace: first.trace, firstLine: first.line })
          return false
        }
        seen.set(c.id, { trace: trace.id, line: c.evidence.lines[0], usage: c.evidence.usage })
        return true
      })
      if (!turn.calls.length && (original || !turn.prompt)) continue
      const last = turn.calls.at(-1)
      if (last && !last.tools.length) turn.result = last.text
      turn.calls = turn.calls.map(({ text, ...call }) => call)
      unique.push(turn)
    }
    entries.push(...entriesFor(trace, unique))
  }
  return entries
}
