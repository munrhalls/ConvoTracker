// The second reader for Claude Code. It shares no code with claude.mjs and finds turns another
// way: by the prompt ID that Claude Code writes on user records. accuracy.mjs compares the two.
const PAUSE = 15*60*1000
const add = list => list.reduce((a,b) => a+b,0)
const read = u => [u.cache_read_input_tokens ?? 0,u.cache_creation_input_tokens ?? 0,u.input_tokens,u.output_tokens]

// Each call: { id, line, counts:[cached context, cache write, new input, output], total, thinking, tools, turn, copied }
export function claudeLog(bytes, file) {
  const calls = new Map(), turns = []
  // `asked` is when the next turn was asked for. The turn exists once it has an AI call.
  let turn, prompt, asked, last, number = 0
  const begin = time => { turns.push(turn = { start:time, end:time, calls:[] }) }
  const close = time => { turn = undefined; asked = time }
  for (let from = 0, to; from < bytes.length; from = to+1) {
    to = bytes.indexOf(10,from)
    if (to < 0) to = bytes.length
    number++
    const line = bytes.subarray(from,to)
    if (!line.includes('"type":"user"') && !line.includes('"type":"assistant"') && !line.includes('"turn_duration"')) continue
    let r
    // Nobody can say which prompt a damaged line held.
    try { r = JSON.parse(line) } catch { close(); continue }
    if (r.subtype === 'turn_duration') { close(); continue }
    const m = r.message, time = Date.parse(r.timestamp)
    if ((r.type !== 'user' && r.type !== 'assistant') || !m || !time) continue
    const waited = time-last >= PAUSE, blocks = Array.isArray(m.content) ? m.content : []
    last = time
    if (r.type === 'user') {
      const answer = r.interruptedMessageId || blocks.some(b => b.type === 'tool_result')
      if (waited) close(answer && turn?.calls.length ? time : undefined)
      if (answer) { if (turn) turn.end = time; else if (asked === time) begin(time); continue }
      // Claude Code can send a note of its own while it works. That is not a new turn.
      if (r.promptSource === 'system') { if (!turn) asked ??= time }
      else if (r.isMeta || r.isCompactSummary) continue
      // A record without an ID is a prompt too, unless the program wrote it.
      else if (r.promptSource || (r.promptId ? r.turnOrigin && r.promptId !== prompt : !/^(?:<|\[Request interrupted)/.test(blocks[0]?.text ?? m.content))) close(time)
      else if (!turn) asked ??= time
      prompt = r.promptId
      continue
    }
    const u = m.usage, only = u?.iterations?.length === 1 && u.iterations[0]
    if (!u || m.model === '<synthetic>') continue
    // A few records say zero and keep the counts in their only iteration.
    const counts = read(only && !add(read(u)) ? only : u), tools = blocks.filter(b => b.type === 'tool_use').length
    if (!add(counts)) continue
    // Claude Code repeats the same usage on every piece of one message: count each message once.
    const seen = calls.get(m.id)
    if (seen) {
      seen.tools += tools
      if (turn && turn === seen.turn) turn.end = time
      continue
    }
    if (waited && turn?.calls.length) close(time)
    if (!turn) begin(asked ?? time)
    const call = { id:m.id, line:number, counts, total:add(counts), thinking:u.output_tokens_details?.thinking_tokens, tools, turn,
      copied:Boolean(r.requestSessionId) && r.requestSessionId !== file }
    calls.set(m.id,call)
    turn.calls.push(call)
    turn.end = time
  }
  return { calls, turns }
}
