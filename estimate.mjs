// Dollars at list price: tokens × published price, for each AI call. Everything above a call is a sum of
// calls. This is not a bill and says nothing about a limit: see “How it works”, part 3, and Research.
export const READ = '23 December 2026'
export const SOURCE = {
  'Claude Code':['https://platform.claude.com/docs/en/about-claude/pricing','Anthropic’s price list','dollars'],
  Codex:['https://help.openai.com/en/articles/20001106-codex-rate-card','OpenAI’s Codex rate card','credits']
}
export const KINDS = [['carried','Cache read'],['write','Cache write'],['fresh','New input'],['output','Output']]

// Per million tokens: new input, output, cache read. Claude stores for 5 minutes at 1.25
// times new input and for an hour at 2 times.
export const PRICES = {
  'Claude Code':[
    ['Fable 5.2',/^claude-fable-5-2/,8,40,0.2],['Fable 5.1',/^claude-fable-5-1/,10,50,0.25],['Fable 5',/^claude-fable-5(?!-\d(?!\d))/,10,50,1],
    ['Opus 5.6',/^claude-opus-5-6/,4,20,0.2],['Opus 5.5',/^claude-opus-5-5/,4,20,0.2],['Opus 5',/^claude-opus-5(?!-\d(?!\d))/,5,25,0.5],
    ['Opus 4.5 to 4.8',/^claude-opus-4-[5-8]/,5,25,0.5],
    ['Sonnet 5.6',/^claude-sonnet-5-6/,2,10,0.1],['Sonnet 5.5',/^claude-sonnet-5-5/,2,10,0.1],['Sonnet 5',/^claude-sonnet-5(?!-\d(?!\d))/,2,10,0.2],
    ['Sonnet 4.5 and 4.6',/^claude-sonnet-4-[56]/,3,15,0.3],
    ['Haiku 5.5',/^claude-haiku-5-5/,0.1,0.5,0.01],['Haiku 4.5',/^claude-haiku-4-5/,1,5,0.1]],
  Codex:[
    ['GPT-6.3 Astra',/^gpt-6\.3-astra$/,200,1000,10],['GPT-6.2 Astra',/^gpt-6\.2-astra$/,200,1000,10],['GPT-6 Astra',/^gpt-6-astra$/,250,1250,25],
    ['GPT-6.2 Sol',/^gpt-6\.2-sol$/,50,250,2.5],['GPT-6.1 Sol',/^gpt-6\.1-sol$/,50,250,2.5],['GPT-6 Sol',/^gpt-6-sol$/,50,250,5],
    ['GPT-6.1 Terra',/^gpt-6\.1-terra$/,25,125,1.25],['GPT-6 Luna',/^gpt-6-luna$/,2.5,12.5,0.25],
    ['GPT-5.6 Sol',/^gpt-5\.6-sol$/,125,750,12.5],['GPT-5.6 Terra',/^gpt-5\.6-terra$/,50,300,5],['GPT-5.6 Luna',/^gpt-5\.6-luna$/,5,30,0.5]]
}
export const rate = (provider,model) => PRICES[provider]?.find(([,name]) => name.test(model ?? ''))

// One AI call as [cache read, cache write, new input, output], each tokens × price.
// undefined when the model has no published price here.
export function weigh(call,turn,provider) {
  const found = rate(provider,call.model ?? turn.model)
  if (!found) return
  const [name,,fresh,output,cached] = found, u = call.usage, logged = call.evidence?.usage
  const short = provider==='Claude Code' ? Math.min(u.write,logged?.cache_creation?.ephemeral_5m_input_tokens ?? 0) : 0
  // Haiku 5.5 costs five times as much once the whole prompt passes 100,000 tokens.
  const times = (name==='Haiku 5.5' && u.carried+u.write+u.fresh>100000 ? 5 : 1)*(logged?.speed==='fast' ? 2 : 1)/1e6
  const store = provider==='Claude Code' ? short*fresh*1.25+(u.write-short)*fresh*2 : u.write*fresh
  return [u.carried*cached,store,u.fresh*fresh,u.output*output].map(n => n*times)
}

// One AI call as dollars: what each kind of token cost, and the price per million that was used.
// Sums to weigh(). A cache write kept for 5 minutes has its own price, so it is a term of its own.
export function terms(call,turn,provider) {
  const model = call.model ?? turn.model, found = rate(provider,model)
  if (!found) return
  const [name,,fresh,output,cached] = found, u = call.usage, logged = call.evidence?.usage, claude = provider==='Claude Code'
  const short = claude ? Math.min(u.write,logged?.cache_creation?.ephemeral_5m_input_tokens ?? 0) : 0
  const long = name==='Haiku 5.5' && u.carried+u.write+u.fresh>100000, fast = logged?.speed==='fast'
  const times = (long ? 5 : 1)*(fast ? 2 : 1)/(claude ? 1 : CREDITS_PER_DOLLAR), why = [long && 'long prompt',fast && 'fast mode'].filter(Boolean).join(', ')
  return [['carried',u.carried,cached,''],['write',u.write-short,claude ? fresh*2 : fresh,claude ? 'kept 1 hour' : ''],['write',short,fresh*1.25,'kept 5 minutes'],['fresh',u.fresh,fresh,''],['output',u.output,output,'']]
    .filter(([,tokens]) => tokens).map(([kind,tokens,price,note]) => ({ kind, tokens, price:price*times, dollars:tokens*price*times/1e6, model:name, note:[note,why].filter(Boolean).join(', ') }))
}

export const callsOf = entry => entry.turns.flatMap(turn => turn.calls.map(call => ({ call, turn, entry })))

// One scale for both tools: dollars. OpenAI gives Codex prices in credits. For each model above, new input,
// cache read and output cost 25 credits per dollar of OpenAI's API price. Compared 24 December 2026:
// https://developers.openai.com/api/docs/pricing
export const CREDITS_PER_DOLLAR = 25
