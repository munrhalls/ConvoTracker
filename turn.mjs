import { checkPage } from './page-check.mjs'
import { KIND_KEYS, moneyParts } from './costs.mjs'
import { allCosts, asked, backTo, checkPanel, clock, count, html, n, num, sound } from './conversation.mjs'
import { COLORS, LABEL, NAMES } from './costs-page.mjs'
import { openProof, proof } from './proof.mjs'

// One turn: what was asked, what the AI did, what came back, and what each step cost.
const ROWS = 10
export const address = (entry,index) => `/conversations/${encodeURIComponent(entry.id)}/${entry.start}/turns/${index+1}`
const conversationOf = (entry,index,call) => `/conversations/${encodeURIComponent(entry.id)}/${entry.start}?turn=${index+1}${call===undefined ? '' : '&call='+(call+1)}`
const seconds = time => new Date(time).toTimeString().slice(0,8)
const long = ms => { const s = Math.round(ms/1000); return s>=3600 ? `${Math.floor(s/3600)} h ${Math.floor(s/60)%60} min` : s>=60 ? `${Math.floor(s/60)} min ${s%60} s` : s+' s' }

// The turn, by kind of token. Dollars first, tokens second.
function kinds(t,u) {
  const whole = u.of(t), tokens = KIND_KEYS.map(key => t.calls.reduce((sum,c) => sum+c.call.usage[key],0)), sizes = u.priced ? t.parts : tokens, parts = u.priced ? moneyParts(t.parts,t.cost ?? 0) : tokens.map(num)
  return `<div class="bar_h kinds">${KIND_KEYS.map((key,i) => sizes[i] ? `<div class="seg kind" style="flex:${sizes[i]/whole*1000} 1 0;min-width:140px!important;background:${COLORS[key]};color:${key==='write' || key==='output' ? '#fff' : '#000'}"><b>${NAMES[key]}</b>${n(`${u.priced ? 'cost' : 'tok'}@${t.index}@*@${key}`,parts[i])}${u.priced ? `<small>${n(`tok@${t.index}@*@${key}`,num(tokens[i]))} tokens</small>` : ''}</div>` : '').join('')}</div>`
}

function did(c,last,turn) {
  const { call } = c
  if (call.compaction && !call.tools.length) return '<b>Shortened the conversation</b>'
  if (call.tools.length) return call.tools.map(tool => `<b>${html(tool.name)}</b>${tool.argument ? ` <q title="${html(tool.argument)}">${html(tool.argument)}</q>` : ''}`).join('<i>, </i>')
  return last && turn.result && !turn.aborted ? '<b>Answer</b>' : '<b>No tool</b>'
}

function rows(entry,t,u,all) {
  const shown = all ? t.calls : t.calls.slice(0,ROWS), most = Math.max(...t.calls.map(u.of)), left = t.calls.length-shown.length
  return `<ol class="rows">${shown.map(c => { const sizes = u.priced ? c.parts : KIND_KEYS.map(key => c.call.usage[key])
    return `<li><a data-ctl="callbox" href="${html(conversationOf(entry,t.index,c.n))}"><span class="n">${c.n+1}</span><span class="what"><span class="did">${did(c,c.n===t.calls.length-1,t.turn)}</span><small>${seconds(c.call.time)}${c.call.thinking ? ' · with thinking' : ''} · ${n(`tok@${t.index}@${c.n}`,num(c.tokens))} tokens</small></span><span class="amount" aria-hidden="true">${KIND_KEYS.map((key,i) => sizes[i]>0 && most ? `<i style="width:${100*sizes[i]/most}%;background:${COLORS[key]}"></i>` : '').join('')}</span><strong${u.show(c).length>8 ? ' class="long"' : ''}>${n(`cost@${t.index}@${c.n}`,u.show(c))}</strong></a></li>` }).join('')}</ol>
${left ? `<a data-ctl="more" class="more" href="?all">Show all ${num(t.calls.length)} AI calls</a>` : ''}`
}

// All turns as bars. Each opens its own page.
function chart(entry,turns,index,u) {
  const most = Math.max(...turns.map(u.of)), step = 1000/Math.max(12,turns.length)
  return `<svg class="every" viewBox="0 0 1000 150" role="img" aria-label="The cost of every turn of this conversation, in order">${turns.map((t,i) => { let y = 140
    const sizes = u.priced ? t.parts : KIND_KEYS.map(key => t.calls.reduce((sum,c) => sum+c.call.usage[key],0))
    return `<a data-ctl="turnbox" tabindex="-1" href="${html(address(entry,i))}"${i===index ? '' : ' class="faded"'}><title>Turn ${i+1}: ${html(u.show(t))}</title><rect class="hit" x="${(i*step).toFixed(2)}" y="0" width="${step.toFixed(2)}" height="140"/>${KIND_KEYS.map((key,k) => { const height = most ? 132*sizes[k]/most : 0
      y -= height
      return height>0 ? `<rect x="${(i*step).toFixed(2)}" y="${y.toFixed(2)}" width="${(step*.82).toFixed(2)}" height="${height.toFixed(2)}" fill="${COLORS[key]}"/>` : '' }).join('')}</a>` }).join('')}<path d="M0 140.5H1000" stroke="#000"/></svg>`
}

const arrow = (entry,to,label,name,ctl) => entry.turns[to] ? `<a data-ctl="${ctl}" class="nav" aria-label="${name}" href="${html(address(entry,to))}">${label}</a>` : `<span data-ctl="${ctl}" class="nav off" role="link" aria-disabled="true" aria-label="${name}">${label}</span>`

export function turnPage(entry,index,check,{ all, page } = {}) {
  const u = allCosts(entry), t = u.turns[index], { turn } = t, models = [...new Set(t.calls.map(c => c.call.model ?? turn.model).filter(Boolean))].join(', ')
  const facts = [entry.provider,models,turn.effort && 'effort '+turn.effort,count(t.calls.length,'AI call'),long(turn.end-turn.start)].filter(Boolean).map(html).join(' · ')
  return `<nav class="pager" aria-label="Turns">${arrow(entry,index-1,'‹','Previous turn','prevturn')}<h1>Turn ${index+1} of ${entry.turns.length}</h1>${arrow(entry,index+1,'›','Next turn','nextturn')}</nav>
<p class="meta"><q class="of">${html(entry.title || entry.id)}</q> · ${clock(turn.start)} – ${clock(turn.end)} · ${facts}</p>
<p class="costs">${n('cost@'+index,u.show(t))}</p><p class="label">${LABEL}</p>
${t.unpriced ? `<p class="label"><b>${num(t.unpriced)} tokens have no known price</b> and are not in any dollar amount.</p>` : ''}
${u.of(t) ? kinds(t,u) : ''}
<section class="part"><h2>Prompt</h2><q class="said fold">${asked(turn)}</q></section>
<section class="part"><h2>What the AI did</h2>${t.calls.length ? rows(entry,t,u,all) : '<p>The log has no AI calls for this turn, so it cost nothing.</p>'}</section>
<section class="part"><h2>Answer</h2><q class="said fold">${turn.result ? html(turn.result) : turn.aborted ? 'This turn was stopped before an answer.' : 'No answer in the log'}</q></section>
<section class="part"><h2>Every turn of this conversation</h2>${chart(entry,u.turns,index,u)}</section>
<div id="checked">${checkPanel(entry,check,page)}</div>`
}

const place = () => Number(location.pathname.match(/\/turns\/(\d+)$/)[1])-1
async function show() {
  const main = document.querySelector('main')
  await sound(main,location.pathname.replace(/\/turns\/\d+$/,''),({ entry, check, logged }) => {
    if (!entry.turns[place()]) throw new Error('This turn is not in your logs any more. Claude Code deletes old logs.')
    let seen
    const draw = () => {
      const index = place(), all = new URLSearchParams(location.search).has('all'), render = page => turnPage(entry,index,check,{ all, page })
      document.title = `TokenCostLens · turn ${index+1}`
      main.innerHTML = render()
      if (check?.source) main.querySelector('#checked').innerHTML = checkPanel(entry,check,seen = checkPage(main.innerHTML,logged,entry,{ turn:index, all:all || entry.turns[index].calls.length<=ROWS }))
      // Long text is cut, with a way to read the rest.
      for (const text of main.querySelectorAll('.fold')) if (text.scrollHeight>text.clientHeight+1) text.insertAdjacentHTML('afterend','<button type="button" class="all" data-ctl="details" aria-expanded="false">Show all</button>')
      const back = document.querySelector('a.back')
      back.href = conversationOf(entry,index)
    }
    draw()
    main.addEventListener('click',event => {
      const button = event.target.closest('button[data-ctl]')
      if (button?.dataset.ctl==='check') return openProof(proof(entry,check,{ only:place(), page:seen }))
      if (button?.dataset.ctl==='details') { const open = button.previousElementSibling.classList.toggle('open'); button.textContent = open ? 'Show less' : 'Show all'; button.setAttribute('aria-expanded',open); return }
      const a = event.target.closest('a[data-ctl=prevturn],a[data-ctl=nextturn],a[data-ctl=turnbox],a[data-ctl=more]')
      if (!a || event.ctrlKey || event.metaKey || event.shiftKey || event.button) return
      event.preventDefault()
      const { ctl } = a.dataset, y = scrollY, href = a.getAttribute('href')
      history.replaceState({ ...history.state, y },'')
      history.pushState({ inside:(history.state?.inside ?? 0)+1 },'',href)
      draw()
      scrollTo(0,ctl==='more' ? y : 0)
      ;(ctl==='more' ? main.querySelectorAll('.rows a')[ROWS] : main.querySelector(`a[data-ctl=${ctl}]:not([tabindex])`) ?? main.querySelector('a.nav'))?.focus({ preventScroll:true })
    })
    addEventListener('popstate',() => { draw(); scrollTo(0,history.state?.y ?? 0) })
  })
  backTo(path => /^\/conversations\/[^/]+\/\d+$/.test(path))
}
if (globalThis.document?.getElementById('turn')) show()
