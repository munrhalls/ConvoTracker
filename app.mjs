import { sum, attachClaudeQuota, groupBy, IDLE_GAP } from './usage.mjs'
import { topbar } from './topbar.mjs'
import { limitWindows, ownWindows, usageOf } from './estimate.mjs'
import { callOutput, dayStats, dayText, failedChecks, issueValues, presets, rankConversations, reason, resolveWindow, summarize } from './summary.mjs'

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
  const rows = [['in','New input',u.fresh]]
  if (provider !== 'Codex' || u.write) rows.push(['wr','Cache write',u.write])
  rows.push(['rd','Cached context',u.carried],['out','Output',u.output])
  return rows
}
const bar = (u, max = u.total) => parts(u).map(([color,,n]) => swatch(color,ratio(n,max))).join('')
function split(u, provider, max = u.total) {
  return `<div class="bar">${bar(u,max)}</div><div class="leg">${parts(u,provider).map(([color,name,n]) =>
    `<span><s style="background:var(--${color})"></s>${name} ${pct(ratio(n,u.total))}</span>`).join('')}</div>`
}

function providerSplit(list,total) {
  const groups = Object.entries(groupBy(list,providerColor)).sort(([a],[b]) => a.localeCompare(b))
  const shares = groups.map(([color,items]) => {
    const tokens = sum(items).total
    return { color, tokens, share: ratio(tokens,total) }
  })
  return `<div class="bar">${shares.map(p => swatch(p.color,p.share)).join('')}</div>
    <div class="leg">${shares.map(p => `<span><s style="background:var(--${p.color})"></s>${p.color==='claude'?'Claude':'Codex'} ${short(p.tokens)} · ${pct(p.share)}</span>`).join('')}</div>`
}

const windows = [['primary','5 h'],['secondary','week']]
function limitGain(readings,key) {
  const samples = readings.map(r => r[key]).filter(Boolean)
  const a = samples[0], b = samples.at(-1)
  // Reset times in one window can drift by a second between readings.
  if (samples.length < 2 || !a.reset || samples.some((v,i) =>
      !v.reset || Math.abs(v.reset-a.reset) > 1000 || (i && v.used < samples[i-1].used))) return
  return { a, b, gain: +(b.used - a.used).toFixed(2) }
}
function quota(readings, inline = false) {
  return windows.map(([key,name]) => {
    const change = limitGain(readings,key)
    if (!change) return ''
    const { a, b, gain } = change
    if (inline) return `<b>+${gain}%</b> of the ${name}`
    return `<div class="qr" title="Observed change during activity"><span>${name}</span><div class="qb"><i class="a" style="width:${a.used}%"></i><i class="d" style="width:${gain}%"></i></div><em><u>+${gain}</u> → ${b.used}%</em></div>`
  }).filter(Boolean).join(inline ? ' · ' : '')
}
const WEEK = 7*86400000
function providerQuota(provider, readings, weekLink) {
  const rows = windows.map(([key,name]) => {
    const v = readings.findLast(r => r[key])?.[key]
    if (!v || !(v.reset > Date.now())) return ''
    const m = Math.ceil((v.reset - Date.now()) / 60000)
    const reset = m >= 1440 ? Math.ceil(m/1440)+' d' : Math.floor(m/60)+' h '+m%60+' m'
    return `<div class="wq"><span>${name}</span><div class="qb"><i class="a" style="width:${v.used}%"></i></div><em>${v.used}%</em><span>resets in ${reset}</span></div>${key==='secondary' && weekLink ? `<a class="wq-a" href="${rangeAddress({ from:v.reset-WEEK, to:Date.now()+1 },provider==='Codex' ? 'codex' : 'claude')}">See what used it</a>` : ''}`
  }).join('')
  return rows ? `<div class="${provider==='Claude Code'?'cl':'cx'}"><div class="prov"><s></s>${provider}</div>${rows}</div>` : ''
}

// The steps to turn the Claude Code limit on, where its reading would be.
function limitSetup() {
  if (!setup) return '<div class="nolim">no limit reading yet</div>'
  const copy = `<button type="button" ${action('copy')}>Copy</button>`
  // A Windows path starts with a drive or a network share. There the script can also be PowerShell.
  const powershell = /^"?([a-z]:|\/\/)/i.test(setup.script) ? `<p>In a PowerShell script (.ps1):</p><pre>$json = $input | Out-String   # keep this once, at the top
$json | node ${html(setup.script)}</pre>${copy}<p>In a Bash script (.sh):</p>` : ''
  const keep = `${powershell}<pre>input=$(cat)   # keep this once, at the top
printf %s "$input" | node ${html(setup.script)}</pre>${copy}<small>Your status line looks the same. The added command prints nothing.</small>`
  const box = content => `<div class="setup">${content}</div>`
  if (setup.state === 'on' || (setup.state === 'other' && claudeReadings.length)) {
    return box(`<b>${claudeReadings.length ? 'No current reading' : 'Set up ✓ Waiting for the first reading'}</b>Send a prompt in Claude Code, then reload.`)
  }
  if (setup.state === 'other') return box(`<b>Turn on your Claude Code limit: keep your status line, add one line to its script</b>${keep}`)
  const snippet = `"statusLine": {
  "type": "command",
  "command": ${JSON.stringify('node '+setup.script)}
}`
  return `<details class="setup" id="limit-setup"${setupOpen?' open':''}><summary><b>Turn on your Claude Code limit (once)</b> See how close you are to it.</summary><ol><li>Add this inside the outer { } of <code>${html(folders.settings)}</code><pre>${html(snippet)}</pre>${copy}</li><li>Send any prompt in Claude Code.</li><li>Reload this page.</li></ol>
    <details><summary>I already have a status line</summary>${keep}</details><small>Needs a Pro, Max or Ultra plan. Saves only the session ID, time, percentages and reset times, on this computer.</small></details>`
}

function currentQuota(list, weekLink) {
  const present = new Set(list.map(v => v.entry.provider))
  const rows = [['Claude Code',claudeReadings],['Codex',codexReadings]].filter(([p]) => inTool({provider:p})).map(([p,r]) => providerQuota(p,r,weekLink) ||
    (present.has(p) ? `<div class="${p==='Claude Code'?'cl':'cx'}"><div class="prov"><s></s>${p}</div>${p==='Claude Code' ? limitSetup() : '<div class="nolim">no limit reading yet</div>'}</div>` : '')).join('')
  return rows ? `<div class="pan"><h3>Your limits now</h3>${rows}</div>` : ''
}

let folders = { settings:'~/.claude/settings.json', claude:'~/.claude/projects', codex:'~/.codex/sessions' }
let entries, setup, claudeReadings, codexReadings, limitHits = [], selected = new Date(), calOpen = false, calMonth, open = -1, index = 0, scroll = 0
let notes, saving = Promise.resolve()
const unsaved = new Set()
const doneTitle = () => day(selected)===day(Date.now()) ? 'Done today' : 'Done on '+date(selected,false)
const noteKey = entry => entry ? [entry.provider, entry.id, entry.start].join(':') : dayText(selected)
function noteField(entry) {
  const key = noteKey(entry)
  const placeholder = entry ? '+ done' : '+ write what the day got done'
  return `<textarea data-note="${html(key)}" aria-label="${entry?'Done':doneTitle()}" rows="1" placeholder="${placeholder}">\n${html(notes[key])}</textarea>`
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
// What the scan could not open. It is the likely cause of missing calls, so it comes first.
const SKIPPED = [
  [/^unreadable-/,'Some logs could not be opened','Some logs could not be opened, so totals may be too low. They may be in use, too large, or not yours to read.'],
  [/^notes-unavailable$/,'Notes could not be read','Your Done notes could not be read. The file data/notes.json is damaged or in use. It was not changed.'],
  [/^limits-unavailable$/,'Limit readings could not be read','The Claude Code limit readings in data/claude-quota.jsonl could not be opened.']
]
const skipped = () => SKIPPED.filter(([rule]) => findings.some(f => rule.test(f.rule)))
function coverageNotice() {
  if (skipped().length) return skipped()[0][1]
  if (coverage?.unavailable) return 'Call history unavailable'
  if (coverage?.missing) return num(coverage.missing) + (coverage.missing === 1 ? ' missing call' : ' missing calls')
  return ''
}

function tabs(current, inside = false) {
  const buttons = ['Day','Summary','How it works','About'].map(label => {
    const active = label !== current ? '' : inside ? 'class="on"' : 'class="on" aria-current="page"'
    return `<button type="button" ${action(label==='How it works'?'how':label.toLowerCase())} ${active}>${label==='Summary'?'Summaries':label}</button>`
  })
  return `<nav class="tabs" aria-label="Screens">${buttons.join('')}</nav>`
}

function coverageWarning() {
  const notice = coverageNotice()
  return notice ? `<button class="coverage-warning" ${action('about')}>${notice} · All logs</button>` : ''
}

// Older browsers cannot grow a note with its text in CSS (field-sizing).
const NOTE = '.done textarea', fitNotes = globalThis.CSS && !CSS.supports('field-sizing','content')
function fit(note) {
  note.style.height = 'auto'
  note.style.height = note.scrollHeight + 'px'
}
if (fitNotes) document.addEventListener('input', event => { if (event.target.matches(NOTE)) fit(event.target) })

// Screens are drawn again on every change. Keyboard focus goes back to the same control.
let shown
function focused() {
  const el = document.activeElement
  // One link for each tool, told apart by its address.
  if (el?.matches?.('.wq-a')) return `.wq-a[href$="${CSS.escape(el.getAttribute('href').split('?')[1])}"]`
  if (!el?.dataset?.action) return
  const label = el.getAttribute('aria-label')
  return label ? `[aria-label="${CSS.escape(label)}"]` : `[data-action="${el.dataset.action}"][data-value="${CSS.escape(el.dataset.value ?? '')}"]`
}

function render(view, nav, content) {
  const focus = view === shown && focused()
  shown = view
  if (view !== 'day') calOpen = false
  const style = view === 'turn' ? 'turn' : 'day'
  for (const id of ['day','turn']) {
    const link = document.getElementById(id), media = id === style ? 'all' : 'not all'
    // Safari applies the attribute later, too late for the scroll position set after drawing.
    // The attribute is for a stylesheet that is still loading.
    if (link.sheet) link.sheet.media.mediaText = media
    else link.media = media
  }
  document.title = 'TokenCostLens · ' + view
  document.body.innerHTML = topbar(nav) + content + '<dialog id="inspection" aria-labelledby="inspection-title"></dialog>'
  if (fitNotes) document.querySelectorAll(NOTE).forEach(fit)
  if (focus) document.querySelector(focus)?.focus({preventScroll:true})
}

const TURN_LIMIT = 15
const moreTurns = new Set()
function turnList(e,turns) {
  const id = entries.indexOf(e)
  const max = Math.max(...turns.map(t => t.usage.total))
  const cut = turns.length > TURN_LIMIT && !moreTurns.has(id)
  const rows = turns.map(t => {
    const i = e.turns.indexOf(t)
    const groups = groupBy(tools(t), tool => tool.name)
    const text = Object.entries(groups).map(([name,v]) => name + (v.length>1 ? '×'+v.length : '')).join(', ')
    const summary = compactions(t) && t.prompt ? 'Context compaction · ' + label(t) : label(t)
    const u = t.usage, prev = e.turns[i-1]?.usage.total
    const cue = compactions(t) ? 'compaction' : u.write/u.total >= .25 ? 'cache write' : u.output/u.total >= .25 ? 'long output' : u.fresh/u.total >= .25 ? 'new input' : 'cached context'
    const change = prev == null ? '<b>first turn</b>' : `<b>${u.total>=prev?'+':'−'}${short(Math.abs(u.total-prev))}</b> ${cue}`
    return `<button type="button" class="tr${index===i?' h':''}" ${action('turn',i)}><span class="t">T${i+1}</span><span class="p" title="${html(summary)}">${html(summary)}</span>
      <span class="k" title="${html(text)}">${tools(t).length} tool call${tools(t).length===1?'':'s'}${text ? ' · '+html(text) : ''}</span>
      <span class="b" title="${num(u.total)}"><span class="m">${bar(u,max)}</span><span>${short(u.total)}</span></span><span class="dl">${change}</span><span class="d">${duration(t.end-t.start)}</span><span class="c">›</span></button>`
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
  return `<div class="background">${text} · <a href="/conversations/${encodeURIComponent(e.id)}/${e.start}#background">What is this?</a></div>`
}
const traceOf = e => accuracy.findIndex(r => r.provider===e.provider && r.id===e.id)
const failures = (e,turns) => failedChecks(accuracy[traceOf(e)],entries.indexOf(e),turns.map(t => e.turns.indexOf(t)))

// What a row of Day opens: the conversation's tokens, its turns, and the way to its evidence.
function card(view, max) {
  const {entry:e, turns, usage} = view
  const id = entries.indexOf(e)
  const trace = traceOf(e), failed = failures(e,turns)
  const efforts = distinct(turns.map(t=>t.effort)), models = distinct(turns.map(t=>t.model))
  const q = quota(turns.flatMap(t => t.readings))
  const peak = Math.max(...turns.map(t => t.usage.total))
  return `<div class="card ${providerColor(e)==='claude'?'cl':'cx'}${failed.length?' bad':''}" data-trace="${html(e.id)}">
    <div class="meta"><b>${html(e.provider)}</b>${models ? ' · '+html(models) : ''}${efforts ? ` · effort <b>${html(efforts)}</b>` : ''} · <b>${turns.flatMap(tools).length}</b> AI tool calls · ${span(view)}, ${duration(view.end-view.start)}${view.start !== e.start ? ' · started on an earlier day' : e.gap ? ` · resumed after ${Math.floor(e.gap/60000)} min` : ''}</div>
    ${failed.length ? `<div class="warn"><span><b>⚠ Check failed. These numbers may be wrong.</b> ${distinct(failed.map(i=>reason(i.rule))).replaceAll('., ','. ')}</span><button type="button" ${action('inspect',trace)}>See the check</button></div>` : ''}
    <div class="body"><div class="tok"><div class="sec">Tokens</div><div class="tot"><b title="${num(usage.total)}">${short(usage.total)}</b> tokens logged${turns.length>1 ? ` · peak turn <b title="${num(peak)}">${short(peak)}</b>` : ''}</div>${split(usage,e.provider,Math.sqrt(usage.total*max))}${backgroundLine(e)}</div>
      ${q ? `<div class="q">${q}</div>` : ''}</div>
    <div class="cta-row"><a class="go" ${action('leave',id)} href="/conversations/${encodeURIComponent(e.id)}/${e.start}">Open conversation cost anatomy →</a>
      ${trace<0 ? '' : `<button type="button" class="test-link" ${action('inspect',trace)}>Check these numbers</button>`}</div>
    ${turnList(e,turns)}<div class="done">${noteField(e)}</div></div>`
}

const CAL = '<svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><rect x="2" y="3.5" width="14" height="12" rx="2"/><path d="M2 7.5h14M6 2v3M12 2v3"/></svg>'
function calPopup() {
  const y = calMonth.getFullYear(), m = calMonth.getMonth()
  const has = new Set(entries.filter(inTool).flatMap(e => e.turns.map(t => day(t.start))))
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

let setupOpen = false
document.addEventListener('toggle', event => {
  if (event.target.id==='limit-setup') setupOpen = event.target.open
}, true)

// Day shows both tools together, or one. The address keeps the choice.
const TOOLS = [['','Both'],['claude','Claude Code'],['codex','Codex']]
let tool = '', byTime = false
const inTool = e => !tool || providerColor(e) === tool
const pills = (name,value,label,items) => `<div class="rk-seg" role="group" aria-label="${label}">${items.map(([key,text]) =>
  `<button type="button" ${action(name,key)} aria-pressed="${key===value}">${text}</button>`).join('')}</div>`
const toolPills = () => new Set(entries.map(e => e.provider)).size > 1 ? pills('tool',tool,'AI tool',TOOLS) : ''

// Day and Summaries show the same numbers of a list of conversations. Each row is { entry, turns, usage }.
const usedShare = (n,all) => n === undefined ? 'no price' : all ? pct(ratio(n,all)) : '–'
const usedBy = list => list.reduce((n,v) => n+v.used,0)
const withUsage = v => { const u = usageOf(v.turns,v.entry.provider); return { ...v, ...u, used:u.parts.reduce((a,b) => a+b) } }
// Undefined when nothing here has a price: that is not the same as no usage.
const priced = list => usedBy(list) || (list.some(v => v.unpriced) ? undefined : 0)
const bySize = (a,b) => b.used-a.used || b.usage.total-a.usage.total
const byProvider = list => Object.entries(groupBy(list,v => v.entry.provider)).sort(([a],[b]) => a.localeCompare(b))
const usageLink = (list,text) => `<a href="/how-it-works${byProvider(list)[0]?.[0]==='Codex' ? '' : '/claude'}#usage">${text}</a>`

const TOP = 10
let moreRows = false
// `row` gets the row's cells and puts them in a button or a link. `rest` names the rows that are left.
function usageList(rows,used,count,row,rest) {
  const max = Math.max(...rows.map(v => v.used)), left = rows.slice(count)
  const items = rows.slice(0,count).map(v => row(v,(when,turns,note,arrow) => `<span class="cv-n"><b title="${title(v.entry)}">${title(v.entry)}</b>
      <small>${when} · <s style="background:var(--${providerColor(v.entry)})"></s>${html(v.entry.provider)} · ${turns}${failures(v.entry,v.turns).length ? ' · <em>⚠ check failed</em>' : ''}${note}</small></span>
      <span class="rk-b">${swatch(providerColor(v.entry),ratio(v.used,max))}</span><b class="cv-u">${usedShare(priced([v]),used)}</b><span class="cv-t" title="${num(v.usage.total)}">${short(v.usage.total)}</span><span class="cv-c">${arrow}</span>`)).join('')
  return `<div class="cv cv-h"><span>Conversation</span><span></span><span class="cv-u">Usage</span><span class="cv-t">Tokens</span><span></span></div><ol>${items}</ol>
    ${left.length ? `<button type="button" class="show-all" ${action('moreRows')}>${rest(left,part => used ? ` · ${usedShare(usedBy(part),used)} of usage` : '')}</button>` : ''}`
}
const usageSection = (list,order,content) => `<section class="day-list"><div class="rk-h"><h2 class="ch">Where your usage went</h2>${order}</div>
      <p>Usage = tokens × published price${byProvider(list).length > 1 ? ', so both tools share one scale' : ''}. ${usageLink(list,'How is that known?')}</p>
      ${content}</section>`
const turnCount = n => `${n} turn${n===1?'':'s'}`

// Every conversation of the day once, the biggest use first. A row opens in place.
function dayList(list,used) {
  const rows = byTime ? list : [...list].sort(bySize)
  // An open conversation is never behind the button.
  const all = moreRows || onlyFailed || rows.slice(TOP).some(v => v.entry === entries[open])
  const most = Math.max(...list.map(v => v.usage.total))
  return usageList(rows,used,all ? rows.length : TOP,(v,cells) => {
    const id = entries.indexOf(v.entry), on = open===id, note = notes[noteKey(v.entry)]
    return `<li id="card-${id}"${on?' class="on"':''}><button type="button" class="cv" ${action('expand',id)} aria-expanded="${on}">${cells(clock(v.start),turnCount(v.turns.length),note && !on ? ' · Done: '+html(note) : '',on?'▾':'▸')}</button>${on ? card(v,most) : ''}</li>`
  },(left,share) => `Show ${left.length} more${share(left)}`)
}

// The nearest days with conversations, so a click never lands on an empty one.
function dayStep() {
  const from = new Date(selected).setHours(0,0,0,0), to = new Date(selected).setHours(24,0,0,0)
  let before = -Infinity, after = Infinity
  for (const e of entries.filter(inTool)) for (const t of e.turns) {
    if (t.start < from) before = Math.max(before,t.start)
    if (t.start >= to) after = Math.min(after,t.start)
  }
  const button = (time,sign,name) => `<button type="button" class="step-day" aria-label="${name} day with conversations" ${Number.isFinite(time) ? action('pick',time) : 'disabled'}>${sign}</button>`
  return button(before,'‹','Previous')+button(after,'›','Next')
}

function noConversations(when) {
  if (!entries.length) return `<div class="empty"><b>No conversations found on this computer yet.</b><p>TokenCostLens reads the logs that Claude Code keeps in <code>${html(folders.claude)}</code> and Codex keeps in <code>${html(folders.codex)}</code>.</p><p>Use one of them, then reload this page.</p></div>`
  return `<div class="empty"><b>No ${tool ? TOOLS.find(([key]) => key===tool)[1]+' ' : ''}conversations ${when}.</b><p><button type="button" class="cta" ${action('newest')}>Go to the newest conversation</button></p></div>`
}

// Rows of [color, name, tokens, usage]: the same two numbers as in the list.
const useTable = (head,rows,used) => `<table class="est"><tr><th>${head}</th><th>Usage</th><th>Tokens</th></tr>${rows.map(([color,name,tokens,n]) =>
  `<tr><td>${color ? `<i style="background:var(--${color})"></i>` : ''}${html(name)}</td><td><b>${usedShare(n,used)}</b></td><td title="${num(tokens)}">${short(tokens)}</td></tr>`).join('')}</table>`
const useRow = (name,items,color) => [color,name,sum(items).total,priced(items)]
// One row for each name, the biggest first. One name alone needs no table.
function groupTable(head,list,key,used,top = Infinity,others) {
  const groups = Object.entries(groupBy(list,key)).map(([name,items]) => ({ name, items, used:usedBy(items), usage:sum(items) })).sort(bySize)
  if (groups.length < 2) return ''
  const rest = groups.slice(top)
  return useTable(head,[...groups.slice(0,top).map(g => useRow(g.name,g.items)),...(rest.length ? [useRow(`${others} (${rest.length})`,rest.flatMap(g => g.items))] : [])],used)
}
const toolTable = list => { const groups = byProvider(list); return groups.length > 1 ? useTable('AI tool',groups.map(([name,items]) => useRow(name,items,providerColor(items[0].entry))),usedBy(list)) : '' }
function kindTable(list) {
  const u = sum(list), parts = list.reduce((all,v) => all.map((n,i) => n+v.parts[i]),[0,0,0,0])
  return useTable('Kind of token',[['rd','Cached context',u.carried,parts[0]],['wr','Cache write',u.write,parts[1]],['in','New input',u.fresh,parts[2]],['out','Output',u.output,parts[3]]].filter(r => r[2]),usedBy(list))
}
function leftOut(list) {
  const unpriced = {}
  for (const v of list) for (const [model,n] of Object.entries(v.unpriced ?? {})) unpriced[model] = (unpriced[model] ?? 0)+n
  return Object.entries(unpriced).map(([model,n]) => `<p><b>Not in usage:</b> ${short(n)} tokens of ${html(model)}, which has no published price here.</p>`).join('')
}
function numbers(list,count,active) {
  const turns = list.flatMap(v => v.turns)
  const time = active >= 3600000 ? Math.floor(active/3600000)+' h '+Math.floor(active/60000)%60 : duration(active)
  const stats = [[num(count),'conversations started'],[time,'conversation time'],[short(sum(list).total),'tokens used'],[num(turns.flatMap(tools).length),'AI tool calls'],[num(turns.filter(t=>!t.continued).length),'conversation turns']]
  return `<div class="nums">${stats.map(([v,k]) => `<div><b>${v}</b><span>${k}</span></div>`).join('')}</div>`
}

let onlyFailed = false
function showDay() {
  const {cards,count,active} = dayStats(entries.filter(inTool),selected)
  const list = cards.map(withUsage)
  const today = day(selected) === day(Date.now())
  const failed = list.filter(v => failures(v.entry,v.turns).length)
  if (!failed.length) onlyFailed = false
  render('day', tabs('Day'), `<div class="top">${toolPills()}<div class="when"><button type="button" class="date cal" ${action('cal')} aria-expanded="${calOpen}">${CAL}${date(selected)}<span>▾</span></button>${calOpen ? calPopup() : ''}</div>${dayStep()}<button type="button" class="pill" ${action('today')}>Today</button>
    ${coverageWarning()}</div>
    <div class="main"><div class="col">${!list.length ? noConversations('on this day') : usageSection(list,list.length>1 ? pills('order',byTime?'time':'','Order',[['','Most usage'],['time','Latest']]) : '',dayList(onlyFailed ? failed : list,usedBy(list)))}</div><div class="side">${currentQuota(list)}
    <div class="pan"><h3>${today?'Today':date(selected,false)}</h3>
    ${numbers(list,count,active)}
    ${failed.length ? `<div class="warn count"><span>⚠ ${failed.length} of ${list.length} conversation${list.length===1?' has':'s have'} a failed check.</span><button type="button" ${action('failed')} aria-pressed="${onlyFailed}">${onlyFailed?'Show all':'Show '+(failed.length===1?'it':'them')}</button></div>` : ''}
    ${toolTable(list)}${list.length ? kindTable(list) : ''}${leftOut(list)}</div>
    <div class="pan"><h3>${doneTitle()}</h3><div class="dn">${noteField()}</div></div></div></div>`)
  document.querySelector('.col').scrollTop = scroll
}

function costs(u) {
  const values = [u.carried, u.write, u.fresh, u.output]
  const labels = [['Cached context','re-read from the cache','rd'],['Cache write','written to cache','wr'],['New input','not cached','in'],['Output','reasoning, tool calls and the answer','out']]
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
    <div class="lbl">${turns.map((t,i) => `<div class="${i===index?'cur':''}"><button type="button" ${action('turn',i)} aria-label="Turn ${i+1}, ${num(t.usage.total)} tokens"${i===index?' aria-pressed="true"':''}>T${i+1}<small>${short(t.usage.total)}</small></button></div>`).join('')}</div></div>
    <div class="leg"><span><s style="background:var(--rd)"></s>Cached context</span><span><s style="background:var(--wr)"></s>new in this turn</span></div>`
}

function showTurn() {
  const e = entries[open], t = e.turns[index]
  const q = quota(t.readings,true)
  const stats = [[short(t.calls[0]?.usage.carried ?? 0),'context carried in'],[t.calls.length,'AI calls'],[tools(t).length,'tool calls'],[duration(t.end-t.start),'duration']]
  render('turn', tabs('Day',true), `<div class="top" style="--c:var(--${providerColor(e)})"><button type="button" class="back" ${action('back')}>‹ Day</button>
    <div class="crumb">${date(t.start,false)} · <s></s><b>${title(e)}</b> · ${span(e)}</div>
    <div class="pager"><button type="button" class="nav" ${action('turn',index-1)} aria-label="Previous turn" aria-disabled="${index===0}">‹</button><div class="t">Turn ${index+1} of ${e.turns.length}</div>
    <button type="button" class="nav" ${action('turn',index+1)} aria-label="Next turn" aria-disabled="${index===e.turns.length-1}">›</button></div>${coverageWarning()}</div>
    <div class="main"><div class="left">
    <section class="pr"><div class="tag">PROMPT <span>${t.prompt?'you · ':''}${clock(t.promptTime ?? t.start,true)}</span></div>
    <p class="fold">${html(label(t))}</p></section>
    <section class="wk"><div class="tag">WORK <span>${t.calls.length} AI calls · ${tools(t).length} tool calls · ${duration(t.end-t.start)}</span></div>${work(t)}</section>
    <section class="rs"><div class="tag">RESULT <span>as shown in the CLI</span></div><pre class="fold">${t.result?'<i>●</i> '+html(t.result):'—'}</pre></section></div>
    <div class="right"><div class="pan"><h3>Cost of this turn</h3><div class="big">${num(t.usage.total)}<span>tokens</span></div>
    ${q ? `<div class="sub" title="Observed change during activity">limit ${q}</div>` : ''}
    <div class="st">${stats.map(([v,k]) => `<div><b>${v}</b><span>${k}</span></div>`).join('')}</div>
    ${costs(t.usage)}<div class="sum"><span>Total</span><span>${num(t.usage.total)}</span></div></div>
    <div class="pan"><h3>Every turn of this conversation</h3>${chart(e.turns)}</div></div></div>`)
  for (const el of document.querySelectorAll('.fold')) {
    if (el.scrollHeight>el.clientHeight+1) el.insertAdjacentHTML('afterend','<button type="button" class="show-all" data-action="more">show all</button>')
  }
  document.querySelector('.chart .cur').scrollIntoView({block:'nearest',inline:'nearest'})
}

let preset = 'Last 7 days', customRange = null, rangeOpen = false, periodRows = TOP, periodScroll = 0
function lengthText(ms) {
  const minutes = Math.floor(ms/60000), days = Math.floor(minutes/1440), hours = Math.floor(minutes/60)%24
  return (days ? days + (days === 1 ? ' day ' : ' days ') : '') + (days || hours ? hours + ' h ' : '') + minutes%60 + ' m'
}

function smDates(name, {from,to}) {
  if (name === 'Custom range') return `${date(from)} ${clock(from)} – ${date(to-1)} ${clock(to-1)}`
  if (day(from) === day(to-1)) return date(from,false)
  if (name === 'This month') return `${new Date(from).getDate()} – ${new Date(to-1).toLocaleDateString('en-GB',{day:'numeric', month:'short', year:'numeric'})} · so far`
  return `${date(from,false)} – ${date(to-1,false)}`
}

const assumptions = 'Other output: the log does not say what it was. For turns with a result, the app assigns the last call’s remainder to the answer if it reports detail and has no tools, compaction or known abort. This may include commentary. The app estimates the rest as work.'

function allocation(split,estimates=true) {
  if (split.unallocated==null) return '<p>Restart the local server to see output details.</p>'
  const value = split.measured==null ? 'unknown' : num(split.measured)
  const missing = split.unknown ? ' · '+num(split.unknown)+(split.unknown===1?' call':' calls')+' without usable detail' : ''
  const estimate = estimates ? `<br>Of the other output: estimated work ${num(split.work)} · estimated answer ${num(split.answer)}` : ''
  return `<div class="allocation">Of the output: thinking ${value} · <span title="The log does not say what it was">other ${num(split.unallocated)}</span>${missing}${split.invalid ? '<br>Conflicting output counts' : estimate}</div>`
}

// A pause of 15 minutes starts a new row. Say when rows are parts of one session,
// or its real size stays hidden.
function sessionNote({ entry:e },list) {
  const parts = list.filter(v => v.entry.id===e.id && v.entry.provider===e.provider), used = priced(parts)
  return parts.length < 2 ? '' : ` · one of ${parts.length} parts of a paused session${used ? `: ${usedShare(used,usedBy(list))} together` : ''}`
}

const HEAVY = 150000
// Only the re-read context of long calls can be saved, so only that is counted.
function advice(list) {
  const found = byProvider(list).flatMap(([provider,items]) => {
    const long = items.flatMap(v => v.turns).map(t => ({ ...t, calls:t.calls.filter(c => c.usage.carried > HEAVY) }))
    const share = ratio(usageOf(long,provider).parts[0],usedBy(items))
    return share < 10 ? [] : [`${pct(share)} of your ${html(provider)} usage`]
  })
  return found.length ? `<p class="advice"><b>How to use less:</b> ${found.join(' and ')} is AI calls re-reading long conversations (over ${short(HEAVY)} tokens each). Start a new conversation for a new task, or use <code>/compact</code>, to save part of that.</p>` : ''
}

// The conversations of the period, each with its turns that start inside it. The biggest use first, as on Day.
function periodList(list) {
  return usageList(list,usedBy(list),periodRows,(v,cells) => {
    const { entry:e, turns } = v, all = e.turns.length
    return `<li><a class="cv" href="/conversations/${encodeURIComponent(e.id)}/${e.start}">${cells(date(turns[0].start,false),turns.length === all ? turnCount(all) : `${turns.length} of ${turnCount(all)} in this period`,sessionNote(v,list),'›')}</a></li>`
  },(left,share) => left.length > MORE ? `Show ${MORE} more of ${num(left.length)} left${share(left)}` : `Show ${left.length} more${share(left)}`)
}
const MORE = 20

function modelTable(list) {
  const calls = list.flatMap(v => v.turns.flatMap(t => t.calls.map(call => withUsage({ entry:v.entry, turns:[{ ...t, calls:[call] }], usage:call.usage, model:call.model ?? t.model ?? 'unknown model' }))))
  const table = groupTable('Model',calls,v => v.model,usedBy(list))
  return table && `${table}<p>A smaller model has a lower price for the same tokens. See the prices: ${byProvider(list).map(([name,items]) => usageLink(items,name)).join(' · ')}</p>`
}

let drawn
function showSummary(range = customRange ?? resolveWindow(preset,entries)) {
  drawn = range
  const name = customRange ? 'Custom range' : preset
  const own = entries.filter(inTool), { count, active } = summarize(own,range)
  const list = rankConversations(own,range).map(withUsage).sort(bySize)
  const first = Math.min(...own.map(e => e.start)), toolName = tool && TOOLS.find(([key]) => key===tool)[1]+' '
  const early = own.length && range.from < new Date(first).setHours(0,0,0,0) ? ` · your ${toolName}logs start ${new Date(first).toLocaleDateString('en-GB',{ day:'numeric', month:'short', year:'numeric' })}` : ''
  const chips = presets.map(name => {
    const on = !customRange && name === preset
    return `<button type="button" class="sm-chip${on ? ' sm-on' : ''}" ${action('sumpreset', name)} aria-pressed="${on}">${name}</button>`
  }).join('')
  const custom = `<button type="button" aria-expanded="${rangeOpen}" class="sm-chip sm-cu${rangeOpen ? ' sm-open' : ''}${customRange && !rangeOpen ? ' sm-on' : ''}" ${action('sumcustom')}>
    <svg width="16" height="16" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="2" y="3.5" width="14" height="12" rx="2"/><path d="M2 7.5h14M6 2v3M12 2v3"/></svg>Custom range ${rangeOpen ? '▴' : '▾'}</button>`
  const dates = customRange ? { from: customRange.from, to: customRange.to - 1 } : { from: Date.now() - WEEK, to: Date.now() }
  const field = (id, value, type) => `<input type="${type}" id="${id}" value="${value}">`
  const calIcon = '<svg width="16" height="16" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="2" y="3.5" width="14" height="12" rx="2"/><path d="M2 7.5h14M6 2v3M12 2v3"/></svg>'
  const strip = !rangeOpen ? '' : `<div class="sm-rng">
      <div role="group" aria-label="From"><label>From</label><div class="sm-f"><div>${calIcon}${field('sm-fd', dayText(dates.from), 'date')}</div><div>${field('sm-ft', clock(dates.from), 'time')}</div></div></div>
      <span class="sm-arr">→</span>
      <div role="group" aria-label="To"><label>To</label><div class="sm-f"><div>${calIcon}${field('sm-td', dayText(dates.to), 'date')}</div><div>${field('sm-tt', clock(dates.to), 'time')}</div></div></div>
      <div class="sm-quick">Quick: <button type="button" ${action('sumquick', 1)}>Last hour</button><button type="button" ${action('sumquick', 6)}>Last 6 hours</button><button type="button" ${action('sumquick', 24)}>Last 24 hours</button></div>
      <div class="sm-len">Length${customRange ? ` <b>${lengthText(customRange.to - customRange.from)}</b>` : ''}</div>
      <div class="sm-err" id="sm-err" role="alert"></div><div class="sm-act"><button type="button" ${action('sumcancel')}>Cancel</button><button type="button" class="sm-go" ${action('sumapply')}>Apply</button></div>
    </div>`
  render('summary', tabs('Summary'), `<div class="top">${toolPills()}<div class="date">Summaries</div>${coverageWarning()}</div><main class="sm-page">
    <div class="sm-bar">${chips}${custom}</div>${strip}
    <div class="main"><div class="col">${list.length ? usageSection(list,'',advice(list)+periodList(list)) : noConversations('in this period')}</div><div class="side">${currentQuota(list,true)}
    <div class="pan"><h3>${name}</h3><p>${smDates(name,range)}${early}</p>${list.length ? `
    ${groupTable('Project',list,v => v.entry.project || 'No project name',usedBy(list),5,'Other projects')}
    ${numbers(list,count,active)}${toolTable(list)}${modelTable(list)}${kindTable(list)}${leftOut(list)}` : ''}</div></div></div></main>`)
  document.querySelector('.col').scrollTop = periodScroll
}

function redrawSummary() {
  periodScroll = document.querySelector('.col').scrollTop
  // The same period, also when midnight has passed since.
  showSummary(drawn)
}

function missingCallList() {
  if (!missingCalls.length) return ''
  const rows = missingCalls.map(f => `<li>${html(f.provider)} · trace <code>${html(f.trace)}</code> · call <code>${html(f.id)}</code></li>`)
  return `<details class="missing-calls"><summary>Previously seen calls missing from all current totals (${num(rows.length)})</summary><ul>${rows.join('')}</ul></details>`
}

let accuracy = [], findings = [], legacyScan = false

// Shown words only. Code and logs keep the original values.
const GRADES = { Verified:'Check passed', Partial:'Can’t fully check', Disqualified:'Check failed' }
const gradeName = status => GRADES[status] ?? html(status)
const COMPONENTS = { fresh:'New input', carried:'Cached context', write:'Cache write', output:'Output', reasoning:'Thinking', thinking:'Thinking', work:'Work', answer:'Answer' }

function grade(status) {
  return `<strong class="grade ${html(status)}">${gradeName(status)}</strong>`
}

function checks(result) {
  const passed = [...new Set(result.passed)].map(rule=>html(rule)).join(' · ')
  const issues = result.issues.map(i => {
    const [app,log] = issueValues(i), values = i.actual != null && i.expected != null ? ` · this app ${html(app)}, the log ${html(log)}` : ''
    return `<li>${grade(i.grade)} ${i.grade==='Disqualified' ? reason(i.rule)+' ' : ''}<code>${html(i.rule)}${i.field ? ' '+html(i.field) : ''}</code>${i.line ? ' · Line '+html(i.line) : ''}${values}</li>`
  }).join('')
  return `${issues ? '<ul>'+issues+'</ul>' : ''}${passed ? '<details class="technical"><summary>Technical details</summary><p>Passed · '+passed+'</p></details>' : ''}`
}

function grades(r) {
  return `<div class="grades">${Object.entries({Totals:r.total, Breakdown:r.anatomy, Arithmetic:r.arithmetic, 'Missing calls':r.coverage})
    .map(([name,value])=>`<div>${name} ${grade(value)}</div>`).join('')}</div>
    <div class="components">${Object.entries(r.components).map(([k,v])=>`<span>${COMPONENTS[k] ?? html(k)} ${grade(v)}</span>`).join('')}</div>`
}

function buckets(u) {
  const total = u.carried+u.write+u.fresh+u.output
  return `<div class="equation">${num(u.carried)} cached context + ${num(u.write)} cache write + ${num(u.fresh)} new input + ${num(u.output)} output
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
    ${buckets(call.usage)}${allocation(callOutput(provider,call),false)}<b>Original usage</b><pre>${html(JSON.stringify(evidence?.usage,null,2) ?? 'Unavailable')}</pre>${note}</details>`
}

// The same rule as the red mark on Day.
const failedIssues = r => [r,...r.turns].flatMap(x=>x.issues).filter(i=>i.grade==='Disqualified')

function verdict(r) {
  const failed = failedIssues(r)
  const [state,head,text] = failed.length ? ['bad','A check failed. These numbers may be wrong.',distinct(failed.map(i=>reason(i.rule))).replaceAll('., ','. ')]
    : r.arithmetic==='Verified' ? ['ok','The numbers match the log and add up.','No log can prove that every call was written down, so real use can be higher.']
    : ['part','No mistake found, but not everything could be checked.','The log leaves out some detail, so real use can be higher.']
  return `<p class="verdict ${state}"><b>${head}</b> ${text}</p>`
}

// The dialog renders the graded snapshot. Never infer a grade from the equation.
function proof(r) {
  const turns = r.turns.map(t=>entries[t.entryIndex].turns[t.index])
  const read = findings.filter(f=>f.provider===r.provider && f.trace===r.id)
  const name = r.turns.length ? title(entries[r.turns[0].entryIndex]) : ''
  const all = x => `<details class="technical"${failedIssues({issues:x.issues,turns:[]}).length?' open':''}><summary>All checks</summary>${grades(x)}${checks(x)}</details>`
  return `<article class="proof">
    <h2>${html(r.provider ?? 'Scan')}${name ? ' · '+name : ''}</h2>
    ${verdict(r)}
    ${turns.length ? buckets(sum(turns)) : '<p>No accepted turns for this record.</p>'}
    <p>The whole session, across all days · ${num(turns.length)} ${turns.length===1?'turn':'turns'} · log <code>${html(r.id ?? 'No trace ID')}</code></p>
    ${all(r)}
    ${read.length ? `<details><summary>Reader findings (${read.length})</summary><pre>${html(JSON.stringify(read,null,2))}</pre></details>` : ''}
    ${turns.length ? '<p class="hint">Open a turn, then a call, to see the original numbers from the log.</p>' : ''}
    ${r.turns.map((t,i)=>{
      const turn = turns[i]
      return `<details class="evidence-turn"${i===0?' open':''}>
        <summary>Turn ${t.index+1} · ${date(turn.start,false)} ${clock(turn.start)} · ${num(turn.usage.total)} tokens${failedIssues({issues:t.issues,turns:[]}).length ? ' '+grade('Disqualified') : ''}</summary>
        ${turns.length>1 ? buckets(turn.usage) : ''}
        ${allocation(t)}
        ${all(t)}${turn.calls.map((c,j)=>callEvidence(c,j,r.provider)).join('')}</details>`
    }).join('')}<details class="technical"><summary>How output is split</summary><p>${assumptions}</p></details></article>`
}

const legend = `<details class="technical"><summary>What the labels mean</summary><div class="meaning">${grade('Verified')} Evidence supports this check.
  ${grade('Partial')} Evidence is incomplete or estimated.
  ${grade('Disqualified')} A check failed.
  <p>A healthy record still says “Can’t fully check” for its totals: no log can prove that every call was written down.</p>
  <p>Even a balanced sum can miss calls. Work and answer are estimates. These checks cover logged tokens and cannot confirm billing.</p></div></details>`

function inspection(index) {
  const dialog = document.getElementById('inspection')
  dialog.innerHTML = `<header><h2 id="inspection-title">Check these numbers</h2>
    <form method="dialog"><button class="cta" autofocus>Close</button></form></header>
    <div class="inspection-body">${proof(accuracy[index])}${legend}${accuracy[index].provider ? `<p><button type="button" class="test-link" ${action('evidence',accuracy[index].provider==='Codex'?'':'claude')}>How do you know? See the proof, step by step</button></p>` : ''}</div>`
  dialog.showModal()
  dialog.scrollTop = 0
}

// The chart uses one of the reader's own turns, never typed-in numbers.
function sampleTurn() {
  const bad = new Set(accuracy.filter(r=>r.total==='Disqualified').map(r=>r.provider+' '+r.id))
  return entries.filter(e=>!bad.has(e.provider+' '+e.id))
    .flatMap(entry=>entry.turns.map((turn,i)=>({entry,turn,i,calls:turn.calls.slice(0,8)})))
    .filter(({calls,turn})=>calls.length>2 && turn.usage.total && calls.at(-1).usage.total>=calls[0].usage.total)
    .sort((a,b)=>b.turn.start-a.turn.start)[0]
}

const TYPES = {
  'Cached context':'The conversation so far, read again with every AI call. Charged at the cheapest rate, so it likely takes a smaller share of your limit.',
  'Cache write':'New text saved so it can be read again cheaply.',
  'New input':'Text sent for the first time and not saved.',
  'Output':'What the model wrote: thinking, tool calls and answers.'
}

function aboutWhere() {
  const name = 'Last 7 days', {from,to} = resolveWindow(name,entries)
  const turns = entries.flatMap(e=>e.turns.map(turn=>({provider:e.provider,usage:turn.usage,start:turn.start}))).filter(t=>t.start>=from && t.start<to)
  const u = sum(turns)
  const rows = parts(u).sort((a,b)=>b[2]-a[2]).map(([color,type,n])=>
    `<tr><th scope="row"><s style="background:var(--${color})"></s>${type}</th><td>${TYPES[type]}</td>${u.total ? `<td class="n">${num(n)}</td><td class="n"><b>${pct(ratio(n,u.total))}</b></td>` : ''}</tr>`).join('')
  const table = `<table class="where">${rows}</table>`
  if (!u.total) return `<h2>Where your tokens go</h2><p>No use in the last 7 days. Tokens come in four types:</p>${table}`
  return `<h2>Where your tokens went in the last 7 days</h2>
    <div class="big"><b title="${num(u.total)}">${short(u.total)}</b> tokens</div><div class="bar">${bar(u)}</div>${table}
    <div class="by">${providerSplit(turns,u.total)}</div>
    <p><button type="button" class="cta" ${action('sumpreset',name)}>See which conversations used the most</button></p>`
}

function aboutGrowth(sample) {
  if (!sample) return '<p>A chart appears here once your logs hold a turn with several AI calls.</p>'
  const {calls,turn,entry,i} = sample, max = Math.max(...calls.map(c=>c.usage.total)), all = turn.calls.length
  return `<div class="grow">${calls.map((c,n)=>`<div title="Call ${n+1}: ${num(c.usage.total)} tokens"><span><em>${short(c.usage.total)}</em>${parts(c.usage,entry.provider).map(([color,,v])=>
    `<i style="background:var(--${color});height:${ratio(v,max)*1.1}px"></i>`).join('')}</span><small>${n+1}</small></div>`).join('')}</div>
    <p>${all>calls.length ? `The first ${calls.length} of ${all}` : `All ${all}`} AI calls in one of your turns, ${date(turn.start,false)} ${clock(turn.start)}. Whole turn: ${num(turn.usage.total)} tokens. <a href="${turnAddress(entry,i)}">Open this turn</a></p>`
}

function checkCounts(list) {
  const failed = list.filter(r=>failedIssues(r).length)
  const full = list.filter(r=>!failed.includes(r) && r.arithmetic==='Verified').length
  return { failed, full, some:list.length-full-failed.length }
}
// One background count per session: its conversations share it.
const backgrounds = () => [...new Map(entries.filter(e=>e.provider==='Claude Code').map(e=>[e.id,e.background])).values()].filter(b=>b?.status==='known')

// The evidence page follows one example. The reader's own logs come first.
function ownAnswer(name) {
  const list = accuracy.filter(r=>r.provider===name)
  if (legacyScan || !list.length) return `<section class="mine"><h2>Your own logs</h2><p>${legacyScan ? 'Restart the local server to see the checks of your own logs here.' : `There are no ${name} logs on this computer yet. Below is an example.`}</p></section>`
  const { failed, full, some } = checkCounts(list)
  const known = backgrounds(), counted = known.reduce((n,b)=>n+b.counted,0), listed = known.reduce((n,b)=>n+b.listed,0)
  const share = name==='Claude Code' && counted ? Math.floor(ratio(listed,counted)) : null
  const facts = [[full,'match and add up'],...(some ? [[some,'no mistake found, but some detail is missing']] : []),[failed.length,'failed a check'],...(share==null ? [] : [[share+'%','of Claude Code’s own token count is shown']])]
  return `<section class="mine"><h2>Your own ${num(list.length)} ${name} log${list.length===1?'':'s'}</h2>
    <ul class="big3">${facts.map(([n,text])=>`<li><b>${typeof n==='number' ? num(n) : n}</b>${text}</li>`).join('')}</ul>
    ${failed.length ? '<p>Numbers in a log that failed may be wrong. Day marks them with ⚠ and the reason.</p>' : ''}
    ${name==='Codex' ? '<p>A call that Codex never wrote down cannot be seen here.</p>' : share==null ? '<p><b>Totals for Claude Code can run low.</b> It also calls the AI in the background and logs only a sum, once a session has closed.</p>'
      : `<p><b>${share===100 ? 'Totals for Claude Code can run low.' : 'So totals for Claude Code run low.'}</b> The rest is background use: calls Claude Code makes on its own. The log has only their sum, so no total includes it. Counted over ${num(known.length)} closed session${known.length===1?'':'s'}.</p>
      <p><b>Check it with Claude Code itself:</b> before you close a session, type <code>/usage</code> and look at “Usage by model”. That is Claude Code’s own count. With background use it can be higher than the app.</p>`}
    <button type="button" class="cta" ${action('checkOwn')}>Check one of my conversations</button></section>`
}

// The reader's own limit windows, for each tool that has logs here.
const ownLimit = name => !entries.some(e => e.provider===name) ? `<p>There are no ${name} logs on this computer yet.</p>` : ownWindows(name,limitWindows(entries,name,claudeReadings,limitHits))
function aboutUsage() {
  const row = (what,claude,codex) => `<tr><th>${what}</th><td>${claude}</td><td>${codex}</td></tr>`
  const names = ['Claude Code','Codex'].filter(name => entries.some(e => e.provider===name))
  return `<h2 class="part">Where did your usage go?</h2>
    <section class="ac about-usage"><p><b>Usage = tokens × price.</b> Your log gives the exact tokens of every AI call, and the price list says how much each kind counts. In my own logs, limit windows that ran out in the same period all held nearly the same sum.</p>
      <table class="est know"><tr><td></td><th>Claude Code</th><th>Codex</th></tr>
      ${row('Tokens by conversation, turn, AI call and kind','<b>Exact</b>, from the log. Background use only as a sum','<b>Exact</b>, from the log')}
      ${row('Your limit, in percent','<b>Exact</b>, whole account. The log has only the moment you hit it; connect the limit reading on Day for the rest','<b>Exact</b>, whole account, with nearly every answer')}
      ${row('Share of usage, by conversation and kind of token','Tokens × Anthropic’s prices','Tokens × OpenAI’s credit rates')}
      ${row('The formula of the limit itself','Not published','Not published')}</table>
      ${names.map(name => `<h3>${name}: your own limit windows</h3>${ownLimit(name)}`).join('')}
      <p>See the formula and the proof: <a href="/how-it-works/claude#usage">Claude Code</a> · <a href="/how-it-works#usage">Codex</a>. Each conversation’s page shows its share.</p></section>`
}

function aboutChecks() {
  if (legacyScan) return '<p>Restart the local server and reload to see accuracy checks.</p>'
  if (!accuracy.length) return '<p>No session logs were found yet.</p>'
  const { failed, full, some } = checkCounts(accuracy)
  return `<p>On every load, a second reader with its own code reads each log too. Every AI call, turn, conversation, day and period is compared with it. Your ${num(accuracy.length)} session log${accuracy.length===1?'':'s'}:</p>
    <ul class="results"><li><strong class="grade Verified">${num(full)}</strong> match and add up</li>
      ${some ? `<li><strong class="grade Partial">${num(some)}</strong> no mistake found, but the log leaves out some detail</li>` : ''}
      <li><strong class="grade ${failed.length?'Disqualified':'Verified'}">${num(failed.length)}</strong> failed a check${failed.length ? ', so those numbers may be wrong. Day marks them with ⚠ and the reason.' : ''}</li></ul>`
}

// Conversations split by a pause share one session, so each session counts once.
function aboutBackground() {
  const claude = entries.filter(e=>e.provider==='Claude Code')
  const known = backgrounds().reduce((n,b)=>n+b.total,0)
  return known ? ` Known so far: <b title="${num(known)}">${short(known)}</b>, on top of the ${short(sum(claude).total)} counted for Claude Code.` : ''
}

// Also kept as design/about/about-local.svg.
const localDrawing = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 900 336" font-family="Jost, system-ui, sans-serif" role="img" aria-label="On your computer, Claude Code and Codex conversation files go into the TokenCostLens code, which makes your token cost anatomy. It works the same with the internet off.">
 <ellipse cx="350" cy="304" rx="346" ry="7" fill="#d4d4d4" opacity=".10"/>
 <rect x="28" y="8" width="644" height="278" rx="18" fill="#d4d4d4"/>
 <rect x="40" y="20" width="620" height="254" rx="7" fill="#000"/>
 <path d="M4 286H696L682 297Q675 301 664 301H36Q25 301 18 297Z" fill="#d4d4d4"/>
 <rect x="308" y="286" width="84" height="5" rx="2.5" fill="#1a1a1a"/>
 <g stroke="#d4d4d4" stroke-width="2.5" stroke-linejoin="round" fill="#1a1a1a">
  <path d="M91 38h38l14 14v48h-52z"/><path d="M91 152h38l14 14v48h-52z"/>
  <path d="M129 38v14h14M129 152v14h14" fill="none"/>
 </g>
 <path d="M102 62h20M102 73h30M102 84h25M102 176h20M102 187h30M102 198h25" stroke="#d4d4d4" stroke-width="3" stroke-linecap="round" opacity=".45"/>
 <g font-size="14" fill="#fff" text-anchor="middle">
  <g font-weight="700"><text x="117" y="119">Claude Code</text><text x="117" y="233">Codex</text></g>
  <text x="117" y="137">conversation “traces”</text><text x="117" y="251">conversation “traces”</text>
  
 </g>
 <g fill="none" stroke="#d4d4d4" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round">
  <path d="M158 70C214 70 204 137 256 137"/><path d="M158 184C214 184 204 137 256 137"/><path d="M247 127l11 10-11 10"/>
  <path d="M390 137H444M434 127l11 10-11 10"/>
 </g>
 <rect x="268" y="84" width="112" height="106" rx="14" fill="#d4d4d4"/>
 <path d="M305 117l-18 20 18 20M343 117l18 20-18 20M331 111l-14 52" fill="none" stroke="#000" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>
 <g font-size="14" text-anchor="middle" fill="#fff"><text x="324" y="212" font-weight="700">TokenCostLens</text><text x="324" y="230">code</text></g>
 <rect x="456" y="58" width="188" height="152" rx="9" fill="#000" stroke="#d4d4d4" stroke-width="2.5"/>
 <path d="M456 82h188" stroke="#d4d4d4" stroke-width="2.5"/>
 <g fill="#d4d4d4"><circle cx="469" cy="70" r="3.5"/><circle cx="481" cy="70" r="3.5"/><circle cx="493" cy="70" r="3.5"/></g>
 <g><rect x="468" y="146" width="26" height="48" rx="3" fill="#d4d4d4"/><rect x="503" y="104" width="26" height="90" rx="3" fill="#d4d4d4"/><rect x="538" y="126" width="26" height="68" rx="3" fill="#8c8c8c"/><rect x="573" y="160" width="26" height="34" rx="3" fill="#666"/><rect x="608" y="134" width="26" height="60" rx="3" fill="#8c8c8c"/></g>
 <g font-size="14" text-anchor="middle" fill="#fff" font-weight="700"><text x="550" y="232">Your token</text><text x="550" y="250">cost anatomy</text></g>
 <text x="350" y="328" font-size="16" font-weight="700" fill="#d4d4d4" text-anchor="middle">All on your computer</text>
 <g transform="translate(722 66)">
  <path d="M34 96C12 96 0 81 0 65C0 50 12 38 28 37C32 16 50 2 73 2C97 2 116 19 118 41C136 42 148 53 148 69C148 85 136 96 118 96Z" fill="#111" stroke="#8c8c8c" stroke-width="2.5" stroke-dasharray="7 7" stroke-linecap="round"/>
  <path d="M26 112L124 -6" stroke="#8c8c8c" stroke-width="4" stroke-linecap="round"/>
  <g text-anchor="middle"><text x="74" y="140" font-size="18" font-weight="700" fill="#fff">Internet off?</text><text x="74" y="163" font-size="15" fill="#d4d4d4" font-weight="700">It works all the same.</text></g>
 </g>
</svg>`

function showAbout() {
  const alarm = coverage?.unavailable ? 'The saved history could not be checked or updated.' :
    coverage?.missing ? 'Some previously counted calls are absent from this scan. Totals may be lower, including after log cleanup.' : ''
  const untracked = coverage?.untracked ? ` ${num(coverage.untracked)} calls have no stable ID, so this page cannot notice if they disappear.` : ''
  // Records with no accepted turn have no Day card, so this is the only way to them.
  const unread = accuracy.map((r,i)=>[r,i]).filter(([r])=>!r.turns.length)
  render('about', tabs('About'), `<div class="top"><div class="date">About TokenCostLens</div>${coverageWarning()}</div>
    <main class="about-page">
    <section class="privacy">${localDrawing}<h2>TokenCostLens never sends your data off your computer. You can turn your internet off and it works the same.</h2></section>
    ${skipped().map(([,,text]) => `<p><b>Not read.</b> ${text}</p>`).join('')}${alarm ? `<p><b>Call history.</b> ${alarm}</p>` : ''}${missingCallList()}
    <p class="lead">TokenCostLens code runs locally on your computer and reads your local conversation files. Results are accessible only to you.</p>
    <div class="arow answer">
      <section class="ac">${aboutWhere()}</section>
      <section class="ac"><h2>Why cached context is usually the biggest part</h2><p>Every AI call sends the conversation so far again, so later calls carry more. A new conversation for a new task starts small again.</p>${aboutGrowth(sampleTurn())}</section>
    </div>
    <h2 class="part">Can you trust these numbers?</h2>
    <div class="arow cards">
      <section class="ac"><h3>What the checks found</h3>${aboutChecks()}</section>
      <section class="ac"><h3>Check it yourself</h3><ol><li>Open Day and choose a conversation.</li><li>Press “Check these numbers”.</li><li>Open any AI call. The original log numbers are shown under the app’s numbers.</li></ol>
        <p><button type="button" class="cta" ${action('checkOwn')}>Check a conversation</button></p>
        <p>Or follow one real example, step by step: <button type="button" class="test-link" ${action('evidence','claude')}>Claude Code</button> · <button type="button" class="test-link" ${action('evidence')}>Codex</button></p></section>
      <section class="ac"><h3>What the totals leave out</h3><p>Your real use can be higher than shown.</p><ul>
        <li><b>Background use.</b> Claude Code also calls the AI on its own and logs only a sum per session.${aboutBackground()}</li>
        <li><b>Use elsewhere.</b> Other computers, other AI tools, and Claude or ChatGPT on the web.</li>
        <li><b>Calls never logged.</b> Nothing here can show them.${untracked}</li>
        <li><b>Share of your limit.</b> A token share is not a limit share. Day shows your limit when a reading exists.</li></ul></section>
    </div>
    ${aboutUsage()}
    <h2 class="part">How the numbers are made</h2>
    <div class="arow stages">
      <section class="ac astep"><h2><span class="an">1</span>Read the logs</h2>
        <p>Claude Code · <code>${html(folders.claude)}</code></p><p>Codex · <code>${html(folders.codex)}</code></p>
        <p>Log files are only read, never changed. Reload to read new records.</p></section>
      <section class="ac astep"><h2><span class="an">2</span>Split each AI call</h2>
        <p>The log gives token counts for every AI call. Each token goes into one of the four types above, never two.</p></section>
      <section class="ac astep"><h2><span class="an">3</span>Add them up</h2><ol class="ladder">
        <li><b>AI call</b> one request to the model</li><li><b>Conversation turn</b> one prompt and all its calls. Claude Code can also start one itself.</li>
        <li><b>Conversation</b> turns, until a 15 minute pause</li><li><b>Day, week, month</b> what Day and Summaries show</li></ol></section>
      <section class="ac"><h3>Other words used here</h3><dl class="words"><dt>Token</dt><dd>The unit AI models count text in. Often a short word or part of one.</dd><dt>AI tool call</dt><dd>The model asking to run something, such as a search or a command.</dd><dt>Conversation time</dt><dd>From the first prompt to the last answer, shorter pauses included.</dd></dl></section>
    </div>
    ${unread.length ? `<details class="unread"><summary>Records that could not be read (${num(unread.length)})</summary><ul>${unread.map(([r,i])=>
      `<li>${html(r.provider ?? 'Scan')} · <code>${html(r.id ?? 'No trace ID')}</code> <button type="button" class="test-link" ${action('inspect',i)}>Check this record</button></li>`).join('')}</ul></details>` : ''}
    </main>`)
}

async function showEvidence(provider = '') {
  const asked = address
  let page
  try {
    const response = await fetch('/evidence'+(provider && '/'+provider))
    if (!response.ok) throw new Error('Evidence page unavailable')
    page = await response.text()
  } catch {
    page = '<main class="about-page"><p>Restart the local server and reload to see this page.</p></main>'
  }
  // The reader may have moved on while the page was loading.
  if (address !== asked) return
  render('evidence', tabs('How it works',true), `<div class="top"><button type="button" class="back" ${action('how',provider || 'codex')}>‹ How it works</button>
    <div class="date">How do you know?</div>
    <nav class="proofs" aria-label="Proof">${[['','Codex'],['claude','Claude Code']].map(([value,name]) => `<button type="button" ${action('evidence',value)}${value === provider ? ' class="on" aria-current="page"' : ''}>${name} proof</button>`).join('')}</nav>${coverageWarning()}</div>${page.replace('</h1>',() => '</h1>'+ownAnswer(provider ? 'Claude Code' : 'Codex')).replace(/<div data-estimate="([^"]+)"><\/div>/,(_,name) => ownLimit(name))}`)
}

// One address per screen, so the browser's Back button and reload follow it.
let address
const dayChoice = () => { const text = [tool,byTime && 'time'].filter(Boolean).join('&'); return text && '?'+text }
const dayAddress = (time = selected) => (day(time) !== day(Date.now()) ? '/#day/'+dayText(time) : dayChoice() ? '/#today' : '/')+dayChoice()
const slug = name => name.toLowerCase().replaceAll(' ','-')
const turnAddress = (e,i) => `/#turn/${encodeURIComponent(e.id)}/${e.start}/${i+1}`
const rangeAddress = ({ from, to }, only) => `/#summaries/${from}-${to}${only && '?'+only}`
const summaryAddress = () => customRange ? rangeAddress(customRange,tool) : '/#summaries/'+slug(preset)+(tool && '?'+tool)

function route(to) {
  // Leaving a note saves it, also when the browser's Back button leaves it.
  if (document.activeElement?.dataset?.note) document.activeElement.blur()
  address = to
  if (shown === 'day') scroll = document.querySelector('.col').scrollTop
  const [path,choice = ''] = to.replace(/^\/?#?/,'').split('?')
  const [screen,...rest] = path.split('/'), chosen = choice.split('&')
  const askedTool = () => TOOLS.find(([key]) => key && chosen.includes(key) && entries.some(e => providerColor(e)===key))?.[0] ?? ''
  if (screen === 'summaries') {
    const [,from,until] = rest[0]?.match(/^(\d{1,15})-(\d{1,15})$/)?.map(Number) ?? []
    customRange = until > from ? { from, to:until } : null
    preset = presets.find(name => slug(name) === rest[0]) ?? 'Last 7 days'
    tool = askedTool()
    rangeOpen = false;
    // Kept when this place was left, so Back returns to it. A new address starts at the top.
    ({ rows:periodRows = TOP, top:periodScroll = 0 } = document.defaultView.history.state ?? {})
    return showSummary()
  }
  if (screen === 'about') return showAbout()
  if (screen === 'evidence') return showEvidence(rest[0] === 'claude' ? 'claude' : '')
  if (screen === 'turn') {
    const e = entries.findIndex(e => encodeURIComponent(e.id) === rest[0] && String(e.start) === rest[1])
    const turn = entries[e]?.turns[rest[2]-1]
    if (turn) {
      open = e
      index = rest[2]-1
      if (day(turn.start) !== day(selected)) scroll = 0
      selected = new Date(turn.start)
      if (index >= TURN_LIMIT) moreTurns.add(e)
      return showTurn()
    }
  }
  const [,y,m,d] = (screen === 'day' && rest[0]?.match(/^(\d{4})-(\d\d)-(\d\d)$/)) || []
  const next = y ? new Date(y,m-1,d) : new Date()
  if (day(next) !== day(selected)) {
    scroll = 0
    onlyFailed = moreRows = false
  }
  selected = next
  tool = askedTool()
  byTime = chosen.includes('time')
  const arriving = !shown
  // Coming back from a conversation's own page, which is a new page load.
  const card = arriving && rest[2] ? entries.findIndex(e => encodeURIComponent(e.id) === rest[1] && String(e.start) === rest[2]) : -1
  if (card >= 0) {
    open = card
    index = -1
  }
  showDay()
  if (card >= 0) showCard(card)
}

function showCard(n) {
  document.getElementById('card-'+n)?.scrollIntoView?.({block:'start'})
}

function go(to, replace = to === address) {
  document.defaultView.history[replace ? 'replaceState' : 'pushState'](null,'',to)
  return route(to)
}
document.defaultView.addEventListener('popstate', () => route('/'+document.defaultView.location.hash))

document.addEventListener('keydown', event => {
  if (event.key !== 'Escape') return
  // Browsers close an open dialog themselves, but Safari's engine from 2022 does not.
  const dialog = document.querySelector('dialog[open]')
  if (dialog) return dialog.close()
  if (calOpen) {
    calOpen = false
    redrawDay()
    document.querySelector('.cal').focus()
  } else if (rangeOpen && shown === 'summary') {
    rangeOpen = false
    redrawSummary()
    document.querySelector('.sm-cu').focus()
  }
})

function redrawDay() {
  scroll = document.querySelector('.col').scrollTop
  showDay()
}

document.addEventListener('click', event => {
  if (shown === 'summary') document.defaultView.history.replaceState({ rows:periodRows, top:document.querySelector('.col').scrollTop },'',address)
  const el = event.target.closest('[data-action]')
  if (!el && calOpen && !event.target.closest('.calpop, dialog')) {
    calOpen = false
    return redrawDay()
  }
  if (!el || el.hasAttribute('aria-current')) return
  const n = Number(el.dataset.value)
  switch (el.dataset.action) {
    case 'inspect':
      inspection(n)
      break
    case 'summary':
      go(summaryAddress())
      break
    case 'about':
      go('/#about')
      break
    case 'evidence':
      go('/#evidence'+(el.dataset.value && '/'+el.dataset.value))
      break
    case 'how':
      // Open on the tool used last, unless the button names one.
      document.defaultView.location.assign('/how-it-works'+((el.dataset.value || (entries[0]?.provider==='Claude Code' && 'claude'))==='claude' ? '/claude' : ''))
      break
    case 'checkOwn':
      // The newest conversation, open, so there is something to check.
      tool = ''
      open = entries.length ? 0 : -1
      index = -1
      go(dayAddress(entries[0]?.turns.at(-1).start ?? Date.now()))
      break
    case 'newest':
      go(dayAddress(Math.max(...entries.filter(inTool).map(e => e.turns.at(-1).start))))
      break
    case 'tool':
      tool = el.dataset.value
      open = -1
      moreRows = onlyFailed = false
      go(shown === 'summary' ? summaryAddress() : dayAddress(),true)
      break
    case 'order':
      byTime = !!el.dataset.value
      go(dayAddress(),true)
      break
    case 'moreRows':
      if (shown === 'summary') {
        const first = periodRows
        periodRows += MORE
        redrawSummary()
        document.querySelectorAll('a.cv')[first]?.focus({preventScroll:true})
        break
      }
      moreRows = true
      redrawDay()
      document.querySelectorAll('button.cv')[TOP]?.focus({preventScroll:true})
      break
    case 'copy':
      document.defaultView.navigator.clipboard.writeText(el.previousElementSibling.textContent)
        .then(() => { el.textContent = 'Copied ✓' }, () => {
          document.defaultView.getSelection().selectAllChildren(el.previousElementSibling)
          el.textContent = `Press ${/Mac/.test(document.defaultView.navigator.userAgent) ? '⌘C' : 'Ctrl+C'} to copy`
        })
      break
    case 'day':
      go(dayAddress())
      break
    case 'failed':
      onlyFailed = !onlyFailed
      showDay()
      document.querySelector('.col').scrollTop = 0
      break
    case 'sumpreset':
      // About counts both tools, so its link shows both.
      if (shown === 'about') tool = ''
      preset = el.dataset.value
      customRange = null
      go(summaryAddress())
      break
    case 'sumcustom':
      rangeOpen = !rangeOpen
      redrawSummary()
      break
    case 'sumcancel':
      rangeOpen = false
      redrawSummary()
      document.querySelector('.sm-cu').focus()
      break
    case 'sumquick':
      customRange = { from: Date.now() - n*3600000, to: Date.now() + 1 }
      go(summaryAddress())
      break
    case 'sumapply': {
      const from = new Date(`${document.getElementById('sm-fd').value}T${document.getElementById('sm-ft').value}`).getTime()
      const to = new Date(`${document.getElementById('sm-td').value}T${document.getElementById('sm-tt').value}`).getTime()
      if (Number.isNaN(from) || Number.isNaN(to) || to <= from) {
        document.getElementById('sm-err').textContent = to <= from ? '“To” must be later than “From”.' : 'Fill in both dates and times.'
        break
      }
      customRange = { from, to: to + 1 }
      go(summaryAddress())
      break
    }
    case 'more':
      el.previousElementSibling.classList.remove('fold')
      el.remove()
      break
    case 'moreTurns':
      moreTurns.add(n)
      redrawDay()
      document.querySelectorAll('button.tr')[TURN_LIMIT]?.focus({preventScroll:true})
      break
    case 'cal':
      calOpen = !calOpen
      calMonth = new Date(selected.getFullYear(),selected.getMonth(),1)
      redrawDay()
      break
    case 'calmonth':
      calMonth = new Date(calMonth.getFullYear(),calMonth.getMonth()+n,1)
      redrawDay()
      break
    case 'pick':
    case 'today':
      calOpen = false
      open = -1
      go(dayAddress(n || Date.now()))
      break
    case 'leave':
      // The link opens another page. Back then returns to this card.
      address = `/#day/${dayText(selected)}/${encodeURIComponent(entries[n].id)}/${entries[n].start}${dayChoice()}`
      document.defaultView.history.replaceState(null,'',address)
      break
    case 'expand':
      open = open === n ? -1 : n
      index = -1
      redrawDay()
      break
    case 'turn':
      if (n<0 || n>=entries[open].turns.length) return
      // Turns share one history step, so Back always leads to the day.
      go(turnAddress(entries[open],n), shown === 'turn')
      break
    case 'back':
      go(dayAddress())
      document.querySelector('.tr.h')?.scrollIntoView({block:'nearest'})
      document.querySelector('.tr.h')?.focus?.({preventScroll:true})
  }
})

try {
  const response = await fetch('/entries')
  if (!response.ok) throw new Error('Could not read your local logs. Look for an error where “node server.mjs” runs, then reload.')
  const snapshot = await response.json()
  notes = snapshot.notes
  coverage = snapshot.coverage ?? { unavailable: true }
  legacyScan = !snapshot.accuracy
  accuracy = snapshot.accuracy ?? []
  findings = snapshot.readFindings ?? []
  missingCalls = findings.filter(f => f.rule === 'missing-observed-call')
  entries = snapshot.entries
  claudeReadings = snapshot.claudeReadings
  limitHits = snapshot.limitHits ?? []
  setup = snapshot.claudeSetup
  folders = snapshot.folders ?? folders
  attachClaudeQuota(entries, claudeReadings)
  codexReadings = entries.filter(e => e.provider === 'Codex')
    .flatMap(e => e.turns.flatMap(t => t.readings)).sort((a,b) => a.time-b.time)
  route('/'+(document.defaultView.location.hash))
} catch (error) {
  document.body.innerHTML = topbar() + `<p class="failed" role="alert">${html(error.message)}</p>`
}
