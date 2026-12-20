import { readdir, readFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { homedir } from 'node:os'
import { entriesFor, IDLE_GAP } from './usage.mjs'

const root = join(homedir(), '.claude', 'projects')

function usage(u) {
  const carried = u.cache_read_input_tokens ?? 0
  const write = u.cache_creation_input_tokens ?? 0
  const fresh = u.input_tokens
  const output = u.output_tokens
  if (![carried, write, fresh, output].every(n => Number.isSafeInteger(n) && n >= 0)) {
    throw new Error('Invalid Claude usage')
  }
  return { carried, write, fresh, output, reasoning: 0, total: carried + write + fresh + output }
}

function tool({ name, input = {} }) {
  const arg = input.file_path ?? input.pattern ?? input.command ?? input.path ?? input.query ?? input.url ?? ''
  return { name, argument: String(arg).split('\n')[0].slice(0, 160) }
}

// Skip large request snapshots and attachments without decoding their contents.
function* messages(buffer, id) {
  let start = 0, line = 0
  while (start < buffer.length) {
    const end = buffer.indexOf(10, start)
    const bytes = buffer.subarray(start, end < 0 ? buffer.length : end)
    start += bytes.length + 1
    line++
    const head = bytes.subarray(0, 512).toString()
    if (!/"(?:role|type)"\s*:\s*"(?:user|assistant|ai-title|custom-title|system)"/.test(head)) continue
    let row
    try { row = JSON.parse(bytes) }
    catch {
      if (end < 0) break
      console.warn('Skipping unreadable Claude record ' + id + ':' + line)
      if (head.includes('"type":"user"')) yield { type: 'missing-prompt' }
      continue
    }
    yield row
  }
}

function transcript(buffer, id) {
  const trace = { id, provider: 'Claude Code' }
  const turns = []
  const calls = new Map()
  let turn, customTitle, previous
  function begin(time, prompt = '') {
    turn = { start: time, end: time, prompt, result: '', calls: [], readings: [] }
    turns.push(turn)
  }
  for (const r of messages(buffer, id)) {
    if (r.type === 'ai-title') trace.title = r.aiTitle
    if (r.type === 'custom-title') customTitle = r.customTitle
    if (r.type === 'missing-prompt' || r.subtype === 'turn_duration') turn = null
    if (r.type !== 'user' && r.type !== 'assistant') continue
    const time = Date.parse(r.timestamp)
    if (!Number.isFinite(time)) continue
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
    if (!m.usage || m.model === '<synthetic>') continue
    let call = calls.get(m.id)
    if (!call) {
      const cost = usage(m.usage)
      if (!cost.total) continue
      if (!turn) begin(time)
      turn.model = m.model
      turn.effort = r.perTurnEffort ?? r.effort
      call = { id: m.id, time, usage: cost, tools: [], thinking: false, text: '' }
      call.thinkingTokens = m.usage.output_tokens_details?.thinking_tokens
      turn.calls.push(call)
      calls.set(m.id, call)
    }
    if (!turn || turn.calls.at(-1) !== call) continue
    turn.end = Math.max(turn.end, time)
    for (const b of m.content) {
      if (b.type === 'thinking' || b.type === 'redacted_thinking') call.thinking = true
      if (b.type === 'tool_use') call.tools.push(tool(b))
      if (b.type === 'text') call.text += b.text
    }
  }
  trace.title = customTitle || trace.title || turns.find(t => t.prompt)?.prompt.split('\n')[0].slice(0,90) || id
  return { trace, turns }
}

export async function readClaude() {
  const sessions = []
  for (const path of await readdir(root, { recursive: true })) {
    if (!path.endsWith('.jsonl')) continue
    const session = transcript(await readFile(join(root, path)), basename(path, '.jsonl'))
    if (session.turns.length) sessions.push(session)
  }
  // Derived transcripts can contain copies of earlier sessions' responses.
  sessions.sort((a,b) => a.turns[0].start - b.turns[0].start)
  const seen = new Set()
  const entries = []
  for (const { trace, turns } of sessions) {
    const unique = []
    for (const turn of turns) {
      const original = turn.calls.length
      turn.calls = turn.calls.filter(c => {
        if (seen.has(c.id)) return false
        seen.add(c.id)
        return true
      })
      if (!turn.calls.length && (original || !turn.prompt)) continue
      const last = turn.calls.at(-1)
      if (last && !last.tools.length) turn.result = last.text
      for (const call of turn.calls) delete call.text
      unique.push(turn)
    }
    entries.push(...entriesFor(trace, unique))
  }
  return entries
}
