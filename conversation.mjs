import { attachClaudeQuota, sum } from './usage.mjs'
import { checkResult, dayText, issueValues, reason } from './summary.mjs'
import { checkPage } from './page-check.mjs'
import { checkLimit, usageSection } from './estimate.mjs'

// The conversation page: one Day card's conversation, drawn from the same
// snapshot as Day. Markup follows design/conversation-detail/.
const html = value => String(value ?? '').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const num = n => n.toLocaleString('en-US')
const count = (n,name) => num(n) + ' ' + name + (n===1 ? '' : 's')
// Never round a real amount to nothing, or a part to the whole.
export function percent(part,whole) {
  const value = whole ? 100*part/whole : 0
  if (part>0 && value<0.05) return '&lt;0.1%'
  if (part<whole && value>=99.95) return '&gt;99.9%'
  return value.toFixed(1)+'%'
}

const kinds = [['carried','#d0d0d0','Cached context'],['write','#4d4d4d','Cache write'],['fresh','#8c8c8c','New input'],['output','#000','Output']]
const callParts = [['carried','#d0d0d0','Cached context',90],['write','#4d4d4d;color:#fff','Cache write',110],['fresh','#8c8c8c','New input',90],['output','#000;color:#fff','Output',150]]
export const biggest = (items,[from,to]=[0,items.length-1]) => {
  let best = from
  for (let i=from; i<=to; i++) if (items[i].usage.total>items[best].usage.total) best = i
  return best
}

// Boxes that fit the narrowest bar (860px at a 960px window). The biggest items
// in range keep their own box; the rest merge with their neighbours.
const BAR = 860
export function boxes(items,picked,[from,to]=[0,items.length-1]) {
  function layout(own) {
    const list = []
    for (let i=0; i<items.length; i++) {
      const last = list.at(-1)
      if (last && !own.has(i) && !own.has(i-1) && i!==from && i!==to+1) {
        last.to = i
        last.total += items[i].usage.total
      } else list.push({ from:i, to:i, total:items[i].usage.total })
    }
    for (const box of list) {
      // Room for the whole number on one line. The open box has a thicker border.
      const extra = box.from===picked && box.to===picked ? 7 : 0
      box.min = Math.max(box.from===box.to ? 71 : 95, 9*num(box.total).length+9)+extra
    }
    return list
  }
  const own = new Set([picked])
  let result = layout(own)
  const order = items.map((_,i)=>i).slice(from,to+1).sort((a,b)=>items[b].usage.total-items[a].usage.total)
  for (const i of order) {
    own.add(i)
    const next = layout(own)
    if (next.reduce((n,box)=>n+box.min,0)>BAR) break
    result = next
  }
  return result
}

function bar(items,picked,range,total,name) {
  const lower = name.toLowerCase()
  return boxes(items,picked,range).map(({from,to,total:n,min})=>{
    const group = from!==to
    const on = from===picked && !group
    const kind = (group ? ' grp' : name==='Call' ? ' call' : '') + (on ? name==='Call' ? ' pick' : ' sel' : '')
    const label = group ? `${name}s ${from+1}–${to+1}` : `${name} ${from+1}`
    return `<button type="button" class="seg${kind}" data-open="${lower}" data-from="${from}" data-to="${to}" aria-pressed="${on}" style="flex:${Math.max(n,1)} 1 0;min-width:${min}px!important"><b>${label}</b><span>${num(n)}<br>${percent(n,total)}</span></button>`
  }).join('')
}
const level = (color,name,detail,content) => `<div class="lvl"><div class="name" style="background:${color}">${name}<small>${detail}</small></div><div class="bar_h">${content}</div></div>`
const wedge = (from,fill,line) => `<svg class="wedge" data-from="${from}" data-fill="${fill}" data-line="${line}"></svg>`

// The reader knows a turn by what they typed, not by its number.
const asked = turn => `<span title="${html(turn.prompt)}">${turn.prompt ? '“'+html(turn.prompt)+'”' : 'no typed prompt in the log'}</span>`

function anatomy(entry,state) {
  const { turns, usage } = entry, turn = turns[state.turn], call = turn.calls[state.call]
  const grouped = boxes(turns,state.turn,state.turns).some(b=>b.from!==b.to) || (call && boxes(turn.calls,state.call,state.calls).some(b=>b.from!==b.to))
  const third = !call ? '' : wedge('.pick','#e0e0e0','#757575') +
    level('#757575','AI call '+(state.call+1),`${num(call.usage.total)} tokens · ${percent(call.usage.total,usage.total)} of conversation`,
      callParts.map(([key,color,name,min])=>`<div class="seg" style="flex:${Math.max(call.usage[key],1)} 1 0;min-width:${min}px!important;background:${color}"><b>${name}</b><span>${num(call.usage[key])} · ${percent(call.usage[key],call.usage.total)}</span></div>`).join(''))
  return `<p class="ask"><b>Turn ${state.turn+1} · ${percent(turn.usage.total,usage.total)} of the tokens · </b>${asked(turn)}<a href="/#turn/${encodeURIComponent(entry.id)}/${entry.start}/${state.turn+1}">Open this turn →</a></p>` +
    level('#000','Conversation',num(usage.total)+' tokens',bar(turns,state.turn,state.turns,usage.total,'Turn')) +
    wedge('.sel','#ececec','#4d4d4d') +
    level('#4d4d4d','Turn '+(state.turn+1),`${num(turn.usage.total)} tokens · ${count(turn.calls.length,'AI call')}`,
      call ? bar(turn.calls,state.call,state.calls,turn.usage.total,'Call') : '<div class="seg" style="flex:1">The log has no AI calls for this turn.</div>') + third +
    `<p class="intro wide">Opens on the biggest turn and its biggest AI call. Click any box to open that one instead.${grouped ? ' Click a box with a range, such as 1–5, to see inside it.' : ''} Box widths follow tokens, with a minimum.${
      state.turns || state.calls ? ' <button type="button" class="all" data-open="start">Back to the first view</button>' : ''}</p>`
}

function grew(calls) {
  const first = calls[0].usage.total, last = calls.at(-1).usage.total
  return last > 2*first ? ` Every AI call reads the conversation again: the first used ${num(first)} tokens, the last ${num(last)}. A new conversation for a new task starts small again.` : ''
}

const TURNS = 8
function growth(entry,all) {
  const total = entry.usage.total
  const shown = all ? entry.turns : entry.turns.slice(0,TURNS)
  const calls = shown.flatMap(t=>t.calls)
  const step = 680/Math.max(36,calls.length), width = (step*0.82).toFixed(1)
  const peak = Math.max(1,...entry.turns.flatMap(t=>t.calls.map(c=>c.usage.total)))
  // One bar per call so far. Calls of earlier turns are faded.
  const bars = calls.map((c,i)=>{
    let y = 170
    return kinds.map(([key,color])=>{
      const height = 160*c.usage[key]/peak
      y -= height
      return height ? `<rect x="${(i*step).toFixed(1)}" y="${y.toFixed(1)}" width="${width}" height="${height.toFixed(1)}" fill="${color}"/>` : ''
    }).join('')
  })
  let before = 0
  const rows = shown.map((turn,i)=>{
    const u = turn.usage, far = sum(entry.turns.slice(0,i+1)), end = before+turn.calls.length
    const chart = `<g opacity="0.4">${bars.slice(0,before).join('')}</g>${bars.slice(before,end).join('')}`
    before = end
    return `<div class="turn"><div class="tl"><h4>Conversation turn ${i+1}<span>${num(u.total)} tokens · ${count(turn.calls.length,'AI call')}</span></h4><p class="ask">${asked(turn)}</p><svg width="100%" viewBox="-6 0 692 176" aria-hidden="true">${chart}</svg></div>
<div class="tr">${kinds.map(([key,color,name],k)=>`<div class="pl${k ? '' : ' main'}"><i style="background:${color}"></i><span>${name}</span><b>${num(u[key])}</b><em>${percent(u[key],u.total)} of turn</em></div>`).join('')}</div>
<div class="cum"><p>After turn ${i+1}: <b>${num(far.total)}</b> tokens so far, <b class="big">${num(far.carried)}</b> of them cached context (${percent(far.carried,far.total)})</p><div class="stk">${kinds.map(([key,color])=>`<i style="width:${(100*far[key]/total).toFixed(2)}%;background:${color}"></i>`).join('')}</div></div></div>`
  }).join('')
  const left = entry.turns.length-shown.length
  return rows + (left ? `<button type="button" class="more" data-open="more">Show ${count(left,'more turn')}</button>` : '')
}

const clock = time => new Date(time).toTimeString().slice(0,5)
function span({start,end}) {
  const day = time => new Date(time).toLocaleDateString('en-GB',{day:'numeric',month:'short'})+' '
  return day(start)===day(end) ? clock(start)+' – '+clock(end) : day(start)+clock(start)+' – '+day(end)+clock(end)
}
export const start = entry => {
  const turn = biggest(entry.turns)
  return { turn, call:biggest(entry.turns[turn].calls), all:false }
}
export const name = entry => [entry.project,entry.title].filter(Boolean).join(' · ')

const STAGES = [['call','Log line → AI call','Each call is counted once. Its token types, thinking, total and tool calls.'],
  ['turn','AI call → turn','Each call is in the right turn. The turn’s sums, start and end.'],
  ['conversation','Turn → conversation','Each turn is in the right conversation. Its sums, start and end.'],
  ['day','Conversation → Day','The tokens of each day it ran on.'],
  ['summary','Day → Summaries','The tokens of each period it falls in.'],
  ['page','Numbers on this page','Every token number and percentage you see here, beside its label.']]
const FIELDS = { total:'total', carried:'cached context', write:'cache write', fresh:'new input', output:'output', reasoning:'thinking', thinking:'thinking' }
const WRONG = 12

// What the check found for this conversation. `page` is what checkPage() read back.
export function checkPanel(entry,check,page) {
  if (!check) return ''
  const wrong = [...check.wrong,...(page?.wrong ?? [])], stages = { ...check.stages, ...(page && { page:page.compared }) }
  const compared = check.compared+(page?.compared ?? 0)
  const numbers = wrong.filter(i => i.actual !== undefined), other = [...new Set(wrong.filter(i => i.actual === undefined).map(i => reason(i.rule)+(i.line ? ' Log line '+num(i.line)+'.' : '')))]
  const where = i => [i.turn && 'Turn '+i.turn,i.call && 'AI call '+i.call,i.stage==='day' && 'Day '+dayText(i.time),i.stage==='summary' && 'Summaries',FIELDS[i.field] ?? i.field].filter(Boolean).join(' · ')
  const table = list => `<table class="wrong"><tr><th>Wrong number</th><th>This app</th><th>The log</th><th>Log line</th></tr>${list.map(i => {
    const [app,log] = issueValues(i)
    return `<tr><td>${html(where(i))}<small>${reason(i.rule)}</small></td><td>${html(app)}</td><td>${html(log)}</td><td>${i.line ? num(i.line) : '–'}</td></tr>`
  }).join('')}</table>`
  // One mistake makes every sum above it wrong. The earliest stage shows where it began.
  const stage = i => i.rule==='page' ? 'page' : i.stage
  const began = STAGES.find(([key]) => numbers.some(i => stage(i)===key))?.[0], first = numbers.filter(i => stage(i)===began).slice(0,WRONG), rest = numbers.filter(i => !first.includes(i))
  const tables = numbers.length ? table(first)+(rest.length ? `<details class="rest"><summary>Show ${count(rest.length,'more wrong number')}, such as sums made from ${first.length===1 ? 'this one' : 'these'}</summary>${table(rest)}</details>` : '') : ''
  const [state,head] = numbers.length ? ['bad',`⚠ ${count(numbers.length,'wrong number')} found. Do not trust this conversation’s numbers.`]
    : wrong.length ? ['bad','⚠ The log has a problem, so these numbers may be wrong.']
    : !check.source ? ['part','These numbers could not be checked.'] : ['ok','✓ No wrong number found.']
  const text = !check.source && !wrong.length ? 'This log is in an old format with no record for each AI call, so there is nothing to compare with.'
    : `${count(compared,'number')} compared with the log${check.missing ? `, and ${count(check.missing,'number')} that the log does not give` : ''}.`
  return `<section id="check" class="${state}"><p><b>${head}</b> ${text}</p>${other.map(t => `<p>${t}</p>`).join('')}${tables}
<details class="what"><summary>What was checked, and what cannot be</summary>
<p>The app tries to prove its own numbers wrong. A second reader, with its own code, reads the same log and follows each AI call up to this page. Any difference is shown here.</p>
<table>${STAGES.map(([key,name,what]) => {
    const bad = wrong.filter(i => stage(i)===key).length
    return `<tr><td><b>${name}</b><small>${what}</small></td><td>${stages[key] ? num(stages[key])+' compared' : 'nothing to compare'}</td><td>${bad ? '<b>'+num(bad)+' wrong</b>' : stages[key] ? '0 wrong' : ''}</td></tr>`
  }).join('')}</table>
<p><b>What this cannot prove.</b> An AI call that was never logged leaves no trace. If both readers misunderstand the log in the same way, neither notices.${
    entry.provider==='Codex' ? ' Codex’s own running total is compared too, so a call missing between two others would show.' : ' Background use has only one record, a sum per session, so there is nothing to compare it with.'} How output splits into work and answer, shown on other pages, is an estimate.</p></details></section>`
}

export function conversation(entry,state,check,page,estimate = '') {
  const { turns, usage } = entry
  const calls = turns.flatMap(t=>t.calls)
  const models = [...new Set(turns.map(t=>t.model).filter(Boolean))].join(', ')
  const facts = [entry.provider,models,count(calls.flatMap(c=>c.tools).length,'AI tool call'),count(turns.length,'turn'),count(calls.length,'AI call'),num(usage.total)+' tokens']
  const head = `<h1>${html(name(entry))}</h1><p class="meta"><b>${span(entry)}</b> · ${facts.filter(Boolean).map(html).join(' · ')}</p>${checkPanel(entry,check,page)}`
  if (!usage.total) return head+'<p class="lead">The log has no AI calls for this conversation, so there is no cost to show.</p>'+background(entry)
  return `${head}<h2>Conversation anatomy</h2><div class="sec"><div class="side">Where the tokens went</div><div id="anatomy">${anatomy(entry,state)}</div></div>
<div class="rule"></div>${estimate}${estimate && '<div class="rule"></div>'}${background(entry)}${entry.background ? '<div class="rule"></div>' : ''}<h2>Growth trends of cost</h2><p class="lead">By the end, <b>${num(usage.carried)} of ${num(usage.total)} tokens (${percent(usage.carried,usage.total)})</b> are cached context.${grew(calls)}</p>
<div class="leg">${kinds.map(([,color,label])=>`<span><i style="background:${color}"></i>${label}</span>`).join('')}</div>
<div class="sec"><div class="side">Growth trends of cost</div><div id="growth">${growth(entry,state.all)}</div></div>`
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
<div><h3>Is it a lot?</h3><p>It is ${percent(b.total,b.counted)} of all tokens in this session. ${percent(b.usage.carried,b.total)} of it is the conversation being read again from the cache, the cheapest kind of token.</p></div></div>
<table><tr><td>Claude Code’s own count for the whole session</td><td>${num(b.counted+b.earlier)}</td></tr>${
    b.earlier ? `<tr><td>− Tokens of the session that this one continues, included in that count</td><td>${num(b.earlier)}</td></tr>` : ''}<tr><td>− Calls listed in the log, which this app shows</td><td>${num(b.listed)}</td></tr><tr class="key"><td>= Background use</td><td>${num(b.total)}</td></tr>${
    b.helper ? `<tr><td class="in">by the same AI model that answered you</td><td>${num(same)}</td></tr><tr><td class="in">by other AI models, used as helpers</td><td>${num(b.helper)}</td></tr>` : ''}</table>
<p class="bgf">“Session” means everything in one log file. It can hold several conversations, if you paused for 15 minutes or more. <b>To check it yourself:</b> before you close a session, type <code>/usage</code> in Claude Code and look at “Usage by model”. <b>To use less:</b> <a href="https://code.claude.com/docs/en/costs#background-token-usage" target="_blank" rel="noreferrer">Anthropic explains which of these calls you can turn off</a>.</p>`)
}

// What a click on a box, a grey box or "Show more" changes.
export function open(entry,state,{open:kind,from,to}) {
  const a = Number(from), b = Number(to), range = [a,b]
  if (kind==='more') return { ...state, all:true }
  if (kind==='start') return { ...start(entry), all:state.all }
  if (kind==='call') return { ...state, call:biggest(entry.turns[state.turn].calls,range), calls:a===b ? state.calls : range }
  const turn = biggest(entry.turns,range)
  return { ...state, turn, turns:a===b ? state.turns : range, call:biggest(entry.turns[turn].calls), calls:undefined }
}

export function find(entries,path) {
  const [,id,time] = path.match(/^\/conversations\/([^/]+)\/(\d+)$/) ?? []
  return entries.find(e=>encodeURIComponent(e.id)===id && String(e.start)===time)
}

async function show() {
  const { wedges } = await import('/how-wedges.mjs')
  const main = document.querySelector('main')
  try {
    const response = await fetch('/entries')
    if (!response.ok) throw new Error('Unable to read local sessions')
    const snapshot = await response.json()
    const entry = find(snapshot.entries,location.pathname)
    if (!entry) throw new Error('This conversation is not in the current logs. Go back to Day and open it again.')
    const result = snapshot.accuracy?.find(r=>r.provider===entry.provider && r.id===entry.id)
    const index = snapshot.entries.indexOf(entry), check = checkResult(result,index)
    const logged = result?.turns.filter(t=>t.entryIndex===index).map(t=>t.log)
    // Read the page back after each drawing, and compare it with the log.
    function recheck() {
      const panel = document.getElementById('check')
      if (!panel || !check.source) return
      const open = [...panel.querySelectorAll('details[open]')].map(fold=>fold.className)
      panel.outerHTML = checkPanel(entry,check,checkPage(main.innerHTML,logged))
      for (const fold of document.querySelectorAll('#check details')) fold.open = open.includes(fold.className)
    }
    let state = start(entry)
    document.title = 'TokenCostLens · ' + name(entry)
    for (const link of document.querySelectorAll('[data-day]')) link.href = `/#day/${dayText(entry.start)}/${encodeURIComponent(entry.id)}/${entry.start}`
    // The limit readings of Claude Code are kept apart from its logs.
    attachClaudeQuota(snapshot.entries,snapshot.claudeReadings ?? [])
    const estimate = usageSection(entry,snapshot.entries,checkLimit(snapshot.entries,entry.provider,snapshot.claudeReadings,snapshot.limitHits))
    main.innerHTML = conversation(entry,state,check,undefined,estimate)
    recheck()
    wedges()
    // The section is drawn after the browser looked for the link's target.
    if (location.hash==='#background') document.getElementById('background')?.scrollIntoView()
    main.addEventListener('click',event=>{
      const box = event.target.closest('[data-open]')
      if (!box) return
      state = open(entry,state,box.dataset)
      if (box.dataset.open==='more') {
        const panel = document.getElementById('growth')
        panel.innerHTML = growth(entry,true)
        recheck()
        const next = panel.children[TURNS]
        next.tabIndex = -1
        next.focus({preventScroll:true})
      } else {
        const panel = document.getElementById('anatomy')
        panel.innerHTML = anatomy(entry,state)
        wedges()
        recheck()
        ;(box.dataset.open==='call' && panel.querySelector('.pick') || panel.querySelector('.sel')).focus({preventScroll:true})
      }
    })
  } catch (error) {
    main.innerHTML = `<p class="lead" role="alert">${html(error.message)}</p>`
  }
}
if (globalThis.document) show()
