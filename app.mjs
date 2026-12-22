import { sum, attachClaudeQuota, IDLE_GAP } from './usage.mjs'
import { callOutput, dayStats, periodStats, presets, resolveWindow, trend } from './summary.mjs'

const html = value => String(value ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;')
const num = n => n.toLocaleString('en-US')
const short = n => n >= 1e9 ? +(n / 1e9).toFixed(2) + 'B' : n >= 1e6 ? +(n / 1e6).toFixed(2) + 'M' : n >= 1000 ? +(n / 1000).toFixed(1) + 'k' : String(n)
const ratio = (a,b) => b ? 100 * a / b : 0
const pct = n => n > 0 && n < 1 ? '&lt;1%' : Math.round(n) + '%'
const day = time => new Date(time).toDateString()
const date = (time, year = true) => new Date(time).toLocaleDateString('en-GB', { weekday:'short', day:'numeric', month:'short', year: year ? 'numeric' : undefined }).replace(',', '')
const clock = (time, seconds = false) => new Date(time).toTimeString().slice(0, seconds ? 8 : 5)
function duration(ms) {
  const s = Math.round(ms / 1000)
  if (s >= 3600) return Math.floor(s/3600) + ' h ' + Math.floor(s/60) % 60 + ' min'
  return s >= 60 ? Math.floor(s/60) + ' m ' + s%60 + ' s' : s + ' s'
}
const tools = t => t.calls.flatMap(c => c.tools)
const compactions = t => t.calls.filter(c => c.compaction).length
const label = t => t.prompt || (t.continued ? 'The turn before, continued after a pause' : compactions(t) ? 'Context compaction' : '—')
const distinct = list => [...new Set(list.filter(Boolean))].join(', ')
const title = e => html([e.project,e.title].filter(Boolean).join(' · '))
const span = e => clock(e.start) + ' – ' + clock(e.end)
const swatch = (color,width) => width>0 ? `<i style="background:var(--${color});width:${width}%"></i>` : ''
const providerColor = e => e.provider === 'Claude Code' ? 'claude' : 'codex'
function parts(u, provider) {
  const rows = [['in','input',u.fresh]]
  if (provider !== 'Codex' || u.write) rows.push(['wr','cache write',u.write])
  const cached = provider === 'Claude Code' ? 'cache read' : provider === 'Codex' ? 'cached input' : 'cached / read'
  rows.push(['rd',cached,u.carried],['out','output',u.output])
  return rows
}
const bar = (u, max = u.total) => parts(u).map(([color,,n]) => swatch(color,ratio(n,max))).join('')
function split(u, provider, max = u.total) {
  return `<div class="bar">${bar(u,max)}</div><div class="leg">${parts(u,provider).map(([color,name,n]) =>
    `<span><s style="background:var(--${color})"></s>${name} ${pct(ratio(n,u.total))}</span>`).join('')}</div>`
}

function providerSplit(list,total) {
  const groups = Object.entries(Object.groupBy(list,providerColor)).sort(([a],[b]) => a.localeCompare(b))
  const shares = groups.map(([color,items]) => {
    const tokens = sum(items).total
    return { color, tokens, share: ratio(tokens,total) }
  })
  return `<div class="bar">${shares.map(p => swatch(p.color,p.share)).join('')}</div>
    <div class="leg">${shares.map(p => `<span><s style="background:var(--${p.color})"></s>${p.color==='claude'?'Claude':'Codex'} ${short(p.tokens)} · ${pct(p.share)}</span>`).join('')}</div>`
}

const windows = [['primary','5 h'],['secondary','week']]
function quota(readings, inline = false) {
  return windows.map(([key,name]) => {
    const samples = readings.map(r => r[key]).filter(Boolean)
    const a = samples[0], b = samples.at(-1)
    // Reset times in one window can drift by a second between readings.
    if (samples.length < 2 || !a.reset || samples.some((v,i) =>
        !v.reset || Math.abs(v.reset-a.reset) > 1000 || (i && v.used < samples[i-1].used))) return ''
    const gain = +(b.used - a.used).toFixed(2)
    if (inline) return `<b>+${gain}%</b> of the ${name}`
    return `<div class="qr" title="Observed change during activity"><span>${name}</span><div class="qb"><i class="a" style="width:${a.used}%"></i><i class="d" style="width:${gain}%"></i></div><em><u>+${gain}</u> → ${b.used}%</em></div>`
  }).filter(Boolean).join(inline ? ' · ' : '')
}
function providerQuota(provider, readings) {
  const rows = windows.map(([key,name]) => {
    const v = readings.findLast(r => r[key])?.[key]
    if (!v || !(v.reset > Date.now())) return ''
    const m = Math.ceil((v.reset - Date.now()) / 60000)
    const reset = m >= 1440 ? Math.ceil(m/1440)+' d' : Math.floor(m/60)+' h '+m%60+' m'
    return `<div class="wq"><span>${name}</span><div class="qb"><i class="a" style="width:${v.used}%"></i></div><em>${v.used}%</em><span>resets in ${reset}</span></div>`
  }).join('')
  return rows ? `<div class="${provider==='Claude Code'?'cl':'cx'}"><div class="prov"><s></s>${provider}</div>${rows}</div>` : ''
}

function currentQuota(list) {
  const present = new Set(list.map(e => e.provider))
  const rows = [['Claude Code',claudeReadings],['Codex',codexReadings]].map(([p,r]) => providerQuota(p,r) ||
    (present.has(p) ? `<div class="${p==='Claude Code'?'cl':'cx'}"><div class="prov"><s></s>${p}</div><div class="nolim">no limit reading yet</div></div>` : '')).join('')
  return rows ? `<div class="pan"><h3>Usage limits · all AI tools</h3>${rows}</div>` : ''
}

let entries, claudeReadings, codexReadings, selected = new Date(), calOpen = false, calMonth, open = -1, index = 0, scroll = 0
let notes, saving = Promise.resolve()
const unsaved = new Set()
function noteField(entry) {
  const key = entry ? [entry.provider, entry.id, entry.start].join(':') :
    [selected.getFullYear(), selected.getMonth()+1, selected.getDate()].map(n => String(n).padStart(2,'0')).join('-')
  const placeholder = entry ? '+ done' : '+ write what the day got done'
  return `<textarea data-note="${html(key)}" aria-label="${entry?'Done':'Done today'}" rows="1" placeholder="${placeholder}">\n${html(notes[key])}</textarea>`
}

document.addEventListener('blur', event => {
  const key = event.target.dataset?.note
  if (!key) return
  const text = event.target.value.trim() ? event.target.value : ''
  if ((notes[key] ?? '') === text && !unsaved.has(key)) return
  notes[key] = text
  const body = JSON.stringify({ key, text })
  saving = saving.then(async () => {
    const response = await fetch('/notes', {
      method:'POST', headers:{ 'Content-Type':'application/json' }, body,
      keepalive: new Blob([body]).size <= 65536
    })
    if (!response.ok) throw new Error('Save failed')
    unsaved.delete(key)
  }).catch(() => {
    unsaved.add(key)
    alert('Could not save your Done note. Click the note and leave it again to retry.')
  })
}, true)
document.defaultView.addEventListener('pagehide', () => document.activeElement?.blur())

const action = (name, value = '') => `data-action="${name}" data-value="${value}"`
let coverage, missingCalls
function coverageNotice() {
  if (coverage?.unavailable) return 'Call history unavailable'
  if (coverage?.missing) return num(coverage.missing) + (coverage.missing === 1 ? ' missing call' : ' missing calls')
  return ''
}

function tabs(current) {
  const buttons = ['Day','Summary','How it works','About'].map(label => {
    const active = label === current ? 'class="on" aria-current="page"' : ''
    return `<button type="button" ${action(label==='How it works'?'how':label.toLowerCase())} ${active}>${label==='Summary'?'Summaries':label}</button>`
  })
  const notice = coverageNotice()
  const warning = notice ? `<button class="coverage-warning" ${action('about')}>${notice} · All logs</button>` : ''
  return `${warning}<nav class="tabs">${buttons.join('')}</nav>`
}

function render(view, content) {
  if (view !== 'day') calOpen = false
  document.defaultView.clearTimeout(summaryTimer)
  const style = view === 'about' || view === 'evidence' ? 'day' : view
  for (const id of ['day','turn','summary']) document.getElementById(id).media = id === style ? 'all' : 'not all'
  document.title = 'ConvoTracker · ' + view
  document.body.innerHTML = content + '<dialog id="inspection" aria-labelledby="inspection-title"></dialog>'
}

const TURN_LIMIT = 15
const moreTurns = new Set()
function turnList(e,turns) {
  const id = entries.indexOf(e)
  const max = Math.max(...turns.map(t => t.usage.total))
  const cut = turns.length > TURN_LIMIT && !moreTurns.has(id)
  const rows = turns.map(t => {
    const i = e.turns.indexOf(t)
    const groups = Object.groupBy(tools(t), tool => tool.name)
    const text = Object.entries(groups).map(([name,v]) => name + (v.length>1 ? '×'+v.length : '')).join(', ')
    const summary = compactions(t) && t.prompt ? 'Context compaction · ' + label(t) : label(t)
    const u = t.usage, prev = e.turns[i-1]?.usage.total
    const cue = compactions(t) ? 'compaction' : u.write/u.total >= .25 ? 'cache write' : u.output/u.total >= .25 ? 'long output' : u.fresh/u.total >= .25 ? 'new input' : 'cached context'
    const change = prev == null ? '<b>first turn</b>' : `<b>${u.total>=prev?'+':'−'}${short(Math.abs(u.total-prev))}</b> ${cue}`
    return `<div class="tr${index===i?' h':''}" ${action('turn',i)}><span class="t">T${i+1}</span><span class="p" title="${html(summary)}">${html(summary)}</span>
      <span class="k" title="${html(text)}">${tools(t).length} tool call${tools(t).length===1?'':'s'}${text ? ' · '+html(text) : ''}</span>
      <span class="b" title="${num(u.total)}"><span class="m">${bar(u,max)}</span><span>${short(u.total)}</span></span><span class="dl">${change}</span><span class="d">${duration(t.end-t.start)}</span><span class="c">›</span></div>`
  })
  return `<div class="turns"><div class="tr th"><span>#</span><span>Your prompt</span><span>AI tool calls</span><span>Tokens used</span><span>Change vs previous</span><span class="d" title="From your prompt to the last answer. It includes time spent waiting for you, for example to approve a plan.">Duration</span><span></span></div>
    <div class="rows">${(cut ? rows.slice(0,TURN_LIMIT) : rows).join('')}</div>
    ${cut ? `<div class="mt"><button type="button" ${action('moreTurns',id)}>Show ${turns.length-TURN_LIMIT} more turns</button></div>` : ''}</div>`
}
// Background use belongs to a whole session, so it never enters a card's totals.
function backgroundLine(e) {
  const b = e.background
  if (!b || (b.status==='known' && !b.total)) return ''
  const text = b.status==='known' ? `<b title="${num(b.total)}">+ ${short(b.total)}</b> background tokens in the whole session, not included here`
    : b.status==='pending' ? 'Background tokens: not known until the session closes' : 'Background tokens: not known for this session'
  return `<div class="background">${text} · <a href="/conversations/${encodeURIComponent(e.id)}/${e.start}#background" ${action('anatomy')}>What is this?</a></div>`
}
function card(view, max) {
  const {entry:e, turns, usage} = view
  const id = entries.indexOf(e)
  const trace = accuracy.findIndex(r=>r.provider===e.provider && r.id===e.id)
  const models = distinct(turns.map(t=>t.model)), efforts = distinct(turns.map(t=>t.effort))
  const q = quota(turns.flatMap(t => t.readings))
  const peak = Math.max(...turns.map(t => t.usage.total))
  const n = turns.length
  return `<div class="row"><div class="gut"><b>${clock(view.start)}</b></div>
    <div class="card ${e.provider==='Claude Code'?'cl':'cx'}" data-trace="${html(e.id)}">
    <div class="l1"><span class="name" title="${title(e)}">${title(e)}</span>
      ${view.start !== e.start ? '<span class="res">continued</span>' : e.gap ? `<span class="res">resumed after ${Math.floor(e.gap/60000)} min</span>` : ''}
      <span class="span">${span(view)} · ${duration(view.end-view.start)}</span></div>
    <div class="meta"><b>${html(e.provider)}</b>${models ? ' · '+html(models) : ''}${efforts ? ` · effort <b>${html(efforts)}</b>` : ''} · <b>${turns.flatMap(tools).length}</b> AI tool calls</div>
    <div class="body"><div class="tok"><div class="sec">Token usage</div><div class="tot"><b title="${num(usage.total)}">${short(usage.total)}</b> tokens logged${n>1 ? ` · peak turn <b title="${num(peak)}">${short(peak)}</b>` : ''}</div>${split(usage,e.provider,Math.sqrt(usage.total*max))}${backgroundLine(e)}</div>
      ${q ? `<div class="q">${q}</div>` : ''}</div>
    <div class="cta-row"><a class="go" href="/conversations/${encodeURIComponent(e.id)}/${e.start}" ${action('anatomy')}>Open conversation anatomy →</a><button type="button" class="cta" ${action('expand',id)} aria-expanded="${open===id}">${open===id?'▾ Hide':'▸ Show'} ${n} conversation turn${n>1?'s':''}</button>
      ${trace<0 ? '' : `<button class="test-link" ${action('inspect',trace)}>Calculation Accuracy Test</button>`}</div>
    ${open===id ? turnList(e,turns) : ''}<div class="done">${noteField(e)}</div></div></div>`
}

const CAL = '<svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><rect x="2" y="3.5" width="14" height="12" rx="2"/><path d="M2 7.5h14M6 2v3M12 2v3"/></svg>'
function calPopup() {
  const y = calMonth.getFullYear(), m = calMonth.getMonth()
  const has = new Set(entries.flatMap(e => e.turns.map(t => day(t.start))))
  const cells = Array((new Date(y,m,1).getDay()+6)%7).fill('<i></i>')
  for (let d = 1; d <= new Date(y,m+1,0).getDate(); d++) {
    const t = new Date(y,m,d)
    cells.push(has.has(day(t))
      ? `<button type="button" class="${day(t)===day(selected)?'sel':''}" ${action('pick',t.getTime())}>${d}</button>`
      : `<span class="off">${d}</span>`)
  }
  return `<div class="calpop"><div class="cm"><button type="button" ${action('calmonth',-1)} aria-label="Previous month">‹</button><b>${calMonth.toLocaleDateString('en-GB',{month:'long',year:'numeric'})}</b><button type="button" ${action('calmonth',1)} aria-label="Next month">›</button></div>
    <div class="cg">${['Mo','Tu','We','Th','Fr','Sa','Su'].map(d => `<small>${d}</small>`).join('')}${cells.join('')}</div></div>`
}

function showDay() {
  const {cards:list,count,active,usage:cost} = dayStats(entries,selected)
  const today = day(selected) === day(Date.now())
  const turns = list.flatMap(e => e.turns)
  const activeTime = active >= 3600000 ? Math.floor(active/3600000)+' h '+Math.floor(active/60000)%60 : duration(active)
  const stats = [[count,'conversations started'],[activeTime,'conversation time'],[short(cost.total),'tokens used'],[turns.flatMap(tools).length,'AI tool calls'],[turns.filter(t=>!t.continued).length,'conversation turns']]
  const dayMax = Math.max(...list.map(e => e.usage.total))
  const rows = list.map((e,i) => {
    const idle = i ? Math.floor((list[i-1].start-e.end)/60000) : 0
    return (i ? `<div class="gap"><div class="gut">${idle>0?idle+' min idle':list[i-1].start<e.end?'overlaps':''}</div><div class="ln"></div></div>` : '') + card(e,dayMax)
  }).join('')
  render('day', `<div class="top"><button type="button" class="date cal" ${action('cal')} aria-expanded="${calOpen}">${CAL}${date(selected)}<span>▾</span></button><div class="pill" ${action('today')}>Today</div>
    ${calOpen ? calPopup() : ''}${tabs('Day')}</div>
    <div class="main"><div class="col"><h2 class="ch">Conversations</h2>${rows || 'No conversations'}</div><div class="side">${currentQuota(list)}
    <div class="pan"><h3>${today?'Today':date(selected,false)}</h3>
    <div class="nums">${stats.map(([v,k]) => `<div><b>${v}</b><span>${k}</span></div>`).join('')}</div>
    <div class="sub">By provider</div>${providerSplit(list,cost.total)}
    <div class="sub">By token type</div>${split(cost)}</div>
    <div class="pan"><h3>Done today</h3><div class="dn">${noteField()}</div></div></div></div>`)
  document.querySelector('.col').scrollTop = scroll
}

function costs(u) {
  const values = [u.carried, u.write, u.fresh, u.output]
  const labels = [['Carried context','cached input','rd'],['New context','written to cache','wr'],['Fresh input','not cached','in'],['Output','reasoning, tool calls and the answer','out']]
  const shares = values.map(v => ratio(v,u.total))
  const rounded = shares.map(Math.floor)
  const order = [0,1,2,3].sort((a,b) => (shares[b]-rounded[b]) - (shares[a]-rounded[a]))
  if (u.total) for (let i=rounded.reduce((a,b) => a+b); i<100; i++) rounded[order.shift()]++
  return labels.map(([name,detail,color],i) =>
    `<div class="cs"><div class="nm">${name}<small>${detail}</small></div>
      <div class="v">${num(values[i])}</div><div class="p">${rounded[i]}%</div><div class="bb">${swatch(color,shares[i])}</div></div>`
  ).join('')
}

function work(t) {
  const max = Math.max(...t.calls.map(c=>c.usage.total))
  return t.calls.map((c,i) => {
    const badges = []
    if (c.compaction) badges.push('<span class="k">Context compaction</span>')
    if (c.thinking) badges.push('<span class="k t">Think</span>')
    for (const tool of c.tools) badges.push(`<span class="k" title="${html(tool.argument)}">${html(tool.name)}</span>${tool.argument ? `<code>${html(tool.argument)}</code>` : ''}`)
    if (!t.aborted && !c.compaction && !c.tools.length && i===t.calls.length-1 && t.result) badges.push('<span class="k a">Possible answer</span>')
    const time = (t.calls[i+1]?.time ?? t.end)-c.time
    return `<div class="step"><div class="n">${i+1}</div><div class="lab">${badges.join('') || '—'}</div>
      <div class="mb">${bar(c.usage,max)}</div><div class="tt" title="${num(c.usage.total)}">${short(c.usage.total)}</div><div class="du">${duration(time)}</div></div>`
  }).join('')
}

function chart(turns) {
  const max = Math.max(...turns.map(t=>t.usage.total))
  return `<div class="scroll"><div class="chart">${turns.map(({usage:u},i) =>
    `<div class="c ${i===index?'cur':''}" ${action('turn',i)} title="${num(u.total)}">
    ${i===index?'<em>this turn</em>':''}<div class="bar" style="height:${ratio(u.total,max)*1.1}px">
    <i style="height:${ratio(u.total-u.carried,u.total)}%;background:var(--wr)"></i>
    <i style="height:${ratio(u.carried,u.total)}%;background:var(--rd)"></i></div></div>`).join('')}</div>
    <div class="lbl">${turns.map((t,i) => `<div class="${i===index?'cur':''}" ${action('turn',i)}>T${i+1}<small>${short(t.usage.total)}</small></div>`).join('')}</div></div>
    <div class="leg"><span><s style="background:var(--rd)"></s>carried context</span><span><s style="background:var(--wr)"></s>new in this turn</span></div>`
}

function showTurn() {
  const e = entries[open], t = e.turns[index]
  const q = quota(t.readings,true)
  const stats = [[short(t.calls[0]?.usage.carried ?? 0),'context carried in'],[t.calls.length,'model calls'],[tools(t).length,'tool calls'],[duration(t.end-t.start),'duration']]
  render('turn', `<div class="top" style="--c:var(--${providerColor(e)})"><div class="back" ${action('back')}>‹ Day</div>
    <div class="crumb">${date(t.start,false)} · <s></s><b>${title(e)}</b> · ${span(e)}</div>
    <div class="pager"><div class="nav" ${action('turn',index-1)}>‹</div><div class="t">Turn ${index+1} of ${e.turns.length}</div>
    <div class="nav" ${action('turn',index+1)}>›</div><div class="w">${clock(t.start,true)} · ${duration(t.end-t.start)}</div></div></div>
    <div class="main"><div class="left">
    <section class="pr"><div class="tag">PROMPT <span>${t.prompt?'you · ':''}${clock(t.promptTime ?? t.start,true)}</span></div>
    <p class="fold">${html(label(t))}</p></section>
    <section class="wk"><div class="tag">WORK <span>${t.calls.length} model calls · ${tools(t).length} tool calls · ${duration(t.end-t.start)}</span></div>${work(t)}</section>
    <section class="rs"><div class="tag">RESULT <span>as shown in the CLI</span></div><pre class="fold">${t.result?'<i>●</i> '+html(t.result):'—'}</pre></section></div>
    <div class="right"><div class="pan"><h3>Cost of this turn</h3><div class="big">${num(t.usage.total)}<span>tokens</span></div>
    ${q ? `<div class="sub" title="Observed change during activity">quota ${q}</div>` : ''}
    <div class="st">${stats.map(([v,k]) => `<div><b>${v}</b><span>${k}</span></div>`).join('')}</div>
    ${costs(t.usage)}<div class="sum"><span>Total</span><span>${num(t.usage.total)}</span></div></div>
    <div class="pan"><h3>Every turn of this entry</h3>${chart(e.turns)}</div></div></div>`)
  for (const el of document.querySelectorAll('.fold')) {
    if (el.scrollHeight>el.clientHeight+1) el.insertAdjacentHTML('afterend','<span data-action="more">show all</span>')
  }
  document.querySelector('.chart .cur').scrollIntoView({block:'nearest',inline:'nearest'})
}

let preset = 'Overview', customRange = null, rangeOpen = false, summaryTimer
const DAY = 86400000
const pad2 = n => String(n).padStart(2,'0')
const inputDate = time => { const d = new Date(time); return [d.getFullYear(), pad2(d.getMonth()+1), pad2(d.getDate())].join('-') }
function lengthText(ms) {
  const minutes = Math.floor(ms/60000), days = Math.floor(minutes/1440), hours = Math.floor(minutes/60)%24
  return (days ? days + (days === 1 ? ' day ' : ' days ') : '') + (days || hours ? hours + ' h ' : '') + minutes%60 + ' m'
}

function smDates(name, {from,to}) {
  if (name === 'Custom range') return `${date(from,false)} ${clock(from)} – ${date(to-1,false)} ${clock(to-1)}`
  if (name === 'Today') return date(from,false)
  if (name === 'This month') return `${new Date(from).getDate()} – ${new Date(to-1).toLocaleDateString('en-GB',{day:'numeric', month:'short', year:'numeric'})} · so far`
  return `${date(from,false)} – ${date(to-1,false)}`
}

const assumptions = 'The logs don’t say how much unallocated output was answer text. For turns with a result, we assign the last call’s remainder to the answer if it reports detail and has no tools, compaction or known abort. This may include commentary. We estimate the rest as work.'

function allocation(provider,split,estimates=true) {
  if (split.unallocated==null) return '<p>Restart the local server to see output details.</p>'
  const name = provider==='Codex' ? 'reasoning' : 'thinking'
  const value = split.measured==null ? 'unknown' : num(split.measured)
  const missing = split.unknown ? ' · '+num(split.unknown)+(split.unknown===1?' call':' calls')+' without usable detail' : ''
  const estimate = estimates ? `<br>Estimated work ${num(split.work)} · Estimated answer ${num(split.answer)}` : ''
  return `<div class="allocation">Reported ${name} ${value} · Unallocated ${num(split.unallocated)}${missing}${split.invalid ? '<br>Conflicting output counts' : estimate}</div>`
}

function smCard(name, dates, s, change, single) {
  const active = s.active >= 3600000 ? Math.floor(s.active/3600000)+' h '+Math.floor(s.active/60000)%60+' m' : duration(s.active)
  const arrow = !change ? '' : change.ratio > 1.25 ? '↑' : change.ratio < 0.8 ? '↓' : '≈'
  const trendLine = change
    ? `<div class="sm-dl${change.ratio > 1.5 ? ' sm-up' : ''}">${arrow} <b>${change.ratio.toFixed(1)}×</b> ${change.unit}<i>${change.note} ${short(Math.round(change.avg))}</i></div>`
    : '<div class="sm-dl"><i style="margin:0">no earlier data to compare with</i></div>'
  const quota = Object.entries(s.quota).map(([p,v]) => `<b>${p}</b> ${v == null ? '<i>no reading</i>' : Math.round(v)+'%'}`).join('<em>·</em>')
  const row = (level, label, color, value, of, dot) => `<div class="sm-r sm-${level}"><span class="sm-n">${dot ? `<s style="background:var(--${color})"></s>` : ''}${label}</span><span class="sm-b"><i style="width:${ratio(value,of)}%;background:var(--${color})"></i></span><span class="sm-v">${short(value)}</span><span class="sm-p">${pct(ratio(value,of))}</span></div>`
  const lines = [row('l0', 'All AI tools', 'ink', s.total, s.total, false)]
  for (const {p,u,output} of s.prov) {
    lines.push(row('l1', p, p === 'Claude Code' ? 'claude' : 'codex', u.total, s.total, false))
    for (const [label,value,color] of [['Cached context',u.carried,'rd'],['Cache write',u.write,'wr'],['New input',u.fresh,'in'],['Output',u.output,'out']]) {
      if (value > 0) lines.push(row('l2', label, color, value, u.total, true))
    }
    if (u.output) lines.push(allocation(p,output))
  }
  return `<section class="sm-sc${single ? ' sm-one' : ''}"><div class="sm-sh"><h2>${name}</h2><span>${dates}</span></div>
    <div class="sm-big"><b>${short(s.total)}</b><span>tokens used</span></div>${trendLine}
    <div class="sm-st"><div><b>${s.count}</b><span>conversations</span></div><div><b>${active}</b><span>conversation time</span></div><div><b>${s.tools}</b><span>AI tool calls</span></div><div><b>${s.turns}</b><span>conversation turns</span></div></div>
    <div class="sm-qt"><span>Peak weekly quota used</span>${quota}</div>
    <div class="sm-cap">Where the tokens go <i>each % is the share of the line above it</i></div>${lines.join('')}</section>`
}

function showSummary() {
  const readings = {claude:claudeReadings,codex:codexReadings}
  const periods = customRange ? [['Custom range', customRange]]
    : preset === 'Overview' ? ['Today','This week','This month'].map(name => [name, resolveWindow(name, entries)])
    : [[preset, resolveWindow(preset, entries)]]
  const cards = periods.map(([name, range]) => {
    const s = periodStats(entries, range, readings)
    const change = trend(entries, name, range, readings)
    return smCard(name, smDates(name, range), s, change, periods.length === 1)
  }).join('')
  const chips = ['Overview', ...presets].map(name =>
    `<span class="sm-chip${!customRange && name === preset ? ' sm-on' : ''}" ${action('sumpreset', name)}>${name}</span>`).join('')
  const custom = `<span class="sm-chip sm-cu${rangeOpen ? ' sm-open' : ''}${customRange && !rangeOpen ? ' sm-on' : ''}" ${action('sumcustom')}>
    <svg width="16" height="16" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="2" y="3.5" width="14" height="12" rx="2"/><path d="M2 7.5h14M6 2v3M12 2v3"/></svg>Custom range ${rangeOpen ? '▴' : '▾'}</span>`
  const shown = customRange ? { from: customRange.from, to: customRange.to - 1 } : { from: Date.now() - 7*DAY, to: Date.now() }
  const field = (id, value, type) => `<input type="${type}" id="${id}" value="${value}">`
  const calIcon = '<svg width="16" height="16" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="2" y="3.5" width="14" height="12" rx="2"/><path d="M2 7.5h14M6 2v3M12 2v3"/></svg>'
  const strip = !rangeOpen ? '' : `<div class="sm-rng">
      <div><label>From</label><div class="sm-f"><div>${calIcon}${field('sm-fd', inputDate(shown.from), 'date')}</div><div>${field('sm-ft', clock(shown.from), 'time')}</div></div></div>
      <span class="sm-arr">→</span>
      <div><label>To</label><div class="sm-f"><div>${calIcon}${field('sm-td', inputDate(shown.to), 'date')}</div><div>${field('sm-tt', clock(shown.to), 'time')}</div></div></div>
      <div class="sm-quick">Quick: <span ${action('sumquick', 1)}>Last hour</span><span ${action('sumquick', 6)}>Last 6 hours</span><span ${action('sumquick', 24)}>Last 24 hours</span></div>
      <div class="sm-len">Length${customRange ? ` <b>${lengthText(customRange.to - customRange.from)}</b>` : ''}</div>
      <div class="sm-act"><span ${action('sumcancel')}>Cancel</span><span class="sm-go" ${action('sumapply')}>Apply</span></div>
    </div>`
  render('summary', `<div class="top"><div class="date">Summaries</div>${tabs('Summary')}</div><main class="sm-page">
    <div class="sm-bar">${chips}${custom}</div>${strip}
    <div class="sm-cards">${cards}</div><p class="allocation">${assumptions}</p></main>`)
  if (!rangeOpen) summaryTimer = document.defaultView.setTimeout(showSummary, 60000-Date.now()%60000)
}

function missingCallList() {
  if (!missingCalls.length) return ''
  const rows = missingCalls.map(f => `<li>${html(f.provider)} · trace <code>${html(f.trace)}</code> · call <code>${html(f.id)}</code></li>`)
  return `<details class="missing-calls"><summary>Previously seen calls missing from all current totals (${num(rows.length)})</summary><ul>${rows.join('')}</ul></details>`
}

let accuracy = [], findings = [], example = 0, legacyScan = false

function grade(status) {
  return `<strong class="grade ${html(status)}">${html(status)}</strong>`
}

function checks(result) {
  const passed = [...new Set(result.passed)].map(rule=>html(rule)).join(' · ')
  const issues = result.issues.map(i => {
    const values = i.actual != null && i.expected != null ? ` · got ${html(i.actual)}, expected ${html(i.expected)}` : ''
    return `<li>${grade(i.grade)} ${html(i.rule)} ${html(i.field)}${i.line ? ' · Line '+html(i.line) : ''}${values}</li>`
  }).join('')
  return `${passed ? '<p>Passed · '+passed+'</p>' : ''}${issues ? '<ul>'+issues+'</ul>' : ''}`
}

function grades(r) {
  return `<div class="grades">${Object.entries({Total:r.total, Anatomy:r.anatomy, Arithmetic:r.arithmetic, Coverage:r.coverage})
    .map(([name,value])=>`<div>${name} ${grade(value)}</div>`).join('')}</div>
    <div class="components">${Object.entries(r.components).map(([k,v])=>`<span>${html(k)} ${grade(v)}</span>`).join('')}</div>`
}

function buckets(u) {
  const total = u.carried+u.write+u.fresh+u.output
  return `<div class="equation">${num(u.carried)} cached + ${num(u.write)} written + ${num(u.fresh)} fresh + ${num(u.output)} output
    = <b>${num(total)}</b>${total!==u.total ? ' · recorded total '+num(u.total) : ''}</div>`
}

function callEvidence(call,index,provider) {
  const evidence = call.evidence
  const adjacent = evidence?.adjacent
  const note = adjacent ? `<p>Line ${html(adjacent.line)} · Adjacent token_count reports different values.
    It may describe another call. Grades are unchanged.</p><pre>${html(JSON.stringify(adjacent.differences,null,2))}</pre>` : ''
  const lines = evidence?.lines ?? [evidence?.line].filter(Boolean)
  const source = lines.length ? (lines.length===1?'Line ':'Lines ')+lines.join(', ') : 'No source line'
  return `<details class="record"><summary>Call ${index+1} · ${html(source)} · ${num(call.usage.total)} tokens</summary>
    ${buckets(call.usage)}${allocation(provider,callOutput(provider,call),false)}<b>Original usage</b><pre>${html(JSON.stringify(evidence?.usage,null,2) ?? 'Unavailable')}</pre>${note}</details>`
}

// About and the dialog render the same graded snapshot. Never infer a grade from the equation.
function proof(r) {
  const turns = r.turns.map(t=>entries[t.entryIndex].turns[t.index])
  const read = findings.filter(f=>f.provider===r.provider && f.trace===r.id)
  return `<article class="proof">
    <h2>${html(r.provider ?? 'Scan')} · ${html(r.id ?? 'No trace ID')}</h2>
    <p>Full trace across all days · ${num(turns.length)} turns</p>
    <p>${assumptions}</p>
    ${grades(r)}
    ${turns.length ? buckets(sum(turns)) : '<p>No accepted turns for this record.</p>'}
    ${checks(r)}
    ${read.length ? `<details><summary>Reader findings (${read.length})</summary><pre>${html(JSON.stringify(read,null,2))}</pre></details>` : ''}
    ${r.turns.map((t,i)=>{
      const turn = turns[i]
      return `<details class="evidence-turn"${i===0?' open':''}>
        <summary>Entry ${t.entryIndex+1} · Turn ${t.index+1} · ${num(turn.usage.total)} tokens · Total ${grade(t.total)} Anatomy ${grade(t.anatomy)}</summary>
        ${grades(t)}${buckets(turn.usage)}
        ${allocation(r.provider,t)}
        ${checks(t)}${turn.calls.map((c,j)=>callEvidence(c,j,r.provider)).join('')}</details>`
    }).join('')}</article>`
}

const legend = `<div class="meaning">${grade('Verified')} Evidence supports this check.
  ${grade('Partial')} Evidence is incomplete or estimated.
  ${grade('Disqualified')} A check failed.
  <p>Even a balanced sum can miss calls. Work and answer are estimates. These checks cover logged tokens and cannot confirm billing.</p></div>`

function inspection(index) {
  const dialog = document.getElementById('inspection')
  dialog.innerHTML = `<header><h2 id="inspection-title">Calculation Accuracy Test</h2>
    <form method="dialog"><button class="cta" autofocus>Close</button></form></header>
    <div class="inspection-body">${accuracy[index].provider ? `<p><button type="button" class="test-link" ${action('evidence',accuracy[index].provider==='Codex'?'':'claude')}>How do we know? See the proof, step by step</button></p>` : ''}${legend}${proof(accuracy[index])}</div>`
  dialog.showModal()
  dialog.scrollTop = 0
}

document.addEventListener('change',event=>{
  if (event.target.id!=='trace-choice') return
  example = Number(event.target.value)
  document.getElementById('example').innerHTML = proof(accuracy[example])
})

function showAbout() {
  const questions = [
    ['How do I know the tracker always tells the truth about cost/tokens for any given trace?',
      'Look for missing or repeated calls, then compare the reported totals with the sum of the calls.', 'Check totals and coverage'],
    ['How do I know it breaks down token/cost anatomy accurately for any given trace?',
      'Move one token between two categories. The total stays the same, so compare each category with the original usage.', 'Check token categories']
  ]
  render('about', `<div class="top"><div class="date">About ConvoTracker</div>${tabs('About')}</div>
    <main class="about-page">
    <section class="ac know"><h2>ConvoTracker never sends your data off your computer, so you can turn your internet off and it works the same.</h2></section>
    <section class="ac know"><div><h2>How do we know the numbers are right?</h2>
      <p>Follow one real conversation, step by step. No technical knowledge needed.</p></div>
      <div><button type="button" class="cta" ${action('evidence','claude')}>Claude Code proof</button>
      <button type="button" class="cta" ${action('evidence')}>Codex proof</button></div></section>
    <div class="arow questions">${questions.map(([question,answer,link])=>`<section class="ac">
      <h2>${question}</h2><p>I flipped this question: how do I know it's wrong as soon as possible?</p>
      <p>${answer}</p>${accuracy.length ? `<a href="#example">${link} ↓</a>` : ''}</section>`).join('')}</div>
    <div class="arow stages">
      <section class="ac astep"><h2><span class="an">1</span>Read local logs</h2>
        <p>Claude Code · <code>~/.claude/projects</code></p><p>Codex CLI · <code>~/.codex/sessions</code></p>
        <p>Reload to read new records. Prompts and answers stay on this computer. ChatGPT web activity is outside these logs.</p></section>
      <section class="ac astep"><h2><span class="an">2</span>Separate the tokens</h2>
        <p>Codex includes cached reads and writes in input. Claude reports them separately. Count each once.</p>
        <p>Reasoning and thinking already belong to output.</p></section>
      <section class="ac astep"><h2><span class="an">3</span>Follow the totals</h2>
        <p>Calls add up to turns, then conversations. Day and Summary count tokens when the turn starts, even across midnight.</p>
        <p>External checks have limits. ccusage counted repeated Claude messages and returned no comparable modern Codex totals in our fixture check.</p></section>
    </div>
    <section class="ac inspector"><h2>Calculation Accuracy Test</h2>${legend}
    ${accuracy.length ? `<div class="choose"><label>Trace <select id="trace-choice">${accuracy.map((r,i)=>
      `<option value="${i}"${i===example?' selected':''}>${html(r.provider ?? 'Scan')} · ${html(r.id ?? 'No trace ID')} · Total ${html(r.total)} / Anatomy ${html(r.anatomy)}</option>`).join('')}</select></label>
      <button class="cta" ${action('inspectExample')}>Open full test</button></div>
      <div id="example" tabindex="-1">${proof(accuracy[example])}</div>` : legacyScan
        ? '<p>Restart the local server and reload to see accuracy checks.</p>'
        : '<p>No traces or reader findings in this scan.</p>'}
    </section>
<p><b>Call history · Partial coverage.</b> ${coverage?.unavailable ? 'The saved history could not be checked or updated.' :
  coverage?.firstScan ? 'This scan starts the local history of call IDs.' :
  coverage?.missing ? 'Some previously counted calls are absent from this scan. Totals may be lower, including after log cleanup.' :
  'Reloading compares call IDs with those previously seen on this computer.'}
This check cannot identify calls it has never seen.${coverage?.untracked ? ' Calls without stable IDs are excluded from this check ('+num(coverage.untracked)+').' : ''}</p>
${missingCallList()}
<div class="arow questions">
<section class="ac"><h3>What isn't counted</h3><ul><li><b>Money.</b> Tokens only. Prices differ by model and plan.</li><li><b>Quota changes.</b> Shown only when two comparable readings exist. Other sessions on the same account can add to them.</li><li><b>Background use.</b> Claude Code also calls the AI in the background and logs only a sum per session. Each Claude conversation shows it separately; no total includes it.</li><li><b>Other tools.</b> Only Claude Code and Codex are read.</li></ul></section>
<section class="ac"><h3>Words used here</h3><dl><dt>Token</dt><dd>The unit AI models count text in.</dd><dt>AI call</dt><dd>One request the tool sends to the model.</dd><dt>AI tool call</dt><dd>The model asking to run something, such as a search or a command.</dd><dt>Conversation turn</dt><dd>One prompt you sent and the AI's work on it. Claude Code can also start one itself, for example when a background task ends.</dd><dt>Conversation</dt><dd>A run of turns. A pause of 15 minutes or more starts a new one.</dd><dt>Conversation time</dt><dd>From the first prompt to the last answer of each conversation, shorter pauses included.</dd></dl></section></div>
    </main>`)
}

async function showEvidence(provider = '') {
  let page
  try {
    const response = await fetch('/evidence'+(provider && '/'+provider))
    if (!response.ok) throw new Error('Evidence page unavailable')
    page = await response.text()
  } catch {
    page = '<main class="about-page"><p>Restart the local server and reload to see this page.</p></main>'
  }
  render('evidence', `<div class="top"><button type="button" class="back" ${action('about')}>‹ About</button>
    <div class="date">How do we know?</div>
    <button type="button" class="test-link" ${action('evidence',provider ? '' : 'claude')}>${provider ? 'Codex' : 'Claude Code'} proof</button>${tabs()}</div>${page}`)
}

document.addEventListener('click', event => {
  const el = event.target.closest('[data-action]')
  if (!el && calOpen && !event.target.closest('.calpop, dialog')) {
    calOpen = false
    scroll = document.querySelector('.col').scrollTop
    return showDay()
  }
  if (!el || el.hasAttribute('aria-current')) return
  const n = Number(el.dataset.value)
  switch (el.dataset.action) {
    case 'inspect':
      example = n
      inspection(n)
      break
    case 'inspectExample':
      inspection(example)
      break
    case 'summary':
    case 'about':
      scroll = document.querySelector('.col')?.scrollTop ?? scroll
      if (el.dataset.action === 'about') showAbout()
      else showSummary()
      break
    case 'evidence':
      scroll = document.querySelector('.col')?.scrollTop ?? scroll
      showEvidence(el.dataset.value)
      break
    case 'anatomy':
      // The link itself navigates. The browser's Back button then returns to this day.
      document.defaultView.history.replaceState(null,'','/#day-'+selected.getTime())
      break
    case 'how':
      document.defaultView.location.assign('/how-it-works')
      break
    case 'checkOwn':
      showAbout()
      document.querySelector('.inspector').scrollIntoView()
      break
    case 'day':
      showDay()
      break
    case 'sumpreset':
      preset = el.dataset.value
      customRange = null
      rangeOpen = false
      showSummary()
      break
    case 'sumcustom':
      rangeOpen = !rangeOpen
      showSummary()
      break
    case 'sumcancel':
      rangeOpen = false
      showSummary()
      break
    case 'sumquick':
      customRange = { from: Date.now() - n*3600000, to: Date.now() + 1 }
      rangeOpen = false
      showSummary()
      break
    case 'sumapply': {
      const from = new Date(`${document.getElementById('sm-fd').value}T${document.getElementById('sm-ft').value}`).getTime()
      const to = new Date(`${document.getElementById('sm-td').value}T${document.getElementById('sm-tt').value}`).getTime()
      if (Number.isNaN(from) || Number.isNaN(to) || to <= from) break
      customRange = { from, to: to + 1 }
      rangeOpen = false
      showSummary()
      break
    }
    case 'more':
      el.previousElementSibling.classList.remove('fold')
      el.remove()
      break
    case 'moreTurns':
      moreTurns.add(n)
      scroll = document.querySelector('.col').scrollTop
      showDay()
      break
    case 'cal':
    case 'calmonth':
      scroll = document.querySelector('.col').scrollTop
      if (el.dataset.action === 'cal') { calOpen = !calOpen; calMonth = new Date(selected.getFullYear(),selected.getMonth(),1) }
      else calMonth = new Date(calMonth.getFullYear(),calMonth.getMonth()+n,1)
      showDay()
      break
    case 'pick':
      selected = new Date(n)
      calOpen = false
      open = -1
      scroll = 0
      showDay()
      break
    case 'today':
    case 'date':
      calOpen = false
      selected = n ? new Date(selected.getFullYear(),selected.getMonth(),selected.getDate()+n) : new Date()
      open = -1
      scroll = 0
      showDay()
      break
    case 'expand':
      scroll = document.querySelector('.col').scrollTop
      open = open === n ? -1 : n
      index = -1
      showDay()
      break
    case 'turn':
      if (n<0 || n>=entries[open].turns.length) return
      scroll = document.querySelector('.col')?.scrollTop ?? scroll
      index = n
      const turn = entries[open].turns[n]
      if (day(turn.start) !== day(selected)) {
        selected = new Date(turn.start)
        scroll = 0
      }
      if (n >= TURN_LIMIT) moreTurns.add(open)
      showTurn()
      break
    case 'back':
      showDay()
      document.querySelector('.tr.h')?.scrollIntoView({block:'nearest'})
  }
})

try {
  const response = await fetch('/entries')
  if (!response.ok) throw new Error('Unable to read local sessions')
  const snapshot = await response.json()
  notes = snapshot.notes
  coverage = snapshot.coverage ?? { unavailable: true }
  legacyScan = !snapshot.accuracy
  accuracy = snapshot.accuracy ?? []
  findings = snapshot.readFindings ?? []
  example = Math.max(0,accuracy.findIndex(r=>r.turns.some(t=>t.entryIndex===0)))
  missingCalls = findings.filter(f => f.rule === 'missing-observed-call')
  entries = snapshot.entries
  claudeReadings = snapshot.claudeReadings
  attachClaudeQuota(entries, claudeReadings)
  codexReadings = entries.filter(e => e.provider === 'Codex')
    .flatMap(e => e.turns.flatMap(t => t.readings)).sort((a,b) => a.time-b.time)
  // The How it works page is a separate document and links back to one screen.
  const { location, history } = document.defaultView
  const screen = { '#summary':showSummary, '#about':showAbout, '#evidence':()=>showEvidence(), '#evidence-claude':()=>showEvidence('claude') }[location?.hash]
  const back = Number(location?.hash?.match(/^#day-(\d+)$/)?.[1])
  if (back) selected = new Date(back)
  if (screen || back) history.replaceState(null,'','/')
  ;(screen ?? showDay)()
} catch (error) {
  document.body.textContent = error.message
}
