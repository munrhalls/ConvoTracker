import { readFileSync } from 'node:fs'
import { KIND_KEYS, moneyParts } from './costs.mjs'
import { COLORS, NAMES } from './costs-page.mjs'
import { PRICES, READ, SOURCE, weigh, CREDITS_PER_DOLLAR, rate } from './estimate.mjs'

// The worked example of How it works, for both tools. Every number is worked out here from recorded
// token counts and the price list, with the same code that prices the reader's own calls.
const num = n => n.toLocaleString('en-US')
const add = list => list.reduce((a,b) => a+b,0)
export const count = (n,name) => n+' '+name+(n===1 ? '' : 's')
export function share(part,whole) {
  const value = 100*part/whole
  return part && value<0.05 ? '&lt;0.1%' : value.toFixed(1)+'%'
}
// Small example, small amounts: four decimals everywhere, so that every sum can be followed.
const DIGITS = 4
const money = (parts,total) => moneyParts(parts,total,DIGITS).map(text => text.replace('<','&lt;'))
const value = text => Number(text.replace(/[^\d.]/g,''))
const per = n => '$'+n.toFixed(2)

// The example file keeps [new input, cache write, cache read, output]. The app's order is that of KIND_KEYS.
const own = ([fresh,write,carried,output]) => ({ carried, write, fresh, output })
export const load = file => JSON.parse(readFileSync(new URL(file,import.meta.url),'utf8'))
export function example(data,provider) {
  const unit = provider==='Codex' ? CREDITS_PER_DOLLAR : 1
  const turns = data.turns.map((list,t) => { const calls = list.map((c,n) => { const usage = own(c.usage)
      return { ...c, n, usage, tokens:add(c.usage), parts:weigh({ usage },{ model:data.model },provider).map(x => x/unit) } })
    return { n:t, calls, ...total(calls) } })
  const [name,,fresh,output,carried] = rate(provider,data.model)
  return { provider, model:name, turns, calls:turns.flatMap(t => t.calls), ...total(turns), price:{ carried:carried/unit, write:(provider==='Codex' ? fresh : 2*fresh)/unit, fresh:fresh/unit, output:output/unit } }
}
function total(items) {
  const parts = KIND_KEYS.map((_,i) => add(items.map(x => x.parts[i]))), usage = Object.fromEntries(KIND_KEYS.map(key => [key,add(items.map(x => x.usage[key]))]))
  return { parts, usage, cost:add(parts), tokens:add(items.map(x => x.tokens)) }
}

const wedge = (from,fill,line) => `<svg class="wedge" data-from="${from}" data-fill="${fill}" data-line="${line}"></svg>`
const level = (color,name,detail,segments,from) => `<div class="lvl"><div class="name" style="background:${color}">${name}<small>${detail}</small></div><div class="bar_h">${segments}</div><p class="from">${from}</p></div>`
const term = (name,big,small,kind = '',style = '') => `<div class="term ${kind}" style="${style}"><small>${name}</small><b>${big}</b><small>${small}</small></div>`
const plus = '<span class="op">+</span>'
const sum = (terms,color,name,big,from) => `<div class="eq"><div class="terms">${terms.join(plus)}</div><span class="op">=</span><div class="res" style="background:${color}"><span>${name}</span><b>${big}</b></div></div><p class="from">${from}</p>`
const ink = key => key==='write' || key==='output' ? '#fff' : '#000'

// Part 1: from the whole conversation down to one call, then the sums back up. `T` and `C` pick the turn and the call.
export function anatomy(f,{ T, C, fields, after }) {
  const turn = f.turns[T], call = turn.calls[C], tool = c => c.tools.length ? 'Tool: '+c.tools.join(', ') : 'No tool'
  const [whole] = money([f.cost],f.cost), turns = money(f.turns.map(t => t.cost),f.cost), calls = money(turn.calls.map(c => c.cost ?? add(c.parts)),value(turns[T])), kinds = money(call.parts,value(calls[C])), callCost = add(call.parts)
  // Twelve calls do not fit one line, so the middle ones stand together.
  const long = turn.calls.length>6, cents = list => '$'+(add(list.map(value))).toFixed(DIGITS)
  const line = turn.calls.map((c,i) => term('AI call '+(i+1),calls[i],num(c.tokens)+' tokens','call'))
  const few = long ? [...line.slice(0,3),term(`Calls 4–${line.length-1}`,cents(calls.slice(3,-1)),num(add(turn.calls.slice(3,-1).map(c => c.tokens)))+' tokens','call'),line.at(-1)] : line
  return `<div class="sec" id="derived"><div class="side">Where the dollars went</div><div>
<div class="key"><b>From the log:</b> how many tokens of each kind.<br><b>From ${SOURCE[f.provider][1]}:</b> the price of each kind, read ${READ}.<br><b>Worked out:</b> everything else, by multiplying and adding.</div>
${level('#000','Conversation',`${whole}<br>${num(f.tokens)} tokens`,f.turns.map((t,i) => `<div class="seg ${i===T ? 'sel' : ''}" style="flex:${t.cost*1e4} 1 0;min-width:74px!important;"><b>Turn ${i+1}</b><span>${turns[i]}<br>${share(t.cost,f.cost)}</span></div>`).join(''),'A turn is one prompt and every AI call that it caused.')}
${wedge('.seg.sel','#ececec','#4d4d4d')}
${level('#4d4d4d','Turn '+(T+1),`${turns[T]}<br>${count(turn.calls.length,'AI call')}`,turn.calls.map((c,i) => `<div class="seg call ${i===C ? 'pick' : ''}" style="flex:${add(c.parts)*1e4} 1 0;min-width:60px!important;"><b>${long ? '' : 'AI call '}${i+1}</b><span>${calls[i]}${long ? '' : '<br>'+tool(c)}</span></div>`).join(''),long ? 'AI calls 1 to '+turn.calls.length+'. An AI call is one request to the model.' : 'An AI call is one request to the model.')}
${wedge('.seg.pick','#e0e0e0','#757575')}
${level('#757575','AI call '+(C+1),`${calls[C]}<br>${num(call.tokens)} tokens`,KIND_KEYS.map((key,i) => call.parts[i] && `<div class="seg" style="flex:${call.parts[i]*1e4} 1 0;min-width:120px!important;background:${COLORS[key]};color:${ink(key)}"><b>${NAMES[key]}</b><span>${kinds[i]}<br>${num(call.usage[key])} tokens</span>${key==='output' && call.thinking ? `<div class="reason">of that, thinking: ${num(call.thinking)}</div>` : ''}</div>`).filter(Boolean).join(''),fields)}
<p class="intro wide">Box widths follow dollars. Very small parts are widened so that they can be read.</p>
<div class="calc"><h3>Tokens × price = dollars</h3>
${sum(KIND_KEYS.map((key,i) => term(NAMES[key],kinds[i],`${num(call.usage[key])} × ${per(f.price[key])}`,'',`background:${COLORS[key]};color:${ink(key)}`)),'#757575','AI call '+(C+1),calls[C],`${f.model}. Prices are for one million tokens. The four kinds do not overlap.`)}
${sum(few,'#4d4d4d','Turn '+(T+1),turns[T],'The AI calls added up.')}
<div class="terms all">${f.turns.map((t,i) => term('Turn '+(i+1),turns[i],'',i===T ? 'sel' : '')).join(plus)}</div><div class="op down_eq">=</div>
<div class="total"><span>The whole conversation</span><b>${whole}</b></div><p class="from">Estimated cost at list price. Not your bill, not your limit. ${after}</p></div></div></div>`
}

const stack = values => { const all = add(values); return `<div class="stk">${KIND_KEYS.map((key,i) => `<i style="width:${(100*values[i]/all).toFixed(3)}%;background:${COLORS[key]}"></i>`).join('')}</div>` }
const legend = `<div class="leg">${KIND_KEYS.map(key => `<span><i style="background:${COLORS[key]}"></i>${NAMES[key]}</span>`).join('')}</div>`
// Part 2: every call in order, then what makes cache read cheap or dear.
export function growth(f,cards) {
  const step = 1000/f.calls.length, most = Math.max(...f.calls.map(c => add(c.parts))), read = add(f.calls.map(c => c.usage.carried))
  let n = 0
  const bars = f.turns.map(t => { const from = n
    const drawn = t.calls.map(c => { const x = n++*step; let y = 230
      return KIND_KEYS.map((key,i) => { const height = 220*c.parts[i]/most; y -= height; return height ? `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${(step*.82).toFixed(1)}" height="${height.toFixed(1)}" fill="${COLORS[key]}"/>` : '' }).join('') }).join('')
    const a = from*step, b = n*step-step*.18
    return `${drawn}<path d="M${a.toFixed(1)} 236H${b.toFixed(1)}" stroke="#000" stroke-width="1.5"/><text x="${((a+b)/2).toFixed(1)}" y="254" text-anchor="middle" font-size="14">T${t.n+1}</text>` }).join('')
  const two = (title,values) => `<div class="sh"><h5>${title}</h5>${stack(values)}<p>${KIND_KEYS.map((key,i) => `<span><i style="background:${COLORS[key]}"></i>${NAMES[key]} <b>${share(values[i],add(values))}</b></span>`).join('')}</p></div>`
  return { lead:`Most of it comes from the cache. In this example cache read is <b>${share(read,f.tokens)} of the tokens</b>, but <b>${share(f.parts[0],f.cost)} of the dollars</b>.`,
    body:`<div class="sec" id="growth"><div class="side">Every AI call, in order</div><div>${legend}
<svg class="calls" viewBox="0 0 1000 262" role="img" aria-label="The cost of every AI call of the example, in order, by turn">${bars}</svg>
<h3 class="q">When is a token cheap, and when is it dear?</h3><div class="three">${cards.map(([title,big,text,from]) => `<div><h4>${title}</h4><strong>${big}</strong><p>${text}</p><p class="from">${from}</p></div>`).join('')}</div>
<div class="weigh">${two('The whole conversation in tokens',KIND_KEYS.map(key => f.usage[key]))}${two('The same conversation in dollars',f.parts)}</div></div></div>` }
}

// Part 3: what dollars can and cannot say about a limit. The measured figures are those of the Research page.
export function why(provider) {
  const { rows } = load('research.json'), at = key => { const row = rows.find(r => r.key===key); return { ...row, mean:add(row.samples)/row.samples.length } }, low = at('text-low'), high = at('cache-read'), most = high.mean
  const bar = (row,color) => `<div class="one"><span>${row.mostly[0].toUpperCase()+row.mostly.slice(1)}</span><div><i style="width:${(100*row.mean/most).toFixed(1)}%;background:${color}"></i></div><strong>$${row.mean.toFixed(2)}</strong></div>`
  const card = (title,text) => `<div><h4>${title}</h4><p>${text}</p></div>`
  return `<section class="est-page" id="why"><h2>3. Why dollars stand in for usage</h2>
<p class="lead">A limit is shown as a percentage, and how it is worked out is not published. Dollars at list price can be worked out from your own log, and anyone can check them.</p>
<h3 class="est-q">What 1% of my 5-hour limit cost</h3>
<div class="est-box ones">${bar(low,COLORS.output)}${bar(at('cache-write'),COLORS.write)}${bar(high,COLORS.carried)}</div>
<p class="est-small est-mid">Measured with Claude Code on Sonnet 5.6, on one evening, 24 December 2026.${provider==='Codex' ? ' Codex was not measured.' : ''}</p>
<div class="est-four">${card('Exact','The tokens in the log, and their dollars at list price.')}${card('Measured',`1% of the limit cost from $${low.mean.toFixed(2)} to $${high.mean.toFixed(2)}, depending on the kind of token.`)}
${card('What that means','The same dollars can use up to about twice as much of the limit, depending on the kinds of token. One model, one evening.')}${card('Unknown','What percentage of your limit a conversation used. The app never shows one.')}</div>
<p class="est-mid"><a class="go" data-ctl="internal" href="/research">I tried to calculate your limit. Here is what happened →</a></p>
${prices(provider)}</section>`
}

// Every price in the app, for the reader to compare with the official list.
export function prices(provider) {
  const claude = provider==='Claude Code', [url,source] = SOURCE[provider], unit = claude ? 1 : CREDITS_PER_DOLLAR, show = n => '$'+(+(n/unit).toFixed(4)).toLocaleString('en-US',{ minimumFractionDigits:2, maximumFractionDigits:4 })
  return `<details class="raw"><summary data-ctl="details">All prices the app uses</summary><p>From <a data-ctl="external" href="${url}" target="_blank" rel="noreferrer">${source}</a>, read ${READ}. In dollars per million tokens.${claude ? '' : ' OpenAI’s rate card is in credits. 25 credits are 1 dollar on OpenAI’s own price lists.'}</p>
<table class="est"><tr><th>Model</th><th>Cache read</th>${claude ? '<th>Cache write, 5 minutes</th><th>Cache write, 1 hour</th>' : ''}<th>New input</th><th>Output</th></tr>${PRICES[provider].map(([label,,fresh,output,carried]) => `<tr><td>${label}</td><td>${show(carried)}</td>${claude ? `<td>${show(1.25*fresh)}</td><td>${show(2*fresh)}</td>` : ''}<td>${show(fresh)}</td><td>${show(output)}</td></tr>`).join('')}</table>
<p class="est-small">${claude ? 'Haiku 5.5 costs five times as much when a prompt is over 100,000 tokens. Fast mode costs twice as much. ' : 'The rate card has no price for a cache write, so one would count as new input. '}Tokens of a model that is not in this list get no dollars, and the app says so.</p></details>`
}
