// From tokens to usage: tokens × published price, summed per call. A conversation's share is its sum
// divided by the sum of everything logged in the same period. Proof: limit windows that ran out held
// very different numbers of tokens, but nearly the same sum. See “How it works”, part 3.
export const READ = '23 December 2026'
export const SOURCE = {
  'Claude Code':['https://platform.claude.com/docs/en/about-claude/pricing','Anthropic’s price list','dollars'],
  Codex:['https://help.openai.com/en/articles/20001106-codex-rate-card','OpenAI’s Codex rate card','credits']
}
export const KINDS = [['carried','Cached context'],['write','Cache write'],['fresh','New input'],['output','Output']]

// Per million tokens: new input, output, cached context. Claude stores for 5 minutes at 1.25
// times new input and for an hour at 2 times.
const RATES = {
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
export const rate = (provider,model) => RATES[provider]?.find(([,name]) => name.test(model ?? ''))

const total = list => list.reduce((a,b) => a+b,0)
const add = lists => lists.reduce((a,b) => a.map((n,i) => n+b[i]),[0,0,0,0])

// One AI call as [cached context, cache write, new input, output], each tokens × price.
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

// The weights of many calls, and the tokens left out because their model has no price.
export function weighAll(items,provider) {
  const known = [], unpriced = {}
  for (const { call, turn } of items) {
    const parts = weigh(call,turn,provider), model = call.model ?? turn.model ?? 'unknown model'
    if (parts) known.push(parts)
    else unpriced[model] = (unpriced[model] ?? 0)+call.usage.total
  }
  return { parts:add(known), unpriced }
}
export const callsOf = entry => entry.turns.flatMap(turn => turn.calls.map(call => ({ call, turn, entry })))

// One scale for both tools: dollars. OpenAI gives Codex prices in credits. For each model above, new input,
// cached context and output cost 25 credits per dollar of OpenAI's API price. Compared 24 December 2026:
// https://developers.openai.com/api/docs/pricing
export const CREDITS_PER_DOLLAR = 25
export function usageOf(turns,provider) {
  const { parts, unpriced } = weighAll(callsOf({ turns }),provider)
  return { parts:provider==='Codex' ? parts.map(n => n/CREDITS_PER_DOLLAR) : parts, unpriced:Object.keys(unpriced).length ? unpriced : undefined }
}

const HOURS5 = 5*3600000, STEP = 5
const median = list => { const s = [...list].sort((a,b) => a-b), i = s.length>>1; return s.length%2 ? s[i] : (s[i-1]+s[i])/2 }
// Each limit window that moved at least 5 points: how far it moved, and what was logged meanwhile: tokens, and tokens × price.
// `hits` are moments when Claude Code logged that the 5-hour limit was reached.
export function limitWindows(entries,provider,readings = [],hits = []) {
  const own = entries.filter(e => e.provider===provider)
  const calls = own.flatMap(callsOf).map(({ call, turn }) => ({ time:call.time, tokens:call.usage.total, used:total(weigh(call,turn,provider) ?? [0]) }))
  const all = provider==='Codex' ? own.flatMap(e => e.turns.flatMap(t => t.readings)) : readings
  const from = kind => {
    const groups = new Map()
    // Two readings of one window can differ by seconds in their reset time.
    const put = r => { const key = Math.round(r.reset/600000); groups.set(key,[...(groups.get(key) ?? []),r]) }
    for (const r of all) if (r[kind]) put({ time:r.time, ...r[kind] })
    if (kind==='primary' && provider==='Claude Code') for (const h of hits) put({ time:h.time, reset:h.reset, used:100, hit:true })
    return [...groups.values()].flatMap(list => {
      list.sort((a,b) => a.time-b.time)
      // Without another reading, the window began at 0% five hours before its reset.
      if (list.every(r => r.hit)) list = [{ time:list[0].reset-HOURS5, used:0 },list[0]]
      // Sessions side by side can log an old, lower percentage late.
      const first = list[0], top = Math.max(...list.map(r => r.used)), last = list.find(r => r.used===top), moved = top-first.used
      const own = calls.filter(c => c.time>first.time && c.time<=last.time), used = total(own.map(c => c.used))
      return moved>=STEP && used ? [{ time:first.time, end:last.time, moved, used, tokens:total(own.map(c => c.tokens)) }] : []
    }).sort((a,b) => a.time-b.time)
  }
  // Some plans have no 5-hour limit.
  const short = from('primary')
  return short.length ? { kind:'5-hour', windows:short } : { kind:'weekly', windows:from('secondary') }
}

const html = value => String(value ?? '').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const num = n => n.toLocaleString('en-US')
const whole = n => n>0 && n<0.005 ? '&lt;1%' : n<1 && n>=0.995 ? '&gt;99%' : Math.round(100*n)+'%'
const day = time => new Date(time).toLocaleDateString('en-GB',{ day:'numeric', month:'short' })
const link = ([url,name]) => `<a href="${url}" target="_blank" rel="noreferrer">${name}</a>`

// Windows of the author's own limit, 5-hour: [date, points moved, million tokens, tokens × price]. Measured 24 December 2026.
export const FULL = {
  Codex:[['18–21 December',[['18 Dec',100,29.5,449],['20 Dec',100,24.1,411],['20 Dec',100,39.3,434],['21 Dec',91,20.4,392]]]],
  'Claude Code':[['10–18 December',[['10 Dec',100,25.5,19.2],['15 Dec',100,36.7,18.6],['18 Dec',100,50.5,16],['18 Dec',100,37,17.4]]],
    ['26–27 November',[['26 Nov',100,49,35.1],['26–27 Nov',100,74.7,39.9],['27 Nov',100,108.6,44.4]]]]
}
// How far the outermost values lie from the middle between them.
export const spread = list => { const top = Math.max(...list), low = Math.min(...list); return (top-low)/(top+low) }
const off = list => '±'+Math.round(100*spread(list))+'%'

// A bar from zero beside its number, so equal numbers look equal.
const meter = (value,top,text) => `<span class="est-m"><span><i style="width:${(100*value/top).toFixed(1)}%"></i></span>${text}</span>`

export function proof(provider,bars) {
  const [,,unit] = SOURCE[provider], money = provider==='Claude Code' ? n => '$'+n.toFixed(1) : num
  const digits = provider==='Claude Code' ? 3 : 2, per = n => (provider==='Claude Code' ? '$' : '')+n.toFixed(digits)
  return FULL[provider].map(([when,list]) => {
    const tokens = list.map(w => w[2]/w[1]), used = list.map(w => w[3]/w[1])
    const cell = (values,i,text) => bars ? meter(values[i],Math.max(...values),text) : text
    return `<table class="est"><tr><th>${when}</th><th>Limit used</th><th>Tokens</th><th>Tokens × price (${unit})</th>${bars ? '<th>Tokens for 1%</th>' : ''}<th>Tokens × price for 1%</th></tr>
${list.map(([date,moved,n,sum],i) => `<tr><td>${date}</td><td>${moved}%</td><td>${n.toFixed(1)} million</td><td>${money(sum)}</td>${bars ? `<td>${cell(tokens,i,num(Math.round(tokens[i]*1000)*1000))}</td>` : ''}<td>${cell(used,i,per(used[i]))}</td></tr>`).join('')}
<tr class="est-sum"><td>Distance from the middle, per 1%</td><td></td><td>${bars ? '' : 'up to '+off(tokens)}</td><td></td>${bars ? `<td>up to ${off(tokens)}</td>` : ''}<td><b>up to ${off(used)}</b></td></tr></table>`
  }).join('')
}

// The same comparison on the reader's own logs. Small movements say little, because limits come in whole percents.
const CLEAR = 20
export function ownWindows(provider,{ kind, windows },bars) {
  const list = windows.filter(w => w.moved>=CLEAR).slice(-10)
  const more = provider==='Claude Code' ? ' Claude Code’s log holds your limit only when you hit it. Connect <a href="/">the limit reading on Day</a> to see more windows.' : ''
  if (list.length<3) return `<p><b>Too early to compare.</b> It takes 3 windows in which your ${kind} limit moved by ${CLEAR} points or more. Your logs hold ${list.length}.${more}</p>`
  // The median: one window with use that is not in these logs should not decide it.
  const apart = of => { const v = list.map(of), m = median(v); return whole(median(v.map(n => Math.abs(n/m-1)))) }
  const tokens = list.map(w => w.tokens/w.moved), used = list.map(w => w.used/w.moved)
  const cell = (values,i,text) => bars ? meter(values[i],Math.max(...values),text) : text
  return `<table class="est"><tr><th>Your ${kind} limit</th><th>Moved</th><th>Tokens for 1%</th><th>Tokens × price for 1%</th></tr>
${list.map((w,i) => `<tr><td>${day(w.time)}</td><td>${w.moved} points</td><td>${cell(tokens,i,num(Math.round(tokens[i])))}</td><td>${cell(used,i,used[i].toFixed(provider==='Claude Code' ? 3 : 2))}</td></tr>`).join('')}
<tr class="est-sum"><td>Typical distance from the middle</td><td></td><td>${apart(w => w.tokens/w.moved)}</td><td><b>${apart(w => w.used/w.moved)}</b></td></tr></table>
<p class="est-small">The smaller the distance, the better that column explains your limit. A window that stands out means that the limit moved for a reason these logs do not hold, or that its size changed.${more}</p>`
}

const COLOR = { carried:'#d0d0d0', write:'#4d4d4d', fresh:'#8c8c8c', output:'#000' }
const stack = values => { const all = total(values) || 1; return `<div class="est-bar">${values.map((n,i) => `<i style="width:${(100*n/all).toFixed(2)}%;background:${COLOR[KINDS[i][0]]}"></i>`).join('')}</div>` }

// Tokens on one side, usage on the other, for the same four kinds.
export function compare(usage,parts) {
  const tokens = KINDS.map(([key]) => usage[key]), all = total(tokens), sum = total(parts)
  return `<div class="est-two"><span>Tokens<small>exact</small></span>${stack(tokens)}<span>Usage<small>tokens × price</small></span>${stack(parts)}</div>
<table class="est"><tr><th>Kind of token</th><th>Tokens</th><th>Share of tokens</th><th>Share of usage</th></tr>${KINDS.map(([key,name],i) => {
    return `<tr><td><i style="background:${COLOR[key]}"></i>${name}</td><td>${num(tokens[i])}</td><td>${whole(all ? tokens[i]/all : 0)}</td><td><b>${whole(sum ? parts[i]/sum : 0)}</b></td></tr>`
  }).join('')}</table>`
}

const left = unpriced => Object.entries(unpriced).map(([model,n]) => `<p class="est-small"><b>Left out:</b> ${num(n)} tokens of ${html(model)}. I have no published price for this model.</p>`).join('')

// The part of a conversation's page that turns its tokens into usage.
export function usageSection(entry,entries) {
  const provider = entry.provider, own = callsOf(entry), { parts, unpriced } = weighAll(own,provider)
  const head = '<h2>From tokens to usage</h2><p class="lead">Usage here is tokens × published price. Dear tokens count for more, cheap ones for less.</p>'
  if (!total(parts)) return `<section id="estimate">${head}${left(unpriced)}</section>`
  const priced = own.filter(({ call, turn }) => weigh(call,turn,provider)).map(x => x.call.usage)
  const usage = Object.fromEntries(KINDS.map(([key]) => [key,total(priced.map(u => u[key]))]))
  // Compare with everything logged on the day it began, call by call: work can pass midnight.
  const from = new Date(entry.start).setHours(0,0,0,0), next = new Date(from); next.setDate(next.getDate()+1)
  const today = entries.filter(e => e.provider===provider && e.end>=from && e.start<next).flatMap(callsOf).filter(x => x.call.time>=from && x.call.time<next)
  const mine = total(weighAll(today.filter(x => x.entry===entry),provider).parts), all = total(weighAll(today,provider).parts)
  const read = entry.turns.flatMap(t => t.readings).filter(r => r.primary).sort((a,b) => a.time-b.time), a = read[0]?.primary, b = read.at(-1)?.primary
  const same = read.length>1 && Math.abs(a.reset-b.reset)<600000 && b.used>=a.used
  const [,sourceName] = SOURCE[provider]
  return `<section id="estimate">${head}
<div class="est-top"><div><h3>Share of the day</h3><p class="est-n">${whole(all ? mine/all : 0)}</p><p>of all ${provider} usage logged on ${day(entry.start)}.</p></div>
<div><h3>Measured by ${provider}</h3>${same ? `<p class="est-n">${a.used}% → ${b.used}%</p><p>Your 5-hour limit while this ran. It counts everything on your account, so this conversation cannot have used much more than that.</p>` : '<p>No limit readings from the start to the end of this conversation.</p>'}</div></div>
${compare(usage,parts)}${left(unpriced)}
<p class="est-small"><b>How:</b> tokens × price from ${link([SOURCE[provider][0],sourceName])}, read ${READ}. <a href="/how-it-works${provider==='Codex' ? '' : '/claude'}#usage">See the formula and the proof</a></p></section>`
}

// One term of an equation, drawn like the sums in part 1.
const term = (kind,name,big,small) => `<div class="${kind}"><span>${name}</span><strong>${big}</strong>${small ? `<small>${small}</small>` : ''}</div>`
const sign = text => `<b>${text}</b>`
const card = (name,big,text) => `<div><h4>${name}</h4><strong>${big}</strong><p>${text}</p></div>`

// Part 3 of How it works: the formula on one real AI call, and how it is known.
export function explain(provider,model,usage) {
  const [name,,fresh,output,cached] = rate(provider,model), claude = provider==='Claude Code', [url,source,unit] = SOURCE[provider], maker = claude ? 'Anthropic' : 'OpenAI'
  const price = { carried:cached, write:claude ? 2*fresh : fresh, fresh, output }, parts = weigh({ usage },{ model },provider), all = total(parts)
  const small = n => n.toLocaleString('en-US',{ maximumFractionDigits:claude ? 4 : 2, minimumFractionDigits:claude ? 4 : 2 })
  const rows = KINDS.map(([key,label],i) => [key,label,usage[key],price[key],parts[i]]).filter(r => r[2])
  const tokens = KINDS.map(([key]) => usage[key]), count = total(tokens)
  // How far the full windows lie apart, over every period.
  const range = column => { const v = FULL[provider].map(([,list]) => Math.round(100*spread(list.map(w => w[column]/w[1])))), low = Math.min(...v), top = Math.max(...v)
    return '±'+(low===top ? top : low+'–'+top)+'%' }
  const limits = [`${maker} does not publish the formula. This is one account, checked against its real limit.`,
    'Price is a good guide, not the proven formula. Some other weights, such as output at half its price, fit these windows about as well. So trust big differences between conversations, not small ones.',
    claude ? 'Background use has no model name in the log, so it has no price and is left out here.' : 'Twice, my limit jumped (by 6 and by 11 points) while the log held almost no use. The log does not say why.']
  return `<section class="est-page" id="usage"><h2>3. From tokens to usage</h2>
<p class="lead"><b>Usage = tokens × price.</b> Your limit works like a budget. Each kind of token takes a different amount from it, and the published price says how much.</p>
<h3 class="est-q">The formula, on one real AI call</h3>
<div class="est-eq">${rows.map(([key,label,n,p,w]) => term(key,label,small(w),`${num(n)} × ${p}`)).join(sign('+'))}${sign('=')}${term('sum','Usage of this call',small(all),num(count)+' tokens')}</div>
<p class="est-small est-mid">${name}. Each box is tokens × price, in ${unit} per million tokens. This is not your bill.</p>
<div class="est-eq">${term('one','This conversation','Σ','tokens × price of all its AI calls')}${sign('÷')}${term('one','Everything logged that day','Σ','tokens × price of all calls')}${sign('=')}${term('sum','The conversation’s share','%','of your usage')}</div>
<p class="est-small est-mid">Effort has no price of its own: more effort makes more tokens, and those are counted already.</p>
<h3 class="est-q">The same call, counted two ways</h3>
<div class="est-box"><div class="est-two"><span>Tokens<small>exact</small></span>${stack(tokens)}<span>Usage<small>tokens × price</small></span>${stack(parts)}</div>
<ul class="est-mix">${KINDS.map(([key,label],i) => tokens[i] ? `<li><span><i style="background:${COLOR[key]}"></i>${label}</span><strong>${whole(parts[i]/all)}</strong><small>of the usage</small><span class="est-small">${whole(tokens[i]/count)} of the tokens</span></li>` : '').join('')}</ul></div>
<h3 class="est-q">How do you know?</h3>
<p class="est-mid">If a limit is a budget of tokens × price, then every full window must hold about the same sum, whatever you did in it. So I took the 5-hour windows in my own logs that ran out${claude ? '' : ', and one that reached 91%'}.</p>
<div class="est-three">${card('Tokens × price',range(3),'How far the windows lie from the middle, per 1% of the limit. Nearly the same.')}${card('Tokens alone',range(2),'The same windows, counted in tokens. Far apart.')}${claude
    ? card('The budget changed','½','Between November and December it became about half as big. Shares stay right: they do not need its size.')
    : card('Weekly limit','4%','Over three weekly windows, 1% cost the same to within 4%. It follows the same sum.')}</div>
<div class="est-box">${proof(provider,true)}
<p>The windows held different conversations and very different numbers of tokens. Tokens × price came out nearly the same. Tokens alone did not.${claude
    ? ' Between November and December the budget itself became about half as big. Two windows with nearly the same mix of tokens, both almost all Opus 5.5, show it: $35.1 on 26 November and $19.2 on 10 December. The logs do not say why.'
    : ''}</p></div>
<h3 class="est-q">The same check on your logs</h3><div class="est-box" data-estimate="${provider}"><p>Reading your local logs…</p></div>
<h3 class="est-q">What this does not prove</h3>
<ul class="est-not">${limits.map(text => `<li>${text}</li>`).join('')}</ul>
<details class="raw"><summary>All prices the app uses</summary><p>From ${link([url,source])}, read ${READ}. In ${unit} per million tokens.</p>
<table class="est"><tr><th>Model</th><th>Cached context</th>${claude ? '<th>Cache write, 5 minutes</th><th>Cache write, 1 hour</th>' : ''}<th>New input</th><th>Output</th></tr>${RATES[provider].map(([label,,f,o,c]) => `<tr><td>${label}</td><td>${c}</td>${claude ? `<td>${+(1.25*f).toFixed(3)}</td><td>${2*f}</td>` : ''}<td>${f}</td><td>${o}</td></tr>`).join('')}</table>
<p class="est-small">${claude ? 'Haiku 5.5 costs five times as much when a prompt is over 100,000 tokens. Fast mode costs twice as much. ' : ''}A model without a price here is left out, and the page says so. Day lists both tools together, in dollars: 25 Codex credits are $1 on every line of OpenAI’s price lists.</p></details></section>`
}

// How it works is drawn without the reader's logs, so this adds their own windows.
if (globalThis.document) for (const box of document.querySelectorAll('[data-estimate]')) fetch('/entries').then(r => r.json()).then(({ entries, claudeReadings, limitHits }) => {
  box.innerHTML = ownWindows(box.dataset.estimate,limitWindows(entries,box.dataset.estimate,claudeReadings,limitHits),true)
}).catch(() => { box.innerHTML = '<p>Your logs could not be read. Reload to try again.</p>' })
