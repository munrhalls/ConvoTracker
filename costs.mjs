import { CREDITS_PER_DOLLAR, KINDS, terms, weigh } from './estimate.mjs'

// Everything the Costs screen ranks. One AI call has a cost, and every cost above it is a sum of calls.
export const ORDERS = ['costliest','cheapest','chronological']
export const LEVELS = ['conversations','turns','calls','kinds']
export const KIND_KEYS = KINDS.map(([key]) => key)
const add = list => list.reduce((a,b) => a+b,0)
const LONGEST = 240

// Dollars of one call by kind of token, in the order of KINDS. Undefined without a known price.
export const dollars = (call,turn,provider) => {
  const parts = weigh(call,turn,provider)
  return provider==='Codex' ? parts?.map(n => n/CREDITS_PER_DOLLAR) : parts
}

// What the browser needs for the lists: no answers, no log fields. `bad` marks a failed check.
export const compact = (entries,bad = () => false) => entries.map(e => ({
  id:e.id, provider:e.provider, project:e.project, title:String(e.title ?? '').slice(0,LONGEST), start:e.start, end:e.end,
  ...e.scripted && { scripted:true }, ...e.subagent && { subagent:true }, ...bad(e) && { bad:true },
  turns:e.turns.map(t => ({ start:t.start, prompt:String(t.prompt ?? '').trim().slice(0,LONGEST), ...t.continued && { continued:true }, model:t.model, effort:t.effort,
    // A call names its own model or effort only where it differs from its turn's.
    calls:t.calls.map(c => ({ time:c.time, ...c.model && c.model!==t.model && { model:c.model }, ...c.effort && c.effort!==t.effort && { effort:c.effort }, parts:dollars(c,t,e.provider), tokens:c.usage.total, tools:[...new Set(c.tools.map(x => x.name))] })) }))
}))

// The cost of many calls. `cost` is undefined when none has a price. No calls at all cost nothing.
export function price(calls) {
  // Also takes calls that went through here before: those without a price have parts of 0 and no cost.
  const has = c => c.parts && !('cost' in c && c.cost===undefined)
  const known = calls.filter(has), unpriced = add(calls.filter(c => !has(c)).map(c => c.tokens))
  const parts = KIND_KEYS.map((_,i) => add(known.map(c => c.parts[i])))
  return { parts, cost:known.length || !calls.length ? add(parts) : undefined, unpriced, tokens:add(calls.map(c => c.tokens)) }
}

const newest = (a,b) => b.time-a.time || (a.key<b.key ? 1 : -1)
// Costliest first. The same cost: newest first. Without a price: always last.
const COMPARE = {
  costliest:(a,b) => b.cost-a.cost || newest(a,b),
  cheapest:(a,b) => a.cost-b.cost || newest(b,a),
  chronological:newest
}
export function sort(items,order) {
  if (order==='chronological') return [...items].sort(newest)
  return [...items.filter(i => i.cost!==undefined).sort(COMPARE[order]),...items.filter(i => i.cost===undefined).sort(newest)]
}

// More than this many $0 rows at the top would hide everything else.
export const ZEROS = 5

// Breakdowns: each AI call is in exactly one group, by a fact in the log. So the groups add up to the total.
// '' stands for what the log does not say, or for no tool.
export const SEVERAL = '+'
export const GROUPS = {
  tool:({ call }) => call.tools.length>1 ? SEVERAL : call.tools[0] ?? '',
  model:({ call, turn }) => call.model ?? turn.model ?? '',
  project:({ e }) => e.project ?? '',
  effort:({ e, call, turn }) => e.provider+'/'+(call.effort ?? turn.effort ?? ''),
  typed:({ e }) => e.scripted ? 'scripted' : 'typed',
  agent:({ e }) => e.subagent ? 'subagent' : 'main',
  // What is inside “several tools”.
  several:({ call }) => call.tools.length>1 ? [...call.tools].sort().join(' + ') : undefined
}
export const BREAKDOWNS = ['tool','model','project','effort','typed','agent']
export function breakdown(list,by,{ order = 'costliest', provider, from = -Infinity, to = Infinity } = {}) {
  const groups = new Map()
  for (const e of list) if (!provider || e.provider===provider) for (const turn of e.turns) if (turn.start>=from && turn.start<to) for (const call of turn.calls) {
    const key = GROUPS[by]({ e, turn, call })
    if (key===undefined) continue
    const group = groups.get(key) ?? { calls:[], time:0 }
    group.calls.push(call)
    group.time = Math.max(group.time,call.time)
    groups.set(key,group)
  }
  return sort([...groups].map(([key,{ calls, time }]) => ({ type:'group', key, time, count:calls.length, ...price(calls) })),order)
}

// The rows of one view. `scripted` names a project whose scripted runs are open, `group` one group of the breakdown `by`.
export function view(list,{ order = 'costliest', level = 'conversations', provider, from = -Infinity, to = Infinity, kind, scripted, zero, runs, by, group } = {}) {
  const inside = time => time>=from && time<to, all = [], turns = []
  for (const e of list) {
    if (provider && e.provider!==provider) continue
    const own = e.turns.map((turn,index) => ({ turn, index })).filter(({ turn }) => inside(turn.start))
    if (!own.length) continue
    all.push({ e, own })
    for (const t of own) turns.push({ e, ...t })
  }
  const asCall = t => t.turn.calls.map((call,n) => ({ type:'call', key:`${t.e.id}/${t.e.start}/${t.index}/${n}`, ...t, call, n, time:call.time, ...price([call]) }))
  const grouped = group===undefined ? undefined : turns.flatMap(asCall).filter(i => GROUPS[by](i)===group)
  const total = price(grouped ? grouped.map(i => i.call) : turns.flatMap(t => t.turn.calls)), k = KIND_KEYS.indexOf(kind)
  const ranked = x => k<0 ? x : { ...x, whole:x.cost, cost:x.cost===undefined ? undefined : x.parts[k] }
  const conversation = ({ e, own }) => ({ type:'conversation', key:`${e.id}/${e.start}`, e, time:own[0].turn.start, turns:own.length, ...price(own.flatMap(t => t.turn.calls)) })
  const asTurn = ({ e, turn, index }) => ({ type:'turn', key:`${e.id}/${e.start}/${index}`, e, turn, index, time:turn.start, ...price(turn.calls) })
  let items, folded = []
  if (grouped) items = grouped
  else if (level==='conversations') {
    items = all.filter(({ e }) => scripted===undefined ? !e.scripted : e.scripted && (e.project ?? '')===scripted).map(conversation)
    if (scripted===undefined) {
      const groups = new Map()
      for (const c of all.filter(({ e }) => e.scripted)) { const name = c.e.project ?? ''; groups.set(name,[...groups.get(name) ?? [],c]) }
      for (const [project,runs] of groups) {
        if (runs.length===1) items.push(conversation(runs[0]))
        else items.push({ type:'scripted', key:'scripted/'+project, project, count:runs.length, time:Math.max(...runs.map(r => r.own[0].turn.start)), ...price(runs.flatMap(r => r.own.flatMap(t => t.turn.calls))) })
      }
    }
  } else if (level==='calls') items = turns.flatMap(asCall)
  else if (level==='turns' || k>=0) items = turns.map(asTurn)
  else items = KINDS.map(([key,name],i) => ({ type:'kind', key, name, time:-i, cost:total.cost===undefined ? undefined : total.parts[i], parts:total.parts.map((n,j) => j===i ? n : 0) }))
  items = sort(items.map(ranked),!grouped && level==='kinds' && k<0 && order==='chronological' ? 'costliest' : order)
  // Cheapest: scripted runs and long rows of $0 wait behind a button. Nothing is dropped without saying so.
  const hide = (test,open,name) => {
    const found = items.filter(test)
    if (found.length) folded.push({ name, count:found.length, open:Boolean(open), cost:add(found.map(i => i.cost ?? 0)) })
    if (!open) items = items.filter(i => !test(i))
  }
  if (order==='cheapest' && (grouped || level!=='conversations' && !(level==='kinds' && k<0)) && items.some(i => i.e.scripted) && items.some(i => !i.e.scripted)) hide(i => i.e.scripted,runs,'scripted')
  if (order==='cheapest' && items.findIndex(i => i.cost)>ZEROS) hide(i => i.cost===0,zero,'zero')
  return { items, folded, total, first:Math.min(...list.map(e => e.start)) }
}

// Dollars in words. Below a cent, two digits that mean something.
export function places(n) {
  if (n>=0.01 || !n) return 2
  const two = Number(n.toPrecision(2))
  return two>=0.01 ? 2 : 1-Math.floor(Math.log10(two)+1e-9)
}
const text = (n,digits) => '$'+n.toLocaleString('en-US',{ minimumFractionDigits:digits, maximumFractionDigits:digits })
export const money = n => n===undefined ? 'no price' : n===0 ? '$0' : text(n,places(n))

// Parts rounded so that they add up to the total shown: the largest remainders are rounded up.
// `digits` fixes the number of decimals, for examples that must show small amounts.
export function moneyParts(parts,total = add(parts),digits = places(total)) {
  const unit = 10**-digits, whole = parts.map(n => Math.floor(n/unit+1e-9))
  let left = Math.round(total/unit)-add(whole)
  const order = parts.map((n,i) => [n/unit-whole[i],i]).sort((a,b) => b[0]-a[0])
  for (const [,i] of order) if (left>0 && parts[i]) { whole[i]++; left-- }
  return parts.map((n,i) => !n ? '$0' : whole[i] ? text(whole[i]*unit,digits) : '<'+text(unit,digits))
}
export const share = (n,all) => { const p = all ? 100*n/all : 0; return p>0 && p<1 ? '<1%' : p<100 && p>99 ? '>99%' : Math.round(p)+'%' }

// tokens x price = dollars, for any number of calls: one row for each kind of token at each price.
export function priceRows(calls,provider) {
  const rows = new Map(), unpriced = new Map()
  for (const { call, turn } of calls) {
    const list = terms(call,turn,provider)
    if (!list) { const model = call.model ?? turn.model ?? 'unknown model'; unpriced.set(model,(unpriced.get(model) ?? 0)+call.usage.total) }
    for (const t of list ?? []) {
      const key = [t.kind,t.price,t.model,t.note].join('|'), row = rows.get(key) ?? { ...t, tokens:0, dollars:0 }
      row.tokens += t.tokens
      row.dollars += t.dollars
      rows.set(key,row)
    }
  }
  return { rows:[...rows.values()].sort((a,b) => KIND_KEYS.indexOf(a.kind)-KIND_KEYS.indexOf(b.kind) || a.price-b.price), unpriced:[...unpriced] }
}

// Periods. A period is whole days: from the first, up to and without the day after the last.
const DAY = /^\d{4}-\d\d-\d\d$/
const midnight = (time,days = 0) => { const d = new Date(time); return +new Date(d.getFullYear(),d.getMonth(),d.getDate()+days) }
export const dayName = time => { const d = new Date(time); return [d.getFullYear(),d.getMonth()+1,d.getDate()].map(n => String(n).padStart(2,'0')).join('-') }
const parse = name => { if (!DAY.test(name)) return NaN; const [y,m,d] = name.split('-').map(Number), t = new Date(y,m-1,d); return dayName(t)===name ? +t : NaN }
export const PERIODS = [['today','Today'],['yesterday','Yesterday'],['7-days','Last 7 days'],['30-days','Last 30 days'],['this-month','This month'],['last-month','Last month'],['all','All']]
export function period(name,now = Date.now()) {
  const today = midnight(now), d = new Date(now), month = n => +new Date(d.getFullYear(),d.getMonth()+n,1)
  const known = { today:[today,midnight(now,1)], yesterday:[midnight(now,-1),today], '7-days':[midnight(now,-6),midnight(now,1)], '30-days':[midnight(now,-29),midnight(now,1)],
    'this-month':[month(0),midnight(now,1)], 'last-month':[month(-1),month(0)], all:[-Infinity,Infinity] }[name]
  if (known) return { name, from:known[0], to:known[1] }
  const [a,b = a] = String(name).split('..'), from = parse(a), last = parse(b)
  return from<=last ? { name, from, to:midnight(last,1) } : undefined
}
// The period of the same length before (-1) or after (1). Undefined past today.
export function step(name,by,now = Date.now()) {
  const p = period(name,now)
  if (!p || p.from===-Infinity) return
  const from = new Date(p.from), months = from.getDate()===1 && ['this-month','last-month'].includes(name) || monthOf(p)
  let a, b
  if (months) { a = +new Date(from.getFullYear(),from.getMonth()+by,1); b = +new Date(from.getFullYear(),from.getMonth()+by+1,0) }
  else { const days = Math.round((p.to-p.from)/864e5); a = midnight(p.from,by*days); b = midnight(p.to,by*days-1) }
  if (a>now) return
  b = Math.min(b,midnight(now))
  return a===b ? dayName(a) : dayName(a)+'..'+dayName(b)
}
const monthOf = p => { const a = new Date(p.from), b = new Date(p.to); return a.getDate()===1 && b.getDate()===1 && (b.getFullYear()-a.getFullYear())*12+b.getMonth()-a.getMonth()===1 }
