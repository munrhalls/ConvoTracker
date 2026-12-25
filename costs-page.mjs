import { breakdown, BREAKDOWNS, dayName, GROUPS, KIND_KEYS, LEVELS, money, moneyParts, ORDERS, period, PERIODS, SEVERAL, share, step, view } from './costs.mjs'

// The Costs screen. Its whole state is in the address, and every control is a link to another
// state. So Back, reload, a new tab and the keyboard need no code of their own.
const html = value => String(value ?? '').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const num = n => n.toLocaleString('en-US')
const count = (n,name) => num(n)+' '+name+(n===1 ? '' : 's')
const short = n => n>=1e9 ? +(n/1e9).toFixed(1)+'B' : n>=1e6 ? +(n/1e6).toFixed(1)+'M' : n>=1000 ? +(n/1000).toFixed(1)+'k' : String(n)
const date = (time,extra) => new Date(time).toLocaleDateString('en-GB',{ day:'numeric', month:'short', ...extra }).replace(',','')
const when = time => date(time,{ weekday:'short' })+' '+new Date(time).toTimeString().slice(0,5)

export const COLORS = { carried:'#d0d0d0', write:'#4d4d4d', fresh:'#8c8c8c', output:'#000' }
export const NAMES = { carried:'Cache read', write:'Cache write', fresh:'New input', output:'Output' }
// Upstream to downstream is the reading order of the screen: what the AI wrote comes last in a call and first in cost.
const ABOUT = { carried:'The conversation so far, read again by every AI call', write:'New text stored so that it can be read again', fresh:'Text sent for the first time and not stored', output:'What the AI wrote: thinking, tool calls and answers' }
const ORDER_NAMES = { costliest:'Costliest', cheapest:'Cheapest', chronological:'Chronological' }
const LEVEL_NAMES = { conversations:'Conversations', turns:'Turns', calls:'AI calls', kinds:'Token kinds' }
const TOOLS = { claude:'Claude Code', codex:'Codex' }
export const LABEL = 'Estimated cost at list price. Not your bill, not your limit.'
const ROWS = 5, MORE = 20
const BY = { tool:'By tool', model:'By model', project:'By project', effort:'By effort', typed:'Typed or scripted', agent:'Main or subagent' }
const NOTES = { tool:'Dollars are for the whole AI call that used the tool. The log has no price for a tool alone.', several:'AI calls that used more than one tool, by combination.', effort:'The effort level in the log.',
  typed:'Scripted: started with claude -p, the Agent SDK or codex exec.', agent:'Subagent: a helper that the AI started, with a log of its own. Codex files its automatic reviews here too.' }
// How a group is named on screen. The log's own word, except where the log says nothing.
const groupName = (by,key) => ({ tool:{ '':'No tool', [SEVERAL]:'Several tools' }, model:{ '':'Model not logged' }, project:{ '':'No project' }, typed:{ typed:'Typed', scripted:'Scripted' }, agent:{ main:'Main', subagent:'Subagent' } })[by]?.[key]
  ?? (by==='effort' ? `${key.split('/')[1] || 'not logged'} · ${key.split('/')[0]}` : key)

// Address: #costliest/turns/7-days?tool=codex&kind=output
// A breakdown is open with by=tool, and one of its groups with group=Bash. The rest of the address then
// still says where the reader came from, so leaving the group leads back there.
export function read(hash,now) {
  const [path,query = ''] = hash.replace(/^#/,'').split('?'), [order,level,name] = path.split('/'), q = new URLSearchParams(query)
  const by = BREAKDOWNS.includes(q.get('by')) || q.get('by')==='several' ? q.get('by') : undefined, inside = by && q.has('group') ? q.get('group') : undefined
  return { order:ORDERS.includes(order) ? order : 'costliest', level:LEVELS.includes(level) ? level : 'conversations', period:period(name,now) ? name : '7-days',
    tool:TOOLS[q.get('tool')] && q.get('tool'), kind:(level==='kinds' || inside!==undefined) && KIND_KEYS.includes(q.get('kind')) ? q.get('kind') : undefined,
    scripted:level==='conversations' && q.has('scripted') ? q.get('scripted') : undefined, zero:q.has('zero'), runs:q.has('runs'), by, group:inside, groups:Math.max(ROWS,Number(q.get('groups')) || ROWS), rows:Math.max(ROWS,Number(q.get('rows')) || ROWS) }
}
export function write(s) {
  const q = new URLSearchParams()
  if (s.tool) q.set('tool',s.tool)
  if (s.kind) q.set('kind',s.kind)
  if (s.scripted!==undefined) q.set('scripted',s.scripted)
  if (s.by) q.set('by',s.by)
  if (s.by && s.group!==undefined) q.set('group',s.group)
  if (s.by && s.groups>ROWS) q.set('groups',s.groups)
  for (const key of ['zero','runs']) if (s[key]) q.set(key,'1')
  if (s.rows>ROWS) q.set('rows',s.rows)
  // Not q.size: browsers from before 2023 do not have it.
  const query = String(q)
  return `#${s.order}/${s.level}/${s.period}${query ? '?'+query : ''}`
}
// Another view starts with its first rows and with everything folded that it folds itself.
const FRESH = { rows:ROWS, zero:false, runs:false }

export function periodName(name,now) {
  const known = PERIODS.find(([key]) => key===name)
  if (known) return known[1]
  const p = period(name,now), last = p.to-1, year = new Date(p.from).getFullYear()!==new Date(now).getFullYear() ? { year:'numeric' } : {}
  return dayName(p.from)===dayName(last) ? date(p.from,{ weekday:'short', ...year }) : `${date(p.from,year)} – ${date(last,year)}`
}

const link = (ctl,to,label,{ on, current = 'true', cls = '' } = {}) => `<a data-ctl="${ctl}" href="${html(to)}"${cls || on ? ` class="${[cls,on && 'on'].filter(Boolean).join(' ')}"` : ''}${on ? ` aria-current="${current}"` : ''}>${label}</a>`
const off = (ctl,label,name) => `<span data-ctl="${ctl}" class="nav off" role="link" aria-disabled="true" aria-label="${name}">${label}</span>`

function periodControl(s,now,first) {
  const go = by => { const to = step(s.period,by,now); return to && !(by<0 && period(to,now).to<=first) ? to : undefined }, back = go(-1), next = go(1)
  const arrow = (to,label,name) => to ? `<a data-ctl="step" class="nav" aria-label="${name}" href="${html(write({ ...s, ...FRESH, period:to }))}">${label}</a>` : off('step',label,name)
  const p = period(s.period,now), today = dayName(now), from = p.from===-Infinity ? dayName(first) : dayName(p.from), last = dayName(Math.min(p.to-1,now))
  return `<div class="when">${arrow(back,'‹','Earlier')}<details class="pick"><summary data-ctl="period">${html(periodName(s.period,now))} <i>▾</i></summary><div class="menu">
    <div class="known">${PERIODS.map(([key,name]) => link('period',write({ ...s, ...FRESH, period:key }),name,{ on:key===s.period })).join('')}</div>
    <form class="range"><label>From<input data-ctl="range" type="date" name="from" value="${from}" max="${today}" required></label><label>To<input data-ctl="range" type="date" name="to" value="${last}" max="${today}" required></label><button data-ctl="range">Show</button><p role="alert"></p></form>
    <p class="since">Your logs go back to ${date(first,{ weekday:'short' })}. Claude Code deletes old logs, after 30 days unless you change that.</p></div></details>${arrow(next,'›','Later')}</div>`
}

const bar = (parts,cost,most) => `<span class="amount" aria-hidden="true">${cost && most ? KIND_KEYS.map((key,i) => parts[i]>0 ? `<i style="width:${100*parts[i]/most}%;background:${COLORS[key]}"></i>` : '').join('') : ''}</span>`

// The ring, the total in its middle, and what it is made of. Each part opens its kind of token.
function ring(total,s) {
  const parts = moneyParts(total.parts,total.cost ?? 0), to = key => write({ ...s, ...FRESH, kind:key, ...s.group===undefined && { level:'kinds', scripted:undefined } })
  let at = 0
  const slices = total.cost ? KIND_KEYS.map((key,i) => {
    const part = 100*total.parts[i]/total.cost, from = at
    at += part
    return part ? `<a data-ctl="kind" tabindex="-1" href="${html(to(key))}"><title>${NAMES[key]} ${html(parts[i])}</title><circle class="${s.kind && s.kind!==key ? 'dim' : ''}" cx="60" cy="60" r="46" pathLength="100" stroke="${COLORS[key]}" stroke-dasharray="${Math.max(part-.6,.4)} 100" stroke-dashoffset="${-from}"/></a>` : ''
  }).join('') : ''
  const shown = money(total.cost ?? 0)
  return `<aside class="made"><div class="ring"><svg viewBox="0 0 120 120" role="img" aria-label="What the total is made of"><circle class="track" cx="60" cy="60" r="46"/><g transform="rotate(-90 60 60)">${slices}</g></svg><strong class="${shown.length>7 ? 'long' : ''}" data-n="total">${shown}</strong></div>
    <ul>${KIND_KEYS.map((key,i) => [key,i]).sort((a,b) => total.parts[b[1]]-total.parts[a[1]]).map(([key,i]) => `<li><a data-ctl="kind" href="${html(to(key))}"${s.kind===key ? ' class="on" aria-current="true"' : ''}><i style="background:${COLORS[key]}"></i><span>${NAMES[key]}</span><b data-n="total/${key}">${html(parts[i])}</b><em>${html(share(total.parts[i],total.cost))}</em></a></li>`).join('')}</ul>
    ${total.unpriced ? `<p class="left">+ ${short(total.unpriced)} tokens without a known price</p>` : ''}<p class="label">${LABEL}</p></aside>`
}

const title = e => html(e.title || e.id)
const prompt = turn => html(turn.prompt || (turn.continued ? 'The turn before, continued after a pause' : 'No typed prompt'))
const address = i => `/conversations/${encodeURIComponent(i.e.id)}/${i.e.start}`
const TOOL = e => `<i class="dot ${e.provider==='Codex' ? 'cx' : 'cl'}"></i>${e.provider}`
const marks = e => (e.scripted ? ' · scripted' : '')+(e.bad ? ' · <b class="bad">⚠ check failed</b>' : '')

function row(i,n,s,most,all) {
  const facts = {
    conversation:() => [address(i),title(i.e),`${html(i.e.project ?? '')}${i.e.project ? ' · ' : ''}${when(i.time)} · ${TOOL(i.e)} · ${i.turns<i.e.turns.length ? `${i.turns} of ${count(i.e.turns.length,'turn')} in this period` : count(i.turns,'turn')}${marks(i.e)}`],
    turn:() => [`${address(i)}?turn=${i.index+1}${s.kind ? '&kind='+s.kind : ''}`,prompt(i.turn),`${when(i.time)} · ${count(i.turn.calls.length,'AI call')} · turn ${i.index+1} of ${title(i.e)}${marks(i.e)}`],
    call:() => { const tools = i.call.tools.length ? html(i.call.tools.join(', ')) : 'Answer, no tool', where = `AI call ${i.n+1} of turn ${i.index+1}`
      // In the list of one tool, its name says nothing new. The prompt does.
      return [`${address(i)}?turn=${i.index+1}&call=${i.n+1}`,...['tool','several'].includes(s.by) && s.group!==undefined ? [prompt(i.turn),`${tools} · ${when(i.time)} · ${where}${marks(i.e)}`] : [tools,`${when(i.time)} · ${where}: ${prompt(i.turn)}${marks(i.e)}`]] },
    scripted:() => [write({ ...s, ...FRESH, scripted:i.project }),`${count(i.count,'scripted run')}`,`${html(i.project || 'No project')} · started by a script, not typed · newest ${when(i.time)}`],
    kind:() => [write({ ...s, ...FRESH, kind:i.key }),NAMES[i.key],ABOUT[i.key]]
  }[i.type]
  const [to,name,sub] = facts(), ctl = i.type==='scripted' ? 'scripted' : i.type==='kind' ? 'kind' : 'row'
  const parts = s.kind ? i.parts.map((p,j) => KIND_KEYS[j]===s.kind ? p : 0) : i.parts
  // A kind of token shows the same rounded dollars here as beside the ring and on the conversation's page.
  const j = KIND_KEYS.indexOf(s.kind ?? i.key), cost = s.kind ? i.cost===undefined ? money() : moneyParts(i.parts,i.whole)[j] : i.type==='kind' && i.cost!==undefined ? moneyParts(all.parts,all.cost)[j] : money(i.cost)
  return `<li><a data-ctl="${ctl}" href="${html(to)}"><span class="n">${s.order==='chronological' && i.type!=='kind' ? '' : n}</span><span class="what"><b>${name}</b><small>${sub}</small></span>${bar(parts,i.cost,most)}<strong${cost.length>8 ? ' class="long"' : ''} data-n="${html(i.type)}:${html(i.key)}">${html(cost)}</strong></a></li>`
}

const FOLDS = { zero:f => count(f.count,'item')+' at $0', scripted:(f,s) => `${num(f.count)} scripted ${s.level==='calls' ? 'AI call' : 'turn'}${f.count===1 ? '' : 's'} · ${money(f.cost)}` }

// One line for each breakdown, with its biggest group. One is open at a time.
function breakdowns(mine,s,p) {
  // Only what the logs can tell apart: with one group there is nothing to compare.
  const apart = by => { const found = new Set(); return mine.some(e => e.turns.some(turn => turn.calls.some(call => found.add(GROUPS[by]({ e, turn, call })).size>1))) }
  const lines = BREAKDOWNS.filter(apart).map(by => {
    const top = breakdown(mine,by,p)[0], open = s.by===by || by==='tool' && s.by==='several'
    // An open line closes. Closing keeps the group that is on the list, if there is one.
    return `<li${open ? ' class="on"' : ''}><a data-ctl="breakdown" href="${html(write({ ...s, by:open ? undefined : by, group:undefined, groups:ROWS, ...s.group!==undefined && { ...FRESH, kind:s.level==='kinds' ? s.kind : undefined } }))}" aria-expanded="${open}"><i aria-hidden="true">${open ? '▾' : '▸'}</i><b>${BY[by]}</b>${top && !open ? `<span>${html(groupName(by,top.key))}</span><strong data-n="top:${by}">${money(top.cost)}</strong>` : ''}</a>${open ? groupList(mine,s,p) : ''}</li>`
  })
  return lines.length ? `<ul class="by" aria-label="Breakdowns">${lines.join('')}</ul>` : ''
}
function groupList(mine,s,p) {
  const all = breakdown(mine,s.by,{ ...p, order:s.order }), rows = all.slice(0,s.groups), most = Math.max(0,...rows.map(g => g.cost ?? 0)), left = all.length-rows.length
  const up = s.by==='several' ? link('chip',write({ ...s, by:'tool', group:undefined, groups:ROWS }),'Several tools <i>×</i>',{ cls:'chip' }) : ''
  return `<div class="groups"><p class="label">${NOTES[s.by] ?? ''}${up}</p><ol class="rows">${rows.map((g,n) => {
    // “Several tools” opens to its combinations, every other group to its AI calls.
    const inside = s.by==='tool' && g.key===SEVERAL, to = write({ ...s, ...FRESH, ...inside ? { by:'several', group:undefined, groups:ROWS } : { group:g.key } }), cost = money(g.cost)
    return `<li><a data-ctl="group" href="${html(to)}"${g.key===s.group ? ' class="on" aria-current="true"' : ''}><span class="n">${s.order==='chronological' ? '' : n+1}</span><span class="what"><b>${html(groupName(s.by,g.key))}</b><small>${count(g.count,'AI call')} · newest ${when(g.time)}</small></span>${bar(g.parts,g.cost,most)}<strong${cost.length>8 ? ' class="long"' : ''} data-n="group:${html(s.by+'/'+g.key)}">${html(cost)}</strong></a></li>`
  }).join('') || '<li class="label">No AI calls in this period.</li>'}</ol>${left ? link('more',write({ ...s, groups:s.groups+MORE }),left<=MORE ? `Show all ${num(all.length)}` : `Show ${MORE} more <small>of ${num(left)}</small>`,{ cls:'more' }) : ''}</div>`
}

export function page(data,hash,now = Date.now()) {
  const { entries } = data, s = read(hash,now)
  if (!entries.some(e => e.turns.length)) return `<section class="none"><h1>No conversations found on this computer</h1><p>Log in to Claude Code or Codex, run one prompt, then reload this page.</p><p class="label">Looked in <code>${html(data.folders.claude)}</code> and <code>${html(data.folders.codex)}</code></p></section>`
  const both = new Set(entries.map(e => e.provider)).size>1
  if (!both) s.tool = undefined
  const mine = s.tool ? entries.filter(e => e.provider===TOOLS[s.tool]) : entries
  const starts = mine.flatMap(e => e.turns.map(t => t.start)), newest = starts.reduce((a,b) => Math.max(a,b),0), first = entries.reduce((a,e) => Math.min(a,e.start),Infinity)
  // A plain open never starts on an empty screen.
  let note = ''
  const inside = p => starts.some(t => t>=p.from && t<p.to)
  if (!hash.replace(/^#/,'') && !inside(period(s.period,now))) {
    s.period = dayName(newest)
    note = '<p class="note">Nothing in the last 7 days. This is the newest day with conversations.</p>'
  }
  const p = period(s.period,now), v = view(entries,{ ...s, provider:TOOLS[s.tool], from:p.from, to:p.to })
  const rows = v.items.slice(0,s.rows), most = Math.max(0,...rows.map(i => i.cost ?? 0)), left = v.items.length-rows.length
  const grouped = s.group!==undefined, away = { by:undefined, group:undefined }
  const to = change => write({ ...s, ...FRESH, ...change })
  // Leaving a group: a kind of token chosen inside it goes too, unless the list was about that kind before.
  const out = { group:undefined, kind:s.level==='kinds' ? s.kind : undefined }
  const head = grouped ? 'AI calls' : s.scripted!==undefined ? 'scripted runs' : s.kind ? 'turns by '+NAMES[s.kind].toLowerCase() : s.level==='calls' ? 'AI calls' : LEVEL_NAMES[s.level].toLowerCase()
  const chip = [grouped && link('chip',to(out),html(groupName(s.by,s.group))+' <i>×</i>',{ cls:'chip' }), s.kind && link('chip',to({ kind:undefined }),NAMES[s.kind]+' <i>×</i>',{ cls:'chip' }),
    !grouped && s.scripted!==undefined && link('chip',to({ scripted:undefined }),html(s.scripted || 'No project')+' <i>×</i>',{ cls:'chip' })].filter(Boolean).join('')
  const folds = v.folded.map(f => link(f.name==='zero' ? 'zero' : 'showscripted',write({ ...s, [f.name==='zero' ? 'zero' : 'runs']:!f.open }),`${f.open ? 'Hide' : 'Show'} ${FOLDS[f.name](f,s)}`,{ cls:'fold' })).join('')
  const body = v.items.length || v.folded.length ? `${folds}<ol class="rows">${rows.map((i,n) => row(i,n+1,s,most,v.total)).join('')}</ol>${left ? link('more',write({ ...s, rows:s.rows+MORE }),left<=MORE ? `Show all ${num(v.items.length)}` : `Show ${MORE} more <small>of ${num(left)}</small>`,{ cls:'more' }) : ''}`
    : grouped ? `<p class="empty">No AI calls of this group${s.tool ? ' with '+TOOLS[s.tool] : ''} in this period.</p>` : `<p class="empty">No conversations${s.tool ? ' with '+TOOLS[s.tool] : ''} in this period.</p>${link('period',to({ period:dayName(newest), scripted:undefined }),'Go to the newest day with conversations: '+date(newest,{ weekday:'short' }),{ cls:'more' })}`
  return `<div class="controls"><nav class="choice order" aria-label="Order">${ORDERS.map(o => link('order',to({ order:o }),ORDER_NAMES[o],{ on:o===s.order })).join('')}</nav>
    ${both ? `<nav class="choice" aria-label="AI tool">${[[undefined,'Both'],...Object.entries(TOOLS)].map(([key,name]) => link('tool',to({ tool:key }),name,{ on:key===s.tool })).join('')}</nav>` : ''}${periodControl(s,now,first)}</div>
  <nav class="levels" aria-label="What to rank">${LEVELS.map(l => link('level',to({ level:l, kind:undefined, scripted:undefined, ...grouped && away }),LEVEL_NAMES[l],{ on:l===(grouped ? 'calls' : s.level) })).join('<i aria-hidden="true">→</i>')}</nav>
  ${note}${data.skipped ? '<p class="note">Some logs could not be opened, so totals may be too low.</p>' : ''}
  <div class="two">${ring(v.total,s)}<section class="list"><h1>${s.level==='kinds' && !s.kind && !grouped ? 'What the tokens cost' : s.order==='chronological' ? `${head[0].toUpperCase()+head.slice(1)}, newest first` : `${ORDER_NAMES[s.order]} ${head}`}${chip}</h1>${body}</section></div>${breakdowns(mine,s,p)}`
}

// Old addresses of the screens this one replaced, and of those that moved.
export function moved(hash,now) {
  const [screen,...rest] = hash.replace(/^#/,'').split('?')[0].split('/')
  if (screen==='turn') return /^\d+$/.test(rest[1]) ? `/conversations/${rest[0]}/${rest[1]}/turns/${Number(rest[2]) || 1}` : '/'
  if (screen==='about') return '/about'
  if (screen==='evidence') return rest[0]==='claude' ? '/evidence/claude' : '/evidence'
  if (screen==='day') return '/'+write({ ...read('',now), period:period(rest[0],now) ? rest[0] : 'today' })
  if (screen==='summaries') return '/'
}

async function show() {
  const main = document.getElementById('costs')
  const old = moved(location.hash,Date.now())
  if (old) return location.replace(old)
  history.scrollRestoration = 'manual'
  const waiting = setInterval(async () => {
    const { done, total } = await (await fetch('/progress')).json().catch(() => ({}))
    const text = main.querySelector('.wait')
    if (text && total) text.textContent = `Reading your logs: ${num(Math.min(done,total))} of ${num(total)}`
  },400)
  let data
  try {
    const reloaded = performance.getEntriesByType('navigation')[0]?.type==='reload', response = await fetch('/costs.json'+(reloaded ? '?fresh' : ''))
    if (!response.ok) throw new Error()
    data = await response.json()
  } catch {
    main.innerHTML = '<section class="none" role="alert"><h1>TokenCostLens has stopped</h1><p>Start it again in the terminal, then reload this page.</p></section>'
    return
  } finally { clearInterval(waiting) }
  const draw = () => { main.innerHTML = page(data,location.hash); document.title = 'TokenCostLens · '+(main.querySelector('h1')?.firstChild.textContent ?? 'Costs') }
  const keep = () => history.replaceState({ ...history.state, y:scrollY },'')
  draw()
  scrollTo(0,history.state?.y ?? 0)
  let clicked
  main.addEventListener('click',event => {
    const a = event.target.closest('a[data-ctl]')
    keep()
    clicked = a && { ctl:a.dataset.ctl, text:a.textContent, list:a.closest('.groups') ? '.groups' : '.list', y:scrollY }
    if (a) Object.assign(clicked,{ rows:main.querySelectorAll(clicked.list+' .rows>li').length, n:[...main.querySelectorAll(`[data-ctl="${a.dataset.ctl}"]`)].indexOf(a) })
  })
  addEventListener('pagehide',keep)
  addEventListener('hashchange',() => {
    const from = clicked
    clicked = undefined
    draw()
    // Rows that appear in place keep the reader's place. Back returns to where the reader was.
    const stay = ['breakdown','more','zero','showscripted','order','tool','level','step'].includes(from?.ctl)
    scrollTo(0,from ? stay ? from.y : 0 : history.state?.y ?? 0)
    if (!from) return
    const same = [...main.querySelectorAll(`[data-ctl="${from.ctl}"]`)]
    const next = from.ctl==='more' ? main.querySelectorAll(from.list+' .rows>li')[from.rows]?.querySelector('a') : from.ctl==='breakdown' ? same[from.n] : same.find(a => a.textContent===from.text) ?? (from.ctl==='period' ? main.querySelector('summary') : same[0])
    next?.focus({ preventScroll:true })
  })
  main.addEventListener('submit',event => {
    event.preventDefault()
    const form = event.target, { from, to } = form.elements, name = from.value===to.value ? from.value : from.value+'..'+to.value
    if (!period(name)) { form.querySelector('[role=alert]').textContent = '“From” must be before “To”.'; return }
    keep()
    clicked = { ctl:'period', y:0 }
    const next = write({ ...read(location.hash), ...FRESH, period:name })
    if (next===location.hash) draw(); else location.hash = next
  })
  // The period menu closes with Escape and with a click beside it.
  const close = focus => { const menu = main.querySelector('.pick[open]'); if (menu) { menu.open = false; if (focus) menu.querySelector('summary').focus() } }
  addEventListener('keydown',event => { if (event.key==='Escape') close(true) })
  addEventListener('click',event => { if (!event.target.closest('.pick')) close() })
}
if (globalThis.document?.getElementById('costs')) show()
