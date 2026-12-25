import { checkPage } from './page-check.mjs'
import { dollars, KIND_KEYS, money, moneyParts, ORDERS, price, priceRows, share } from './costs.mjs'
import { issueValues, reason } from './checks.mjs'
import { COLORS, LABEL, NAMES } from './costs-page.mjs'
import { READ, SOURCE } from './estimate.mjs'

// The page of one conversation: what it cost, and what made it cost that. It opens on the turn,
// AI call or kind of token that was clicked. What is open is in the address.
export const html = value => String(value ?? '').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
export const num = n => n.toLocaleString('en-US')
export const count = (n,name) => num(n) + ' ' + name + (n===1 ? '' : 's')
// Never round a real amount to nothing, or a part to the whole.
export function percent(part,whole) {
  const value = whole ? 100*part/whole : 0
  if (part>0 && value<0.05) return '&lt;0.1%'
  if (part<whole && value>=99.95) return '&gt;99.9%'
  return value.toFixed(1)+'%'
}

// Every turn and call with its cost, in log order.
export function costed(entry) {
  const turns = entry.turns.map((turn,index) => {
    const calls = turn.calls.map((call,n) => ({ call, turn, n, ...price([{ parts:dollars(call,turn,entry.provider), tokens:call.usage.total }]) }))
    return { turn, index, calls, ...price(calls) }
  })
  return { turns, ...price(turns.flatMap(t => t.calls)) }
}
// Without any known price the page can only compare tokens, and says so.
// Every item of a conversation with its cost, and how to size and print one.
export function allCosts(entry) {
  const all = costed(entry), u = unit(all)
  return { ...all, priced:Boolean(all.cost), of:u.of, show:i => u.show(all.cost ? i.cost ?? 0 : i.tokens) }
}
const unit = all => all.cost ? { of:i => i.cost ?? 0, show:n => money(n) } : { of:i => i.tokens, show:n => num(n)+' tokens' }
export const biggest = (items,of) => items.reduce((best,item,i) => of(item)>of(items[best]) ? i : best,0)
const SORTS = { costliest:(a,b) => b-a, cheapest:(a,b) => a-b }
// Positions of the items in the chosen order.
const arrange = (items,order,of) => { const list = items.map((_,i) => i); return SORTS[order] ? list.sort((a,b) => SORTS[order](of(items[a]),of(items[b])) || a-b) : list }

// Boxes that fit the narrowest bar (736px at a 960px window). The biggest items
// in range keep their own box; the rest merge with their neighbours.
const BAR = 730
export function boxes(values,picked,[from,to] = [0,values.length-1],show = money) {
  function layout(own) {
    const list = []
    for (let i=0; i<values.length; i++) {
      const last = list.at(-1)
      if (last && !own.has(i) && !own.has(i-1) && i!==from && i!==to+1) {
        last.to = i
        last.total += values[i]
      } else list.push({ from:i, to:i, total:values[i] })
    }
    // Room for the whole number on one line. The open box has a thicker border.
    for (const box of list) box.min = Math.max(box.from===box.to ? 71 : Math.max(95,78+6*`${box.from+1}${box.to+1}`.length),9*show(box.total).length+9)+(box.from===picked && box.to===picked ? 7 : 0)
    return list
  }
  const own = new Set([picked])
  let result = layout(own)
  for (const i of values.map((_,i) => i).slice(from,to+1).sort((a,b) => values[b]-values[a])) {
    own.add(i)
    const next = layout(own)
    if (next.reduce((n,box) => n+box.min,0)>BAR) break
    result = next
  }
  return result
}

// Address: ?turn=4&call=2&order=costliest&scope=call. Ranges say which merged box is open.
export function read(search,entry) {
  const q = new URLSearchParams(search), all = costed(entry), of = unit(all).of, whole = (name,max) => { const n = Number(q.get(name)); return Number.isInteger(n) && n>=1 && n<=max ? n-1 : undefined }
  const range = (name,max) => { const [a,b] = (q.get(name) ?? '').split('-').map(Number); return a>=1 && b>a && b<=max ? [a-1,b-1] : undefined }
  const turn = whole('turn',all.turns.length) ?? biggest(all.turns,of), calls = all.turns[turn].calls
  const call = whole('call',calls.length)
  return { all, order:ORDERS.includes(q.get('order')) ? q.get('order') : 'chronological', turn, call:call ?? biggest(calls,of), turns:range('turns',all.turns.length), calls:range('calls',calls.length),
    kind:KIND_KEYS.includes(q.get('kind')) ? q.get('kind') : undefined, scope:['conversation','turn','call'].includes(q.get('scope')) ? q.get('scope') : call===undefined ? 'turn' : 'call' }
}
const write = s => {
  const q = new URLSearchParams({ turn:s.turn+1 })
  if (s.call!==undefined) q.set('call',s.call+1)
  if (s.order!=='chronological') q.set('order',s.order)
  for (const key of ['turns','calls']) if (s[key]) q.set(key,s[key].map(i => i+1).join('-'))
  if (s.kind) q.set('kind',s.kind)
  if (s.scope) q.set('scope',s.scope)
  return '?'+q
}
const link = (ctl,s,label,attrs = '') => `<a data-ctl="${ctl}" href="${html(write(s))}"${attrs}>${label}</a>`
export const n = (key,text) => `<span data-n="${key}">${html(text)}</span>`

function bar(items,s,name,total,u) {
  const turns = name==='Turn', order = arrange(items,s.order,u.of), values = order.map(i => u.of(items[i])), picked = order.indexOf(turns ? s.turn : s.call), range = turns ? s.turns : s.calls
  return boxes(values,picked,range,u.show).map(({ from, to, total:value, min }) => {
    const own = order.slice(from,to+1), group = from!==to, on = from===picked && !group, best = own[biggest(own,i => u.of(items[i]))]
    const next = turns ? { ...s, turn:best, call:undefined, calls:undefined, scope:'turn', turns:group ? [from,to] : s.turns } : { ...s, call:best, scope:'call', calls:group ? [from,to] : s.calls }
    const label = !group ? `${name} ${own[0]+1}` : s.order==='chronological' ? `${name}s ${own[0]+1}–${own.at(-1)+1}` : count(own.length,name.toLowerCase())
    const key = (turns ? 'cost@' : `cost@${s.turn}@`)+own.join()
    return link(turns ? 'turnbox' : 'callbox',next,`<b>${label}</b>${n(key,u.show(value))}<small>${html(share(value,total))}</small>`,
      ` class="seg${group ? ' grp' : turns ? '' : ' call'}${on ? turns ? ' sel' : ' pick' : ''}"${on ? ' aria-current="true"' : ''} style="flex:${Math.max(value/total*1000,.001) || .001} 1 0;min-width:${min}px!important"`)
  }).join('')
}
const level = (color,name,detail,content) => `<div class="lvl"><div class="name" style="background:${color}">${name}<small>${detail}</small></div><div class="bar_h">${content}</div></div>`
const wedge = (from,fill,line) => `<svg class="wedge" data-from="${from}" data-fill="${fill}" data-line="${line}"></svg>`

// The reader knows a turn by what they typed, not by its number.
export const asked = turn => turn.prompt ? '“'+html(turn.prompt)+'”' : 'No typed prompt in the log'
const ORDER_NAMES = { costliest:'Costliest', cheapest:'Cheapest', chronological:'Chronological' }

function anatomy(entry,s) {
  const { all } = s, u = unit(all), turn = all.turns[s.turn], call = turn.calls[s.call]
  const parts = call && (all.cost ? moneyParts(call.parts,call.cost ?? 0) : KIND_KEYS.map(key => num(call.call.usage[key]))), sizes = call && (all.cost ? call.parts : KIND_KEYS.map(key => call.call.usage[key])), whole = call && u.of(call)
  const third = !call ? '' : wedge('.pick','#e0e0e0','#757575')+level('#757575',`AI call ${s.call+1}`,n(`cost@${s.turn}@${s.call}`,u.show(whole)),
    KIND_KEYS.map((key,i) => sizes[i] ? `<div class="seg kind${s.kind===key ? ' lit' : ''}" style="flex:${sizes[i]/whole*1000} 1 0;min-width:92px!important;background:${COLORS[key]};color:${key==='write' || key==='output' ? '#fff' : '#000'}"><b>${NAMES[key]}</b>${n(`${all.cost ? 'cost' : 'tok'}@${s.turn}@${s.call}@${key}`,parts[i])}</div>` : '').join('') || '<div class="seg" style="flex:1">No tokens</div>')
  return `<nav class="order" aria-label="Order of turns and AI calls">${ORDERS.map(o => link('order',{ ...s, order:o, turns:undefined, calls:undefined },ORDER_NAMES[o],o===s.order ? ' class="on" aria-current="true"' : '')).join('')}</nav><p class="ask"><b>Turn ${s.turn+1}</b><q title="${html(turn.turn.prompt)}">${asked(turn.turn)}</q><a data-ctl="openturn" href="/conversations/${encodeURIComponent(entry.id)}/${entry.start}/turns/${s.turn+1}">Open this turn →</a></p>`+
    level('#000','Conversation',n('cost@*',u.show(u.of(all))),bar(all.turns,s,'Turn',u.of(all),u))+
    wedge('.sel','#ececec','#4d4d4d')+
    level('#4d4d4d',`Turn ${s.turn+1}`,n(`cost@${s.turn}`,u.show(u.of(turn))),call ? bar(turn.calls,s,'Call',u.of(turn),u) : '<div class="seg" style="flex:1">The log has no AI calls for this turn.</div>')+third
}

const times = x => { const v = x<10 && Math.abs(x-Math.round(x))>.05 ? x.toFixed(1) : num(Math.round(x)); return v+'×' }
const perMillion = p => '$'+p.toLocaleString('en-US',{ minimumFractionDigits:2, maximumFractionDigits:4 })
// tokens x price = dollars, for the open call, its turn or the whole conversation.
function sums(entry,s) {
  const { all } = s, turn = all.turns[s.turn], call = turn.calls[s.call], scope = s.scope==='call' && !call ? 'turn' : s.scope
  const own = scope==='conversation' ? all.turns.flatMap(t => t.calls) : scope==='turn' ? turn.calls : [call], key = scope==='conversation' ? '*@*' : scope==='turn' ? s.turn+'@*' : s.turn+'@'+s.call
  const names = { conversation:'Conversation', turn:'Turn '+(s.turn+1), call:'AI call '+(s.call+1) }, [url,source] = SOURCE[entry.provider]
  return `<nav class="order" aria-label="What the sum is for">${Object.entries(names).filter(([k]) => k!=='call' || call).map(([k,label]) => link('scope',{ ...s, scope:k },label,k===scope ? ' class="on" aria-current="true"' : '')).join('')}</nav>
${priceTable(entry,own,key,names[scope],s.kind)}
<p class="label">Prices from <a data-ctl="external" href="${url}" target="_blank" rel="noreferrer">${source}</a>, read ${READ}.${entry.provider==='Codex' ? ' 25 credits are 1 dollar.' : ''}</p>`
}
// `key` says in data-n which calls these are. `lit` marks one kind of token.
export function priceTable(entry,own,key,name,lit) {
  const total = price(own), { rows, unpriced } = priceRows(own,entry.provider), shown = moneyParts(rows.map(r => r.dollars)), low = Math.min(...rows.map(r => r.price)), models = new Set(rows.map(r => r.model)).size
  return `<table class="sums"><thead><tr><th>Kind of token</th><th>Tokens</th><th>× price per million</th><th>= dollars</th><th>One token costs</th></tr></thead><tbody>${rows.map((r,i) => `<tr${lit===r.kind ? ' class="lit"' : ''}><td><i style="background:${COLORS[r.kind]}"></i>${NAMES[r.kind]}${models>1 || r.note ? `<small>${[models>1 && r.model,r.note].filter(Boolean).join(', ')}</small>` : ''}</td><td>${n(`row@${key}@${i}@tokens`,num(r.tokens))}</td><td>${n(`row@${key}@${i}@price`,perMillion(r.price))}</td><td><b>${n(`row@${key}@${i}@dollars`,shown[i])}</b></td><td>${times(r.price/low)}</td></tr>`).join('')}
${unpriced.map(([model,tokens]) => `<tr><td>${html(model)}<small>no known price</small></td><td>${num(tokens)}</td><td>–</td><td>–</td><td>–</td></tr>`).join('')}</tbody>
<tfoot><tr><td>${name}</td><td>${n('tok@'+key,num(total.tokens))}</td><td></td><td><b>${n('sum@'+key,money(total.cost))}</b></td><td></td></tr></tfoot></table>`
}

// Every AI call as one bar, in the order they ran. The open turn is dark, the others are faded.
function growth(s) {
  const { all } = s, calls = all.turns.flatMap(t => t.calls.map(c => ({ ...c, index:t.index }))), u = unit(all), most = Math.max(...calls.map(u.of)), step = 1000/Math.max(40,calls.length)
  return `<svg class="every" viewBox="0 0 1000 190" role="img" aria-label="The cost of every AI call, in order">${calls.map((c,i) => {
    let y = 180
    const sizes = all.cost ? c.parts : KIND_KEYS.map(key => c.call.usage[key])
    return `<a data-ctl="callbox" tabindex="-1" href="${html(write({ ...s, turn:c.index, call:c.n, scope:'call', turns:undefined, calls:undefined }))}"${c.index===s.turn ? '' : ' class="faded"'}><title>Turn ${c.index+1}, AI call ${c.n+1}: ${u.show(u.of(c))}</title><rect class="hit" x="${(i*step).toFixed(2)}" y="0" width="${step.toFixed(2)}" height="180"/>${KIND_KEYS.map((key,k) => {
      const height = 172*sizes[k]/most
      y -= height
      return height>0 ? `<rect x="${(i*step).toFixed(2)}" y="${y.toFixed(2)}" width="${(step*.82).toFixed(2)}" height="${height.toFixed(2)}" fill="${COLORS[key]}"/>` : ''
    }).join('')}</a>`
  }).join('')}<path d="M0 180.5H1000" stroke="#000"/></svg>`
}

export const clock = time => new Date(time).toTimeString().slice(0,5)
function span({start,end}) {
  const day = time => new Date(time).toLocaleDateString('en-GB',{weekday:'short',day:'numeric',month:'short'}).replace(',','')+' '
  return day(start)===day(end) ? day(start)+clock(start)+' – '+clock(end) : day(start)+clock(start)+' – '+day(end)+clock(end)
}
export const name = entry => [entry.project,entry.title].filter(Boolean).join(' · ')

const STAGES = [['call','Log line → AI call','Each call is counted once. Its token types, thinking, total and tool calls.'],
  ['turn','AI call → turn','Each call is in the right turn. The turn’s sums, start and end.'],
  ['conversation','Turn → conversation','Each turn is in the right conversation. Its sums, start and end.'],
  ['period','Conversation → period','The tokens it has in the list of each day and each period it falls in.'],
  ['page','Numbers on this page','Every dollar and token number you see here. Dollars are calculated again from the tokens in the log.']]
const FIELDS = { total:'total', carried:'cache read', write:'cache write', fresh:'new input', output:'output', reasoning:'thinking', thinking:'thinking' }
const WRONG = 12

// What the check found for this conversation. `page` is what checkPage() read back.
// `inside` is the same text in the box that the button opens, so without the button.
export function checkPanel(entry,check,page,inside) {
  if (!check) return ''
  const wrong = [...check.wrong,...(page?.wrong ?? [])], stages = { ...check.stages, ...(page && { page:page.compared }) }
  const compared = check.compared+(page?.compared ?? 0)
  const numbers = wrong.filter(i => i.actual !== undefined), other = [...new Set(wrong.filter(i => i.actual === undefined).map(i => reason(i.rule)+(i.line ? ' Log line '+num(i.line)+'.' : '')))]
  const where = i => [i.turn && 'Turn '+i.turn,i.call && 'AI call '+i.call,i.stage==='period' && 'Period '+i.period,FIELDS[i.field] ?? i.field].filter(Boolean).join(' · ')
  const table = list => `<table class="wrong"><tr><th>Wrong number</th><th>This app</th><th>The log</th><th>Log line</th></tr>${list.map(i => {
    const [app,log] = issueValues(i)
    return `<tr><td>${html(where(i))}<small>${reason(i.rule)}</small></td><td>${html(app)}</td><td>${html(log)}</td><td>${i.line ? num(i.line) : '–'}</td></tr>`
  }).join('')}</table>`
  // One mistake makes every sum above it wrong. The earliest stage shows where it began.
  const stage = i => i.rule==='page' ? 'page' : i.stage
  const began = STAGES.find(([key]) => numbers.some(i => stage(i)===key))?.[0], first = numbers.filter(i => stage(i)===began).slice(0,WRONG), rest = numbers.filter(i => !first.includes(i))
  const tables = numbers.length ? table(first)+(rest.length ? `<details class="rest"><summary data-ctl="details">Show ${count(rest.length,'more wrong number')}, such as sums made from ${first.length===1 ? 'this one' : 'these'}</summary>${table(rest)}</details>` : '') : ''
  const [state,head] = numbers.length ? ['bad',`⚠ ${count(numbers.length,'wrong number')} found. Do not trust this conversation’s numbers.`]
    : wrong.length ? ['bad','⚠ The log has a problem, so these numbers may be wrong.']
    : !check.source ? ['part','These numbers could not be checked.'] : ['ok','✓ No wrong number found.']
  const text = !check.source && !wrong.length ? 'This log is in an old format with no record for each AI call, so there is nothing to compare with.'
    : `${count(compared,'number')} compared with the log${check.missing ? `, and ${count(check.missing,'number')} that the log does not give` : ''}.`
  return `<section id="check" class="${state}"><p><b>${head}</b> ${text}</p>${inside ? '' : '<p><button type="button" class="cta" data-ctl="check">Check these numbers</button></p>'}${other.map(t => `<p>${t}</p>`).join('')}${tables}
<details class="what"><summary data-ctl="details">What was checked, and what cannot be</summary>
<p>The app tries to prove its own numbers wrong. A second reader, with its own code, reads the same log and follows each AI call up to this page. Any difference is shown here.</p>
<table>${STAGES.map(([key,name,what]) => {
    const bad = wrong.filter(i => stage(i)===key).length
    return `<tr><td><b>${name}</b><small>${what}</small></td><td>${stages[key] ? num(stages[key])+' compared' : 'nothing to compare'}</td><td>${bad ? '<b>'+num(bad)+' wrong</b>' : stages[key] ? '0 wrong' : ''}</td></tr>`
  }).join('')}</table>
<p><b>What this cannot prove.</b> An AI call that was never logged leaves no trace. If both readers misunderstand the log in the same way, neither notices.${
    entry.provider==='Codex' ? ' Codex’s own running total is compared too, so a call missing between two others would show.' : ' Background use has only one record, a sum per session, so there is nothing to compare it with.'}</p></details></section>`
}

export function conversation(entry,s,check,page) {
  const { all } = s, calls = all.turns.flatMap(t => t.calls), models = [...new Set(calls.map(c => c.call.model ?? c.turn.model).filter(Boolean))].join(', ')
  const facts = [entry.project,entry.provider,models,count(entry.turns.length,'turn'),count(calls.length,'AI call')].filter(Boolean).map(html).join(' · ')
  const head = `<h1>${html(entry.title || entry.id)}</h1><p class="meta">${span(entry)} · ${facts}</p>`, tail = `<div id="checked">${checkPanel(entry,check,page)}</div>${background(entry)}`
  if (!calls.length) return head+'<p class="costs">$0</p><p class="label">The log has no AI calls for this conversation, so it cost nothing.</p>'+tail
  return `${head}<p class="costs">${n('sum@*@*',money(all.cost))}</p><p class="label">${LABEL}</p>
${all.unpriced ? `<p class="label"><b>${num(all.unpriced)} tokens have no known price</b> and are not in any dollar amount.${all.cost ? '' : ' The sizes below follow tokens.'}</p>` : ''}
<div id="anatomy">${anatomy(entry,s)}</div>
<h2>Tokens × price = dollars</h2><div id="sums">${sums(entry,s)}</div>
<h2>Every AI call, in order</h2><div class="leg">${KIND_KEYS.map(key => `<span><i style="background:${COLORS[key]}"></i>${NAMES[key]}</span>`).join('')}</div><div id="growth">${growth(s)}</div>
${tail}`
}

const BACKGROUND = '<h2>Background use</h2>'
// Shown beside the total, never inside it.
export function background(entry) {
  const b = entry.background
  if (!b) return ''
  const box = content => `<section id="background" tabindex="-1">${BACKGROUND}${content}</section>`
  const what = '<p>Claude Code also calls the AI <b>in the background</b>, apart from the calls that answer you. For example, it shortens a long conversation, writes a recap while you are away, suggests your next prompt, or sums up a web page. These calls use tokens too. An answer you stopped early can also be in here.</p>'
  if (b.status==='subagents') return box(what+'<p><b>Not known for this session.</b> It used subagents, which have their own logs and are listed as their own conversations. It is not known whether Claude Code’s own count includes them, so you see no number instead of counting tokens twice.</p>')
  if (b.status==='pending') return box(what+'<p><b>Not known yet for this session.</b> Claude Code writes its own token count into the log when the session closes. Close the session, then reload this page.</p>')
  if (b.status==='unclear') return box(what+'<p><b>Not known for this session.</b> Its log and Claude Code’s own token count do not fit together, so you see no number instead of a guess.</p>')
  if (!b.total) return box(what+`<p><b>None in this session.</b> Claude Code’s own count, ${num(b.counted)} tokens, equals the calls listed in the log.</p>`)
  const same = b.total-b.helper
  return box(`<p class="bgn"><b>+ ${num(b.total)} tokens</b> in the whole session, <b>not included</b> in any other number in this app</p>
<div class="bgs"><div><h3>What is this?</h3>${what}</div>
<div><h3>Why is it separate?</h3><p>The log gives the tokens of each call that answered you, but not of these. It only has one sum for the whole session. So there is no way to say when each one ran, what it was for, or which turn or day it belongs to.</p></div>
<div><h3>Is it a lot?</h3><p>It is ${percent(b.total,b.counted)} of all tokens in this session. ${percent(b.usage.carried,b.total)} of it is the conversation being read again from the cache.</p></div></div>
<table><tr><td>Claude Code’s own count for the whole session</td><td>${num(b.counted+b.earlier)}</td></tr>${
    b.earlier ? `<tr><td>− Tokens of the session that this one continues, included in that count</td><td>${num(b.earlier)}</td></tr>` : ''}<tr><td>− Calls listed in the log, which this app shows</td><td>${num(b.listed)}</td></tr><tr class="key"><td>= Background use</td><td>${num(b.total)}</td></tr>${
    b.helper ? `<tr><td class="in">by the same AI model that answered you</td><td>${num(same)}</td></tr><tr><td class="in">by other AI models, used as helpers</td><td>${num(b.helper)}</td></tr>` : ''}</table>
<p class="bgf">“Session” means everything in one log file. It can hold several conversations, if you paused for 15 minutes or more. <b>To check it yourself:</b> before you close a session, type <code>/usage</code> in Claude Code and look at “Usage by model”.</p>`)
}

export function find(entries,path) {
  const [,id,time] = path.match(/^\/conversations\/([^/]+)\/(\d+)$/) ?? []
  return entries.find(e=>encodeURIComponent(e.id)===id && String(e.start)===time)
}

// Loads a conversation for its page or for the page of one of its turns, and says it when that fails.
export async function sound(main,path,ready) {
  try {
    const reloaded = performance.getEntriesByType('navigation')[0]?.type==='reload', response = await fetch(path+'.json'+(reloaded ? '?fresh' : ''))
    if (response.status===404) throw new Error('This conversation is not in your logs any more. Claude Code deletes old logs.')
    if (!response.ok) throw new Error('The logs could not be read. Start TokenCostLens again in the terminal, then reload this page.')
    ready(await response.json())
  } catch (error) {
    main.innerHTML = `<p class="lead" role="alert">${html(error.message)}</p>`
  }
}
// The “‹” link returns to the page before as it was left, whatever was opened here. `from` knows that page.
export function backTo(from) {
  document.querySelector('a.back')?.addEventListener('click',event => {
    if (!document.referrer.startsWith(location.origin+'/') || !from(new URL(document.referrer).pathname)) return
    event.preventDefault()
    history.go(-1-(history.state?.inside ?? 0))
  })
}

async function show() {
  const [{ wedges },{ openProof, proof }] = await Promise.all([import('/how-wedges.mjs'),import('/proof.mjs')]), main = document.querySelector('main')
  await sound(main,location.pathname,({ entry, check, logged }) => {
    document.title = 'TokenCostLens · '+name(entry)
    let seen
    const draw = () => {
      const open = [...main.querySelectorAll('#check details[open]')].map(fold => fold.className)
      main.innerHTML = conversation(entry,read(location.search,entry),check)
      // Read the page back after each drawing, and compare it with the log.
      if (check?.source) main.querySelector('#checked').innerHTML = checkPanel(entry,check,seen = checkPage(main.innerHTML,logged,entry))
      for (const fold of main.querySelectorAll('#check details')) fold.open = open.includes(fold.className)
      wedges()
    }
    draw()
    if (['#background','#check'].includes(location.hash)) document.querySelector(location.hash)?.scrollIntoView()
    main.addEventListener('click',event => {
      if (event.target.closest('[data-ctl=check]')) return openProof(proof(entry,check,{ open:read(location.search,entry).turn, page:seen }))
      const a = event.target.closest('a[href^="?"]')
      if (!a || event.ctrlKey || event.metaKey || event.shiftKey || event.button) return
      event.preventDefault()
      const { ctl } = a.dataset, y = scrollY, text = a.textContent
      history.pushState({ inside:(history.state?.inside ?? 0)+1 },'',a.getAttribute('href'))
      draw()
      scrollTo(0,y)
      const same = [...main.querySelectorAll(`#anatomy [data-ctl="${ctl}"],#sums [data-ctl="${ctl}"]`)]
      ;(same.find(x => x.getAttribute('aria-current') && (ctl.endsWith('box') || x.textContent===text)) ?? same[0])?.focus({ preventScroll:true })
    })
    addEventListener('popstate',() => { const y = scrollY; draw(); scrollTo(0,y) })
  })
  backTo(path => path==='/')
}
if (globalThis.document?.getElementById('conversation') && !document.getElementById('turn')) show()
