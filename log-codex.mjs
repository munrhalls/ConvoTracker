// The second reader for Codex. It shares no code with codex.mjs and finds turns another way:
// by the turn ID that Codex writes on every usage record. accuracy.mjs compares the two.

// Each call: { id, line, counts:[cached context, cache write, new input, output], total, thinking, tools, turn }
export function codexLog(text) {
  const calls = new Map(), turns = new Map()
  let id, open, tools = 0, number = 0
  for (const line of text.split('\n')) {
    number++
    let r
    try { r = JSON.parse(line) } catch { continue } // A damaged line has no counts to compare.
    const p = r?.payload, time = Date.parse(r?.timestamp)
    if (!p) continue
    if (r.type === 'session_meta') id ??= p.id
    if (r.type === 'token_usage_record') {
      const turn = turns.get(p.turn_id), u = p.usage
      // Every record names its own session.
      if (p.thread_id) id = p.thread_id
      if (!turn || !u || calls.has(p.response_id)) continue
      // Codex input includes the cached part and the cache write.
      const cached = u.cached_input_tokens ?? 0, write = u.cache_write_input_tokens ?? 0
      const call = { id:p.response_id, line:number, counts:[cached,write,u.input_tokens-cached-write,u.output_tokens],
        total:u.total_tokens, thinking:u.reasoning_output_tokens, tools, turn }
      calls.set(call.id,call)
      turn.calls.push(call)
      turn.end = time
      tools = 0
      continue
    }
    if (p.type === 'task_started') {
      turns.set(p.turn_id,open = { start:time, end:time, calls:[] })
      tools = 0
    }
    if (!open) continue
    if (time) open.end = time
    if (p.item?.type === 'UserMessage' && !open.asked) {
      open.asked = true
      if (!open.calls.length) open.start = time
    }
    if (p.type === 'function_call' || p.type === 'custom_tool_call') tools++
    if (p.type === 'task_complete' || p.type === 'turn_aborted') open = undefined
  }
  return { id, calls, turns:[...turns.values()] }
}
