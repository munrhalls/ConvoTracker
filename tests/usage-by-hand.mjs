// The second calculator of usage. It reads the raw log lines and shares no code with estimate.mjs.
// The prices are typed again from the official lists, both read on 24 December 2026.

// Dollars per million tokens: new input, cache write for 5 minutes, for an hour, cached context, output.
// https://platform.claude.com/docs/en/about-claude/pricing
export const CLAUDE = {
  'claude-fable-5-2':[8,10,16,0.2,40], 'claude-fable-5-1':[10,12.5,20,0.25,50], 'claude-fable-5':[10,12.5,20,1,50],
  'claude-opus-5-6':[4,5,8,0.2,20], 'claude-opus-5-5':[4,5,8,0.2,20], 'claude-opus-5':[5,6.25,10,0.5,25],
  'claude-opus-4-8':[5,6.25,10,0.5,25], 'claude-opus-4-7':[5,6.25,10,0.5,25], 'claude-opus-4-6':[5,6.25,10,0.5,25], 'claude-opus-4-5':[5,6.25,10,0.5,25],
  'claude-sonnet-5-6':[2,2.5,4,0.1,10], 'claude-sonnet-5-5':[2,2.5,4,0.1,10], 'claude-sonnet-5':[2,2.5,4,0.2,10],
  'claude-sonnet-4-6':[3,3.75,6,0.3,15], 'claude-sonnet-4-5':[3,3.75,6,0.3,15],
  'claude-haiku-5-5':[0.1,0.125,0.2,0.01,0.5], 'claude-haiku-4-5':[1,1.25,2,0.1,5]
}
const HAIKU_LONG = [0.5,0.625,1,0.05,2.5] // Prompts over 100,000 tokens.

// OpenAI's API price, in dollars per million tokens: new input, cached context, output.
// https://developers.openai.com/api/docs/pricing
// The app uses another official list, the Codex rate card in credits. 25 credits are one dollar on every line.
export const OPENAI = {
  'gpt-6.3-astra':[8,0.4,40], 'gpt-6.2-astra':[8,0.4,40], 'gpt-6-astra':[10,1,50],
  'gpt-6.2-sol':[2,0.1,10], 'gpt-6.1-sol':[2,0.1,10], 'gpt-6-sol':[2,0.2,10], 'gpt-6.1-terra':[1,0.05,5], 'gpt-6-luna':[0.1,0.01,0.5],
  'gpt-5.6-sol':[5,0.5,30], 'gpt-5.6-terra':[2,0.2,12], 'gpt-5.6-luna':[0.2,0.02,1.2]
}

function* records(text) {
  for (const line of text.split('\n')) {
    let record
    try { record = JSON.parse(line) } catch { continue }
    if (record) yield record
  }
}

// Both: call ID -> usage in millionths of a dollar or credit, or null when the model has no price.
export function claudeUsage(text) {
  const found = new Map()
  for (const { type, message:m } of records(text)) {
    if (type !== 'assistant' || !m?.usage || found.has(m.id)) continue
    const outer = m.usage, inner = outer.iterations
    // A few records say zero and keep the counts in their only iteration.
    const u = inner?.length === 1 && !outer.input_tokens && !outer.output_tokens && !outer.cache_read_input_tokens && !outer.cache_creation_input_tokens ? inner[0] : outer
    const read = u.cache_read_input_tokens ?? 0, stored = u.cache_creation_input_tokens ?? 0, five = u.cache_creation?.ephemeral_5m_input_tokens ?? 0
    const base = CLAUDE[m.model.replace(/-\d{8}$/,'')]
    if (!base) { found.set(m.id,null); continue }
    const price = m.model.startsWith('claude-haiku-5-5') && u.input_tokens+read+stored > 100000 ? HAIKU_LONG : base
    const sum = u.input_tokens*price[0]+five*price[1]+(stored-five)*price[2]+read*price[3]+u.output_tokens*price[4]
    found.set(m.id,outer.speed === 'fast' ? 2*sum : sum)
  }
  return found
}

export function codexUsage(text) {
  const found = new Map()
  let model
  for (const { type, payload:p } of records(text)) {
    if (type === 'turn_context') model = p.model
    if (type !== 'token_usage_record' || found.has(p.response_id)) continue
    const price = OPENAI[model]?.map(dollars => 25*dollars), u = p.usage, cached = u.cached_input_tokens ?? 0
    // The rate card has no price of its own for a cache write. It counts as new input.
    found.set(p.response_id,price ? (u.input_tokens-cached)*price[0]+cached*price[1]+u.output_tokens*price[2] : null)
  }
  return found
}
