import { readFile } from 'node:fs/promises'
import { basename, join, win32 } from 'node:path'
import { claudeFields, checkUsage, validId, validCount } from './read-evidence.mjs'
import { isDeepStrictEqual } from 'node:util'
import { entriesFor, IDLE_GAP } from './usage.mjs'
import { parsed } from './file-cache.mjs'
import { claudeHome, logFiles, readLog } from './local-files.mjs'
import { claudeLog } from './log-claude.mjs'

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

// What started a turn that nobody typed. Claude Code writes the kind on the record.
function startedBy(r) {
  const text = typeof r.message.content === 'string' ? r.message.content : ''
  const kind = String(r.turnOrigin ?? r.origin?.kind ?? '').replaceAll('-', '_')
  const detail = kind === 'task_notification' ? text.match(/<summary>([\s\S]*?)<\/summary>/)?.[1]
    : kind === 'peer' ? text.match(/ from-name="([^"]*)"/)?.[1]
    : kind === 'auto_continuation' && /usage limit has reset/.test(text) ? 'limit' : ''
  const plain = (detail ?? '').replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&quot;', '"').replaceAll('&amp;', '&')
  const line = plain.replace(/\s+/g, ' ').trim().replace(/^Background command /, '')
  return { kind, detail: line.length > 160 ? line.slice(0, 160) + '…' : line }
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
    if (!/"(?:role|type)"\s*:\s*"(?:user|assistant|ai-title|custom-title|system|cost-state|continued-in)"/.test(head) && !bytes.includes('"usage"')) continue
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
const lossy = /^(?:invalid-|incomplete-|conflicting-id|missing-id|unmatched-usage|zero-usage)/
const plain = model => model.replace(/\[1m\]$/, '').replace(/-\d{8}$/, '')

function perModel(counter) {
  const models = new Map()
  for (const [model, u] of Object.entries(counter)) {
    const values = [u?.inputTokens, u?.cacheReadInputTokens, u?.cacheCreationInputTokens, u?.outputTokens]
    if (!values.every(validCount)) return
    const before = models.get(plain(model)) ?? [0,0,0,0]
    models.set(plain(model), before.map((n,i) => n+values[i]))
  }
  return models
}

// Claude Code calls the AI on its own too (recaps, shortening a long conversation) and
// logs no usage for those calls. Its session counter includes them, so the difference is
// their sum. The counter has no times: never assign the difference to a turn or day.
// A session that continues another one starts from that session's counter: pass it as
// `earlier`, or null when it is not known.
export function backgroundUse(counter, turns, problems = [], earlier = {}, subagents = false) {
  // No real log here shows whether the counter includes subagents. A number here
  // could repeat tokens that their own logs already list.
  if (subagents) return { status: 'subagents' }
  if (!counter) return { status: 'pending' }
  const unclear = { status: 'unclear' }
  const counted = perModel(counter), before = earlier && perModel(earlier)
  if (!counted || !before || problems.some(p => lossy.test(p.rule))) return unclear
  const listed = new Map()
  for (const turn of turns) for (const { usage, copied } of turn.calls) {
    if (copied) continue
    const model = plain(turn.model)
    listed.set(model, (listed.get(model) ?? [0,0,0,0]).map((n,i) => n+usage[parts[i]]))
  }
  const result = { status: 'known', counted: 0, listed: 0, earlier: 0, helper: 0, total: 0, usage: { fresh: 0, carried: 0, write: 0, output: 0 } }
  const total = values => values.reduce((a,b) => a+b, 0)
  for (const model of new Set([...counted.keys(), ...before.keys(), ...listed.keys()])) {
    const [all, old, own] = [counted, before, listed].map(m => m.get(model) ?? [0,0,0,0])
    const rest = all.map((n,i) => n-old[i]-own[i])
    if (rest.some(n => n < 0)) return unclear
    rest.forEach((n,i) => { result.usage[parts[i]] += n })
    result.counted += total(all)-total(old)
    result.earlier += total(old)
    result.listed += total(own)
    result.total += total(rest)
    if (!listed.has(model)) result.helper += total(rest)
  }
  return result
}

// Some records log four zeros while their only iteration holds the real counts: the
// next call then reads exactly this call's cache read plus write. Use those counts.
function loggedUsage(u, flag) {
  const only = Array.isArray(u?.iterations) && u.iterations.length === 1 && u.iterations[0]
  if (only?.type !== 'message' || !claudeFields.every(k => u[k] === 0 && validCount(only[k]))) return u
  if (!claudeFields.some(k => only[k])) return u
  flag('usage-from-iteration')
  return { ...u, ...Object.fromEntries(claudeFields.map(k => [k,only[k]])) }
}

export function transcript(buffer, id, findings = []) {
  const trace = { id, provider: 'Claude Code' }
  const turns = []
  function report(line, rule, field) {
    findings.push({ provider: trace.provider, trace: id, line, rule, field })
  }
  const calls = new Map()
  const fragments = new Set()
  // `asked` is a `!command`, `paused` the end of a long wait inside a turn.
  // `cut` is the turn that a damaged line interrupted.
  let turn, customTitle, previous, counter, asked, paused, continues, promptId, cut
  const continuedIn = []
  const hits = []
  function begin(time, prompt = '') {
    turn = { start: time, end: time, prompt, result: '', calls: [], readings: [] }
    turns.push(turn)
    asked = paused = null
  }
  // The same turn goes on after the pause, in a new conversation.
  function resume() {
    if (turn || !paused) return
    begin(paused)
    turn.continued = true
  }
  // A damaged line can hide a prompt. The same prompt ID after it shows that it did not.
  function rejoin(id) {
    if (id && cut?.id === id && !turn?.prompt) {
      if (turn) {
        turns.splice(turns.indexOf(turn), 1)
        cut.turn.calls.push(...turn.calls)
        cut.turn.model = turn.model
        const orphan = findings.findIndex(f => f.rule === 'orphan-usage' && f.line === turn.calls[0]?.evidence.lines[0])
        if (orphan >= 0) findings.splice(orphan, 1)
      }
      turn = cut.turn
    }
    cut = null
  }
  for (const r of messages(buffer, report)) {
    if (r.type === 'ai-title') trace.title = r.aiTitle
    if (r.type === 'custom-title') customTitle = r.customTitle
    if (r.type === 'cost-state') counter = r.modelUsage
    if (r.type === 'continued-in') continuedIn.push(r.continuedInSessionId)
    // The counter is written when the session closes. A later call makes it old.
    if (r.type === 'assistant') counter = undefined
    if (r.type === 'missing-prompt' && turn) cut = { turn, id: promptId }
    if (r.subtype === 'turn_duration') cut = null
    if (r.type === 'missing-prompt' || r.subtype === 'turn_duration') turn = asked = paused = null
    if (r.type !== 'assistant' && r.message?.usage) report(r.line, 'unmatched-usage')
    if (r.type !== 'user' && r.type !== 'assistant') continue
    const time = Date.parse(r.timestamp)
    if (!Number.isFinite(time) || !r.message) {
      report(r.line, !r.message ? 'invalid-record' : 'invalid-time')
      turn = null
      continue
    }
    // Fifteen minutes before the first answer is the AI at work. Later, it is a pause.
    if (time - previous >= IDLE_GAP) {
      if (turn?.calls.length) paused = time
      if (turn?.calls.length || r.type !== 'assistant') turn = null
    }
    previous = time
    if (r.cwd) trace.project ??= win32.basename(r.cwd) // Reads / and \, also for Windows logs seen from WSL.
    const m = r.message
    if (r.type === 'user') {
      if (cut) rejoin(r.promptId)
      promptId = r.promptId
      // Automatic work still consumes tokens, but has no typed prompt.
      if (r.promptSource === 'system') {
        if (!turn) {
          begin(time)
          turn.startedBy = startedBy(r)
        }
        continue
      }
      const text = typeof m.content === 'string' ? m.content : ''
      const command = !r.promptSource && ['human','sdk'].includes(r.turnOrigin) && text.startsWith('<command-message>')
      // Claude can answer the output of a `!command`. Then the command is the prompt.
      if (text.startsWith('<bash-input>')) {
        asked = { time, prompt: '! ' + text.replace(/^<bash-input>|<\/bash-input>\s*$/g, '') }
        continue
      }
      if (r.isMeta || r.isCompactSummary || (r.rowSource === 'local' && !r.promptSource && !command)) continue
      const blocks = Array.isArray(m.content) ? m.content : []
      if (blocks.some(b => b.type === 'tool_result') || r.interruptedMessageId) {
        resume()
        if (turn) turn.end = Math.max(turn.end, time)
        continue
      }
      const prompt = typeof m.content === 'string' ? m.content :
        blocks.filter(b => b.type === 'text').map(b => b.text).join('\n')
      if (command) {
        const name = prompt.match(/<command-name>(.*?)<\/command-name>/s)?.[1]
        const args = prompt.match(/<command-args>(.*?)<\/command-args>/s)?.[1]
        if (name) begin(time, [name, args].filter(Boolean).join(' '))
        continue
      }
      if (!r.promptSource && /^(<|\[Request interrupted)/.test(prompt)) continue
      begin(time, prompt)
      continue
    }
    // Claude Code logs the moment a limit is reached, with the time it resets.
    const limit = r.quotaLimits, reset = limit?.resetsAt*(limit?.resetsAt < 1e12 ? 1000 : 1)
    if (limit?.rateLimitType === 'five_hour' && limit.status === 'rejected' && Number.isFinite(reset)) hits.push({ time, reset })
    if (m.model === '<synthetic>') continue
    const flag = (rule,field) => report(r.line,rule,field)
    const used = calls.has(m.id) ? loggedUsage(m.usage, () => {}) : loggedUsage(m.usage, flag)
    if (!checkUsage(used, trace.provider, flag)) continue
    if (!validId(m.id)) {
      flag('missing-id')
      continue
    }
    const cost = usage(used)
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
      if (!isDeepStrictEqual(call.evidence.usage,used)) {
        flag('conflicting-id')
        continue
      }
      if (!turn || turn.calls.at(-1) !== call || !validId(r.uuid) || fragments.has(r.uuid)) {
        flag('duplicate-id')
        continue
      }
      call.evidence.lines.push(r.line)
    } else {
      resume()
      if (!turn && asked) begin(asked.time, asked.prompt)
      const copied = validId(r.requestSessionId) && r.requestSessionId !== id
      if (!turn) {
        begin(time)
        // The turn can have begun in the session that this one continues.
        if (copied) turn.continued = true
        else flag('orphan-usage')
      }
      turn.model = m.model
      turn.effort = r.perTurnEffort ?? r.effort
      call = { id: m.id, time, model: m.model, usage: cost, tools: [], thinking: false, text: '' }
      call.evidence = { lines: [r.line], usage: used }
      // Copied from the session that this one continues.
      if (copied) {
        call.copied = true
        continues ??= r.requestSessionId
      }
      call.thinkingTokens = checkComponents(used, flag)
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
  return { trace, turns, counter, continues, continuedIn, hits }
}

// `logs` receives what the second reader found, for accuracy.mjs.
export async function readClaude(findings = [], directory = join(claudeHome(), 'projects'), logs = []) {
  const sessions = [], withSubagents = new Set()
  for (const path of await logFiles(directory, 'Claude Code', findings)) {
    if (!path.endsWith('.jsonl')) continue
    const file = join(directory, path)
    // <session>/subagents/agent-<id>.jsonl: the calls of a subagent, in a log of its own.
    const parent = path.match(/([^\\/]+)[\\/]subagents[\\/]/)?.[1]
    if (parent) withSubagents.add(parent)
    const id = basename(path, '.jsonl')
    const log = await readLog(() => parsed(file, async found => {
      const bytes = await readFile(file)
      return { ...transcript(bytes, id, found), log: claudeLog(bytes, id) }
    }), 'Claude Code', id, findings)
    if (!log) continue
    logs.push({ provider: 'Claude Code', id, ...log.value.log, hits: log.value.hits })
    findings.push(...log.findings)
    if (log.value.turns.length || log.value.continuedIn.length) sessions.push({ ...log.value, parent, findings: log.findings })
  }
  // Derived transcripts can contain copies of earlier sessions' responses.
  const start = s => s.turns[0]?.start ?? 0, copy = s => Number(Boolean(s.continues))
  sessions.sort((a,b) => start(a)-start(b) || copy(a)-copy(b))
  const byId = new Map(sessions.map(s => [s.trace.id, s]))
  const continued = new Map(sessions.flatMap(s => s.continuedIn.map(id => [id, s])))
  const seen = new Map()
  const entries = []
  for (const { trace: read, turns, counter, continues, parent, findings: problems } of sessions) {
    const before = continued.get(read.id) ?? byId.get(continues)
    const earlier = before ? before.counter ?? null : continues ? null : {}
    const trace = { ...read, background: parent ? undefined : backgroundUse(counter, turns, problems, earlier, withSubagents.has(read.id)) }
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
      turn.calls = turn.calls.map(({ text, copied, ...call }) => call)
      unique.push(turn)
    }
    entries.push(...entriesFor(trace, unique))
  }
  return entries
}
