// The tests' own reader. It takes token counts straight from the raw log lines and uses
// nothing from the app, so the app never checks itself. The trace is the source of truth.
// Every call is [cached context, cache write, new input, output].

function* records(text, wanted) {
  for (const line of text.split('\n')) {
    if (!line.includes(wanted)) continue
    try { yield JSON.parse(line) } catch { /* A damaged line has no counts to compare. */ }
  }
}
export const total = call => call.reduce((a,b) => a+b,0)

// Claude Code repeats the same usage on every piece of one message: count each message once.
export function claudeCalls(text) {
  const calls = new Map()
  const split = u => [u.cache_read_input_tokens ?? 0,u.cache_creation_input_tokens ?? 0,u.input_tokens,u.output_tokens]
  for (const { type, message:m } of records(text,'"assistant"')) {
    if (type !== 'assistant' || !m?.usage) continue
    let call = split(m.usage)
    // A few records say zero and keep the counts in their only iteration.
    if (!total(call) && m.usage.iterations?.length === 1) call = split(m.usage.iterations[0])
    if (total(call) && !calls.has(m.id)) calls.set(m.id,call)
  }
  return calls
}

// Codex input includes the cached part and the cache write.
export function codexCalls(text) {
  const calls = new Map()
  for (const { type, payload:p } of records(text,'"token_usage_record"')) {
    if (type !== 'token_usage_record' || calls.has(p.response_id)) continue
    const { input_tokens:input, cached_input_tokens:cached = 0, cache_write_input_tokens:write = 0, output_tokens:output } = p.usage
    calls.set(p.response_id,[cached,write,input-cached-write,output])
  }
  return calls
}
