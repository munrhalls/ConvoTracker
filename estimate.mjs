// From exact tokens to estimated usage. No provider publishes how tokens use up a plan's limit,
// so this weighs tokens by published price, gives a range, and checks the prices against the
// limit readings in the logs. Why this and nothing finer: “How it works”, part 3.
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

// The assumption behind every range: each kind of token may count for anything from half to
// twice its price. A share is lowest and highest where every kind sits at one of its two ends.
const ENDS = Array.from({ length:16 },(_,n) => [1,2,4,8].map(bit => n&bit ? 2 : 0.5))
export function share(part,all) {
  const of = ends => { const whole = total(all.map((n,i) => n*ends[i])); return whole ? total(part.map((n,i) => n*ends[i]))/whole : 0 }
  const list = ENDS.map(of)
  return { value:of([1,1,1,1]), low:Math.min(...list), high:Math.max(...list) }
}

const HOURS5 = 5*3600000, STEP = 5
const median = list => { const s = [...list].sort((a,b) => a-b), i = s.length>>1; return s.length%2 ? s[i] : (s[i-1]+s[i])/2 }
export const CLOSE = 0.1, BEFORE = 5

// Each limit window that moved at least 5 points: how far it moved, and the weighted use logged meanwhile.
// `hits` are moments when Claude Code logged that the 5-hour limit was reached.
export function limitWindows(entries,provider,readings = [],hits = []) {
  const own = entries.filter(e => e.provider===provider)
  const calls = own.flatMap(callsOf).map(({ call, turn }) => ({ time:call.time, parts:weigh(call,turn,provider) })).filter(c => c.parts)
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
      const first = list[0], top = Math.max(...list.map(r => r.used)), last = list.at(-1), moved = top-first.used
      const used = total(calls.filter(c => c.time>first.time && c.time<=last.time).map(c => total(c.parts)))
      return moved>=STEP && used ? [{ time:first.time, end:last.time, moved, used }] : []
    }).sort((a,b) => a.time-b.time)
  }
  // Some plans have no 5-hour limit.
  const short = from('primary')
  return short.length ? { kind:'5-hour', windows:short } : { kind:'weekly', windows:from('secondary') }
}

// Say what each window should have moved, from up to 5 windows before it, then look at what it did.
export function checkLimit(...args) {
  const { kind, windows } = limitWindows(...args)
  const checks = windows.slice(1).map((w,i) => {
    const per = median(windows.slice(Math.max(0,i+1-BEFORE),i+1).map(x => x.used/x.moved)), forecast = w.used/per
    return { time:w.time, forecast, actual:w.moved, close:Math.abs(forecast/w.moved-1)<=CLOSE }
  })
  const close = checks.filter(c => c.close).length
  return { kind, windows:windows.length, checks, close, state:checks.length<3 ? 'few' : close/checks.length>=0.75 ? 'fits' : 'loose' }
}

const html = value => String(value ?? '').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const num = n => n.toLocaleString('en-US')
const whole = n => n>0 && n<0.005 ? '&lt;1%' : n<1 && n>=0.995 ? '&gt;99%' : Math.round(100*n)+'%'
export const about = s => 'about '+whole(s.value)
export const range = s => whole(s.low)===whole(s.high) ? whole(s.low) : `${whole(s.low).replace(/%$/,'')}–${whole(s.high)}`
const day = time => new Date(time).toLocaleDateString('en-GB',{ day:'numeric', month:'short' })
const link = ([url,name]) => `<a href="${url}" target="_blank" rel="noreferrer">${name}</a>`

// The three steps, with how far the reader's own data has come. Shown wherever an estimate is.
export function progress(provider,check) {
  const n = check.checks.length, name = check.kind
  const dots = check.checks.slice(-20).map(c => `<i class="${c.close ? 'hit' : 'miss'}" title="${day(c.time)}: forecast ${Math.round(c.forecast)} points, really ${c.actual}"></i>`).join('')
  const verdict = check.state==='few' ? `<b>Too early to say.</b> ${n ? `Only ${n} check${n===1 ? '' : 's'} so far; it takes 3.` : 'No check was possible yet.'}`
    : check.state==='fits' ? `<b>${check.close} of ${n} forecasts came within 10%.</b> The prices explain your limit well.`
    : `<b>${check.close} of ${n} forecasts came within 10%.</b> The prices do not explain your limit steadily. The limit may have changed, or something outside these logs used it. Trust only big differences.`
  const more = provider==='Codex' ? 'Codex logs your limit with nearly every answer, so this step works from the first day. A new check is added each time your limit moves by 5 points or more in a new window.'
    : 'Claude Code’s log holds your limit only when you hit it. With <a href="/">the limit reading on Day</a> connected, a new check is added each time your limit moves by 5 points or more in a new window.'
  return `<ol class="est-steps"><li class="est-done"><h4>Tokens</h4><b>Exact</b><p>Counted from your log. Always there.</p></li>
<li class="est-done"><h4>Estimated usage</h4><b>A range</b><p>Tokens × published price. Always there. More data does not make this range smaller.</p></li>
<li class="${check.state==='fits' ? 'est-done' : 'est-open'}"><h4>Checked against your ${name} limit</h4><b>${n ? `${n} check${n===1 ? '' : 's'}` : 'Not yet'}</b>${dots ? `<div class="est-dots" role="img" aria-label="${check.close} of ${n} forecasts within 10%">${dots}</div>` : ''}<p>${verdict}</p></li></ol>
<p class="est-small"><b>What grows over time:</b> only step 3. ${more} Black dot: within 10%. Empty dot: a miss.</p>`
}

const COLOR = { carried:'#d0d0d0', write:'#4d4d4d', fresh:'#8c8c8c', output:'#000' }
const stack = values => { const all = total(values) || 1; return `<div class="est-bar">${values.map((n,i) => `<i style="width:${(100*n/all).toFixed(2)}%;background:${COLOR[KINDS[i][0]]}"></i>`).join('')}</div>` }

// Tokens on one side, estimated usage on the other, for the same four kinds.
export function compare(usage,parts) {
  const tokens = KINDS.map(([key]) => usage[key]), all = total(tokens)
  return `<div class="est-two"><span>Tokens<small>exact</small></span>${stack(tokens)}<span>Usage<small>estimated</small></span>${stack(parts)}</div>
<table class="est"><tr><th>Kind of token</th><th>Tokens</th><th>Share of tokens</th><th>Estimated share of usage</th><th>Range</th></tr>${KINDS.map(([key,name],i) => {
    const s = share(parts.map((n,k) => k===i ? n : 0),parts)
    return `<tr><td><i style="background:${COLOR[key]}"></i>${name}</td><td>${num(tokens[i])}</td><td>${whole(all ? tokens[i]/all : 0)}</td><td><b>${tokens[i] ? about(s) : '0%'}</b></td><td>${tokens[i] ? range(s) : '–'}</td></tr>`
  }).join('')}</table>`
}

const left = unpriced => Object.entries(unpriced).map(([model,n]) => `<p class="est-small"><b>Left out:</b> ${num(n)} tokens of ${html(model)}. I have no published price for this model.</p>`).join('')

// The part of a conversation's page that turns its tokens into estimated usage.
export function usageSection(entry,entries,check) {
  const provider = entry.provider, own = callsOf(entry), { parts, unpriced } = weighAll(own,provider)
  const head = '<h2>From tokens to usage</h2><p class="lead">The tokens above are exact. How they use up your plan’s limit is not in the log and not published, so nobody can read off an exact share. This part is an estimate.</p>'
  if (!total(parts)) return `<section id="estimate">${head}${left(unpriced)}</section>`
  const priced = own.filter(({ call, turn }) => weigh(call,turn,provider)).map(x => x.call.usage)
  const usage = Object.fromEntries(KINDS.map(([key]) => [key,total(priced.map(u => u[key]))]))
  // Compare with everything logged on the day it began, call by call: work can pass midnight.
  const from = new Date(entry.start).setHours(0,0,0,0), next = new Date(from); next.setDate(next.getDate()+1)
  const today = entries.filter(e => e.provider===provider && e.end>=from && e.start<next).flatMap(callsOf).filter(x => x.call.time>=from && x.call.time<next)
  const mine = weighAll(today.filter(x => x.entry===entry),provider).parts, s = share(mine,weighAll(today,provider).parts)
  const read = entry.turns.flatMap(t => t.readings).filter(r => r.primary).sort((a,b) => a.time-b.time), a = read[0]?.primary, b = read.at(-1)?.primary
  const same = read.length>1 && Math.abs(a.reset-b.reset)<600000 && b.used>=a.used
  const [,sourceName] = SOURCE[provider]
  return `<section id="estimate">${head}
<div class="est-top"><div><h3>Estimated</h3><p class="est-n">${about(s)}</p><p>of all ${provider} use logged on ${day(entry.start)}. Range: <b>${range(s)}</b>.</p></div>
<div><h3>Measured by ${provider}</h3>${same ? `<p class="est-n">${a.used}% → ${b.used}%</p><p>Your 5-hour limit while this ran. It counts everything on your account, so this conversation cannot have used much more than that.</p>` : '<p>No limit readings from the start to the end of this conversation.</p>'}</div></div>
${compare(usage,parts)}${left(unpriced)}
<p class="est-small"><b>How:</b> tokens × price from ${link([SOURCE[provider][0],sourceName])}, read ${READ}. The range shows what happens if each kind of token counts for anything from half to twice its price. <a href="/how-it-works${provider==='Codex' ? '' : '/claude'}#usage">See every step</a></p>
<h3>How far this estimate has been checked</h3>${progress(provider,check)}</section>`
}

// Part 3 of How it works: the same steps on one real AI call.
export function explain(provider,model,usage) {
  const [name,,fresh,output,cached] = rate(provider,model), claude = provider==='Claude Code', [url,source,unit] = SOURCE[provider]
  const price = { carried:cached, write:claude ? 2*fresh : fresh, fresh, output }, parts = weigh({ usage },{ model },provider), all = total(parts)
  const small = n => n.toLocaleString('en-US',{ maximumFractionDigits:claude ? 4 : 2, minimumFractionDigits:claude ? 4 : 2 })
  const rows = KINDS.map(([key,label],i) => [key,label,usage[key],price[key],parts[i],share(parts.map((n,k) => k===i ? n : 0),parts)]).filter(r => r[2])
  const example = rows.reduce((a,b) => b[2]>a[2] ? b : a)
  return `<section class="est-page" id="usage"><h2>3. From tokens to usage: an estimate</h2>
<p class="lead">The token counts above are exact. This part cannot be. No log says how much of your limit a conversation or a kind of token used, and ${claude ? 'Anthropic' : 'OpenAI'} does not publish the formula. Here is the closest honest answer, step by step.</p>
<div class="est-know"><div><h3>In your log: exact</h3><p>Tokens of every AI call, by kind and by model.</p><p>${claude ? 'The moment you hit your limit. The percentage in between is there only if you connect the limit reading.' : 'Your limit percentage, in whole percent, with nearly every answer. It covers your whole account.'}</p></div>
<div class="dot"><h3>Worked out: a range</h3><p>Estimated share of usage, for each conversation and kind of token.</p></div>
<div class="none"><h3>Not knowable</h3><p>The exact share of your limit that one conversation or one kind of token used.</p><p>Use outside these logs, such as ${claude ? 'Claude' : 'ChatGPT'} on the web, which counts toward the same limit.</p></div></div>
<h3>Step 1. Multiply tokens by their published price</h3><p>One real AI call, ${name}. Prices are in ${unit} per million tokens.</p>
<table class="est"><tr><th>Kind of token</th><th>Tokens (exact)</th><th>Price</th><th>Tokens × price</th></tr>${rows.map(([key,label,n,p,w]) => `<tr><td><i style="background:${COLOR[key]}"></i>${label}</td><td>${num(n)}</td><td>× ${p}</td><td>${small(w)}</td></tr>`).join('')}
<tr class="est-sum"><td>Together</td><td>${num(total(rows.map(r => r[2])))}</td><td></td><td>${small(all)}</td></tr></table>
<p class="est-small">This is not your bill. The price only says how much one kind of token weighs against another.</p>
<h3>Step 2. Turn that into a share, with a range</h3>${compare(usage,parts)}
<p>${example[1]} is ${whole(example[2]/total(rows.map(r => r[2])))} of the tokens but ${about(example[5])} of the estimated usage. Your limit may not follow the prices exactly. So the range shows what happens if each kind of token counts for anything <b>from half to twice its price</b>. That width is my assumption, not a published fact. How models compare with each other is taken from the prices as it is.</p>
<h3>Step 3. Check it against your real limit</h3>
<p>Say your limit moved 20 points in one 5-hour window, and 30 in the next. The app looks at up to ${BEFORE} earlier windows to see how much priced use made one point. From that it forecasts the next window, then compares the forecast with what your limit really did. If the prices were a bad guide, the forecasts would miss.</p>
<div data-estimate="${provider}"><p>Reading your local logs…</p></div>
<details class="raw"><summary>All prices the app uses</summary><p>From ${link([url,source])}, read ${READ}. In ${unit} per million tokens.</p>
<table class="est"><tr><th>Model</th><th>Cached context</th>${claude ? '<th>Cache write, 5 minutes</th><th>Cache write, 1 hour</th>' : ''}<th>New input</th><th>Output</th></tr>${RATES[provider].map(([label,,f,o,c]) => `<tr><td>${label}</td><td>${c}</td>${claude ? `<td>${+(1.25*f).toFixed(3)}</td><td>${2*f}</td>` : ''}<td>${f}</td><td>${o}</td></tr>`).join('')}</table>
<p class="est-small">${claude ? 'Haiku 5.5 costs five times as much when a prompt is over 100,000 tokens. Fast mode costs twice as much. ' : ''}A model without a price here is left out of the estimate, and the page says so.</p></details></section>`
}

// How it works is drawn without the reader's logs, so this adds their own progress.
if (globalThis.document) for (const box of document.querySelectorAll('[data-estimate]')) fetch('/entries').then(r => r.json()).then(({ entries, claudeReadings, limitHits }) => {
  box.innerHTML = progress(box.dataset.estimate,checkLimit(entries,box.dataset.estimate,claudeReadings,limitHits))
}).catch(() => { box.innerHTML = '<p>Your logs could not be read. Reload to try again.</p>' })
