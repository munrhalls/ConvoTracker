// One entry per audit problem. Each screen draws the current app, then changes it.

const short = n => n >= 1e6 ? +(n/1e6).toFixed(2)+'M' : +(n/1000).toFixed(1)+'k'

const css = text => document.head.insertAdjacentHTML('beforeend','<style>'+text+'</style>')
// A rectangle around one or more elements, in page pixels.
const around = selector => new Function(`
  const r = [...document.querySelectorAll(${JSON.stringify(selector)})].map(e => e.getBoundingClientRect())
  const x = Math.min(...r.map(b=>b.left)), y = Math.min(...r.map(b=>b.top))
  return { x:Math.max(0,x-12), y:Math.max(0,y-12), width:Math.min(1440,Math.max(...r.map(b=>b.right))-x+24), height:Math.max(...r.map(b=>b.bottom))-y+24 }`)

const summaries = async (t, height) => { await t.open('/', height); await t.click('[data-action=summary]') }
const openTurn = async t => { await t.open('/'); await t.click('.card [data-action=expand]'); await t.click('.tr:not(.th)') }

const table = (head, rows) => `<table class="fx-t"><tr>${head.map(h=>`<th>${h}</th>`).join('')}</tr>${rows.map(r=>`<tr>${r.map(c=>`<td>${c}</td>`).join('')}</tr>`).join('')}</table>`
const TABLE = `.fx-t{border-collapse:collapse;width:100%;font-size:14px}.fx-t th{text-align:left;font-size:11px;letter-spacing:.06em;text-transform:uppercase;color:#5c5f66;padding:6px 10px}.fx-t td{padding:9px 10px;border-top:1px solid #e6e6e1;vertical-align:top}
.fx-doc{padding:20px 24px;background:#fafaf8;font:14px/1.45 system-ui,sans-serif}`
// A plain specification panel, for behaviour a screenshot cannot show.
const doc = content => async t => {
  await t.open('/')
  await t.run((content, style) => { document.body.innerHTML = '<div class="fx-doc" data-keep>'+content+'</div>'; document.head.insertAdjacentHTML('beforeend','<style>'+style+'</style>') }, content, TABLE)
}

function ranking(data) {
  const monday = new Date().setHours(0,0,0,0) - ((new Date().getDay()+6)%7)*86400000
  const list = data.entries.filter(e => e.start >= monday).sort((a,b) => b.usage.total-a.usage.total)
  const all = list.reduce((n,e) => n+e.usage.total, 0)
  const max = list[0].usage.total
  const rows = list.slice(0,5).map((e,i) => {
    const readings = e.turns.flatMap(t => t.readings)
    const gain = readings.length ? '+'+(readings.at(-1).primary.used-readings[0].primary.used)+'% of 5 h' : '<span class="fx-no">no reading</span>'
    const failed = data.accuracy.find(a => a.id===e.id).total==='Disqualified'
    const part = (k,c) => `<i style="width:${100*e.usage[k]/max}%;background:var(--${c})"></i>`
    return `<a class="fx-r" href="#"><b>${i+1}</b><span class="fx-n"><s style="background:var(--${e.provider==='Codex'?'codex':'claude'})"></s>${e.project} · ${e.title}
      <small>${new Date(e.start).toLocaleDateString('en-GB',{weekday:'short',day:'numeric',month:'short'})} · ${e.turns.length} turns${failed?' · <em>⚠ check failed</em>':''}</small></span>
      <span class="fx-b">${part('fresh','in')}${part('write','wr')}${part('carried','rd')}${part('output','out')}</span>
      <span class="fx-v">${short(e.usage.total)}</span><span class="fx-v">${Math.round(100*e.usage.total/all)}%</span><span class="fx-v">${gain}</span><span>›</span></a>`
  }).join('')
  return `<section class="fx-rank" data-keep><div class="fx-h"><h2>Where your tokens went</h2><div class="fx-seg"><span>Today</span><span class="on">This week</span><span>This month</span></div></div>
    <div class="fx-r fx-th"><b>#</b><span>Conversation · click to open its breakdown</span><span>Tokens by type</span><span class="fx-v">Tokens</span><span class="fx-v">Share</span><span class="fx-v">Limit moved</span><span></span></div>
    ${rows}<div class="fx-more">Show ${list.length-5} more</div>
    <p class="fx-note">Sorted by tokens. “Limit moved” is the change seen on your account while the conversation ran; other sessions can add to it.</p></section>`
}
const RANK = `.fx-rank{margin:0 24px 20px;background:#fff;border:1px solid var(--line);border-radius:10px;padding:16px 20px}
.fx-h{display:flex;justify-content:space-between;align-items:center}.fx-h h2{font-size:18px;margin:0}
.fx-seg{display:flex;border:1px solid var(--line);border-radius:7px;overflow:hidden;font-size:13px}.fx-seg span{padding:5px 14px}.fx-seg .on{background:var(--ink);color:#fff}
.fx-r{display:grid;grid-template-columns:24px minmax(0,1fr) 260px 70px 50px 110px 12px;gap:14px;align-items:center;padding:9px 0;border-top:1px solid #eee;color:inherit;text-decoration:none;font-size:14px}
.fx-th{border:0;font-size:11px;letter-spacing:.06em;text-transform:uppercase;color:#5c5f66;padding-bottom:4px}
.fx-n{font-weight:600}.fx-n s{display:inline-block;width:9px;height:9px;border-radius:2px;margin-right:8px}.fx-n small{display:block;font-weight:400;color:#5c5f66;font-size:12px;margin-left:17px}.fx-n em{font-style:normal;color:#932420;font-weight:600}
.fx-b{display:flex;height:10px}.fx-b i{display:block;height:100%}.fx-v{text-align:right;font-variant-numeric:tabular-nums}.fx-no{color:#5c5f66}
.fx-more{font-size:12.5px;text-decoration:underline;color:#5c5f66;padding:8px 0 0;border-top:1px solid #eee}.fx-note{font-size:12.5px;color:#5c5f66;margin:8px 0 0}`

const SETUP = `.fx-set{margin:6px 0 0;border:1.5px solid var(--claude);border-radius:8px;padding:10px 12px;font-size:13px;line-height:1.45}
.fx-set b{display:block}.fx-set ol{margin:6px 0;padding-left:18px}.fx-set pre{margin:4px 0;background:#f3f2ee;border-radius:6px;padding:8px;font:11.5px/1.45 monospace;white-space:pre-wrap;overflow-wrap:anywhere}
.fx-set button{font:inherit;font-weight:600;border:0;border-radius:6px;background:var(--ink);color:#fff;padding:5px 12px}.fx-set .fx-alt{color:#5c5f66;text-decoration:underline;display:block;margin-top:8px}.fx-set small{color:#5c5f66;display:block;margin-top:6px}`
const SNIPPET = `"statusLine": {
  "type": "command",
  "command": "node ~/ConvoTracker/claude-quota.mjs"
}`
const limitPanel = inner => async t => {
  await t.open('/')
  await t.run((inner, style) => {
    document.head.insertAdjacentHTML('beforeend','<style>'+style+'</style>')
    document.querySelector('.pan .nolim').outerHTML = '<div class="fx-set" data-keep>'+inner+'</div>'
  }, inner, SETUP)
}
const limitClip = () => { const r = document.querySelector('.side .pan').getBoundingClientRect(); return { x:r.left-8, y:r.top-8, width:r.width+16, height:r.height+16 } }

export const fixes = [
{
  id:'01-most-expensive', title:'1 · Find your most expensive conversation',
  problem:'Summaries has totals only. No ranking.',
  cause:'The app already ranks conversations (summary.mjs returns them sorted) and throws the list away. The old design said “no rankings”; this reverses that.',
  fix:'A ranked table at the top of Summaries. It follows the period chip, and each row opens the conversation breakdown.',
  screens:[{ async draw(t) {
    await summaries(t, 900)
    await t.run((html, style) => { document.head.insertAdjacentHTML('beforeend','<style>'+style+'</style>'); document.querySelector('.sm-bar').insertAdjacentHTML('afterend', html) }, ranking(t.data), RANK)
  } }]
},
{
  id:'02-claude-limit', title:'2 · Turn on the Claude Code limit',
  problem:'“No limit reading yet”, with no way to turn it on.',
  cause:'Confirmed: no statusLine in your settings and no quota log. The steps exist only in the README.',
  fix:'The steps sit where the blank is, with a copy button and the app’s own file path (the server fills it in).',
  screens:[
    { name:'off', caption:'Not set up', clip:limitClip, draw:limitPanel(`<b>Turn on your Claude Code limit (once)</b><ol><li>Add this to <code>~/.claude/settings.json</code><pre>${SNIPPET}</pre><button>Copy</button></li><li>Send any prompt in Claude Code.</li><li>Reload this page.</li></ol><span class="fx-alt">I already have a status line ▸</span><small>Needs a Pro, Max or Ultra plan. Saves only percentages and reset times, on this computer.</small>`) },
    { name:'has-statusline', caption:'You already have a status line (pasting the block above would replace it)', clip:limitClip, draw:limitPanel(`<b>Keep your status line, add one line to its script</b><pre>input=$(cat)   # keep this once, at the top
printf %s "$input" | node ~/ConvoTracker/claude-quota.mjs</pre><button>Copy</button><small>Your status line looks the same. The added command prints nothing.</small>`) },
    { name:'waiting', caption:'Set up, no response yet', clip:limitClip, draw:limitPanel(`<b>Set up ✓ Waiting for the first reading</b>Send a prompt in Claude Code, then reload.`) }
  ]
},
{
  id:'03-tokens-and-limit', title:'3 · How tokens count against your limit',
  problem:'Most tokens are cached context, and the app never says what that means for the limit.',
  cause:'No official source gives a full formula. Anthropic states one fact: cached history is re-read at the cached rate. So the design shows no invented “limit share”.',
  fix:'A short panel under “By token type”: what is published, what is not, and where to check. Fix 1 adds the observed change per conversation.',
  screens:[{ clip:around('.side .pan:nth-child(2)'), async draw(t) {
    await t.open('/', 1400)
    await t.run((html, style) => {
      document.head.insertAdjacentHTML('beforeend','<style>'+style+'</style>')
      document.querySelector('.side .pan:nth-child(2)').insertAdjacentHTML('beforeend', html)
    }, `<div class="fx-lim" data-keep><b>Token share is not limit share</b>
      <p>Cached context is most of your tokens, but it is charged at the cheapest rate. So it likely takes a smaller part of your limit than of this bar. How much smaller is not published.</p>
      <details open><summary>What is published</summary><dl>
      <dt>Claude Code</dt><dd>Cached history counts against the limit, at the cached rate. No weight is published for cache write, new input or output. <a>Anthropic: costs ↗</a></dd>
      <dt>Codex</dt><dd>Credit rates, gpt-6.3-astra: cached context costs 1/20 of new input, output 5× new input. These are credit rates, not a stated limit formula. <a>OpenAI: rate card ↗</a></dd></dl>
      <p>Your real limit reading is in “Usage limits” above.</p></details></div>`,
    `.fx-lim{margin-top:14px;border-top:1px solid var(--line);padding-top:12px;font-size:13px;line-height:1.45}.fx-lim p{margin:4px 0;color:#43464d}.fx-lim summary{font-weight:600;margin:8px 0 4px;cursor:pointer}.fx-lim dl{margin:0}.fx-lim dt{font-weight:650;margin-top:6px}.fx-lim dd{margin:0;color:#43464d}.fx-lim a{color:#185f50;text-decoration:underline}`)
  } }]
},
{
  id:'04-fair-comparison', title:'4 · Compare like with like',
  problem:'“↓0.3× a usual week” compares two days with a full week.',
  cause:'Reproduced in code: perfectly steady use shows 0.54× for Today (at noon) and 0.22× for This week (Tuesday noon).',
  fix:'Compare with the same hours of earlier periods. Say the cut-off. Under one hour of a period, say “too early to compare”.',
  screens:[
    { caption:'Cards', clip:around('.sm-cards .sm-sh, .sm-cards .sm-dl'), async draw(t) {
      await summaries(t, 900)
      await t.run(() => {
        const unit = { k:1e3, M:1e6, B:1e9 }
        const usual = (i,ratio) => { const [,n,u] = document.querySelectorAll('.sm-big b')[i].textContent.match(/([\d.]+)([kMB])/); return +(n/ratio).toFixed(1)+u }
        const now = new Date().toTimeString().slice(0,5), weekday = new Date().toLocaleDateString('en-GB',{weekday:'short'})
        const lines = [['≈ <b>1.1×</b> your usual by '+now,'avg of previous 7 days by this time: '+usual(0,1.1)],['≈ <b>0.9×</b> your usual by '+weekday+' '+now,'avg of previous 4 weeks by this point: '+usual(1,0.9)],['↑ <b>1.3×</b> last month, same days','1–'+new Date().getDate()+' of last month: '+usual(2,1.3)]]
        document.querySelectorAll('.sm-dl').forEach((el,i) => { el.className = 'sm-dl'; el.setAttribute('data-keep',''); el.innerHTML = lines[i][0]+'<i style="display:block;margin:0">'+lines[i][1]+'</i>' })
      })
    } },
    { name:'rules', caption:'All states', draw:doc(table(['Period','Compared with','Line on the card'],[
      ['Today','Previous 7 days, midnight to the same clock time','≈ 1.1× your usual by 14:00'],
      ['This week','Previous 4 weeks, Monday to the same day and time','≈ 0.9× your usual by Tue 14:00'],
      ['This month','Last month, same days (unchanged)','↑ 1.3× last month, same days'],
      ['First hour of a period','Nothing yet','Too early to compare'],
      ['No earlier logs','Nothing','No earlier data to compare with']])), clip:around('.fx-doc') }
  ]
},
{
  id:'05-failed-checks', title:'5 · Failed checks show on Day',
  problem:'Cards with a failed accuracy check look normal.',
  cause:'Confirmed on your logs: 18 conversations fail, 4 of 34 cards today. Causes: usage with no prompt before it, zero-token usage lines, unreadable lines. Some may be over-strict.',
  fix:'A warning strip on the card with the reason in plain words and a button to the check, plus a count in the Today panel.',
  screens:[{ async draw(t) {
    await t.open('/', 1000)
    await t.run((data, style) => {
      document.head.insertAdjacentHTML('beforeend','<style>'+style+'</style>')
      let failed = 0
      for (const card of document.querySelectorAll('.card')) {
        if (data[card.dataset.trace] !== 'Disqualified') continue
        failed++
        card.classList.add('fx-bad')
        card.querySelector('.meta').insertAdjacentHTML('afterend','<div class="fx-warn" data-keep><span><b>⚠ Check failed. These numbers may be wrong.</b> The log has token use with no prompt before it.</span><button>See the check</button></div>')
      }
      document.querySelector('.side .pan:nth-child(2) .nums').insertAdjacentHTML('afterend',`<div class="fx-count" data-keep>⚠ ${failed} of ${document.querySelectorAll('.card').length} conversations have a failed check. <u>Show them</u></div>`)
    }, Object.fromEntries(t.data.accuracy.map(a => [a.id,a.total])),
    `.fx-warn{display:flex;gap:12px;align-items:center;justify-content:space-between;margin-top:10px;background:#ffe8e5;color:#7d1f1b;border-radius:7px;padding:8px 12px;font-size:13px}.fx-warn button{flex:none;font:inherit;font-weight:600;background:#fff;border:1px solid #7d1f1b;color:#7d1f1b;border-radius:6px;padding:2px 10px}
    .card.fx-bad{border-color:#c8564f;border-width:1.5px}.fx-count{margin-top:10px;background:#ffe8e5;color:#7d1f1b;border-radius:7px;padding:7px 10px;font-size:13px}`)
  } }]
},
{
  id:'06-claude-tab', title:'6 · The Claude tab works wherever you click it',
  problem:'The “Claude” tab on How it works seems dead.',
  cause:'Tested: the tab is 182×65 px but only the 84×36 text inside it is a link. A click on the rest does nothing.',
  fix:'The whole tab is the link, with a hover state, on both the Codex and Claude pages. Same size and place as now.',
  screens:[{ clip:around('.appbar, #tabs'), async draw(t) {
    await t.open('/how-it-works', 700)
    await t.run(style => {
      document.head.insertAdjacentHTML('beforeend','<style>'+style+'</style>')
      const tab = document.querySelectorAll('#tabs > span')[1]
      tab.outerHTML = '<a class="fx-tab" href="/how-it-works/claude">Claude</a>'
      document.querySelector('.fx-tab').insertAdjacentHTML('beforeend','<i class="fx-hit" data-keep>whole tab is clickable (shown on hover)</i>')
    }, `#tabs>a.fx-tab{margin:0;position:relative;display:inline-flex;align-items:center;align-self:stretch;padding:0 48px;font:inherit;color:#1a1a1a;text-decoration:none;background:#eef4f1;outline:2px dashed #185f50}
      .fx-hit{position:absolute;left:calc(100% + 12px);white-space:nowrap;font:13px system-ui;color:#185f50}`)
  } }]
},
{
  id:'07-one-name', title:'7 · One name per token type',
  problem:'The same thing is “cache read”, “cached / read”, “Cached context” and “Carried context”.',
  cause:'Confirmed in the code, plus a fifth: “Accumulated context (cached)” on the conversation page.',
  fix:'Four names and four colours everywhere. Every screen on this sheet already uses them.',
  screens:[
    { name:'glossary', caption:'The four names', clip:around('.fx-doc'), draw:doc(table(['Name','Meaning','Replaces'],[
      ['<b style="color:#2f6db5">■</b> <b>New input</b>','Text sent for the first time, not cached','input, Fresh input'],
      ['<b style="color:#8d6bc8">■</b> <b>Cache write</b>','New text saved so it can be re-read cheaply','cache write, New context'],
      ['<b style="color:#c9ced6">■</b> <b>Cached context</b>','Earlier text re-read from the cache','cache read, cached input, cached / read, Carried context, Accumulated context'],
      ['<b style="color:#e0891e">■</b> <b>Output</b>','What the model wrote, thinking included','output']])) },
    { name:'turn', caption:'Turn view cost panel', clip:around('.right .pan'), draw:openTurn }
  ]
},
{
  id:'08-navigation', title:'8 · Tabs, Back and reload work everywhere',
  problem:'No tabs on the turn view, Back skips screens, reload on About returns to Day.',
  cause:'Confirmed in app.mjs: the turn view draws no tabs, screen changes add no history, and the address is reset to “/”.',
  fix:'Tabs on every screen and one address per screen. Browser Back and reload follow the address.',
  screens:[
    { caption:'Turn view with tabs; “‹ Day” stays', clip:() => ({ x:0, y:0, width:1280, height:420 }), async draw(t) {
      await openTurn(t)
      await t.run(() => {
        const top = document.querySelector('.top')
        top.insertAdjacentHTML('beforeend','<nav class="tabs"><button class="on">Day</button><button>Summaries</button><button>How it works</button><button>About</button></nav>')
        top.querySelector('.pager').style.marginLeft = '16px'
        top.querySelector('.pager .w').style.display = 'none'
        top.querySelector('.tabs').style.marginLeft = '16px'
        const crumb = top.querySelector('.crumb'); crumb.style.flex = '1'
      })
    } },
    { name:'addresses', caption:'Addresses and behaviour', clip:around('.fx-doc'), draw:doc(table(['Screen','Address','Back goes to','Reload shows'],[
      ['Day','<code>/#day/2026-12-22</code>','previous screen','the same date'],
      ['Turn','<code>/#turn/{conversation}/{n}</code>','Day, card still open','the same turn'],
      ['Summaries','<code>/#summaries/this-week</code>','previous screen','the same period'],
      ['About','<code>/#about</code>','previous screen','About'],
      ['How do we know?','<code>/#evidence</code>','About','the same page'],
      ['Conversation','<code>/conversations/{id}/{start}</code> (unchanged)','previous screen','unchanged']])) }
  ]
},
{
  id:'09-keyboard', title:'9 · Everything clickable works from the keyboard',
  problem:'Turn rows, ‹ Day and date-range presets cannot be reached with Tab. Small grey text is faint.',
  cause:'Confirmed: they are div and span elements with click handlers.',
  fix:'Make them real buttons with one visible focus ring. Enter and Space activate, Esc closes popups. Secondary grey darkens to #5c5f66.',
  screens:[
    { name:'rows', caption:'Tab onto a turn row', clip:around('.card:has(.turns)'), async draw(t) {
      await t.open('/', 900, 1440); await t.click('.card [data-action=expand]')
      await t.run(style => { document.head.insertAdjacentHTML('beforeend','<style>'+style+'</style>'); document.querySelectorAll('.tr:not(.th)')[1].classList.add('fx-focus') }, FOCUS)
    } },
    { name:'back', caption:'Tab onto ‹ Day', clip:() => ({ x:0, y:0, width:1280, height:90 }), async draw(t) {
      await openTurn(t)
      await t.run(style => { document.head.insertAdjacentHTML('beforeend','<style>'+style+'</style>'); document.querySelector('.back').classList.add('fx-focus') }, FOCUS)
    } },
    { name:'presets', caption:'Tab onto a period preset', clip:around('.sm-bar'), async draw(t) {
      await summaries(t, 900)
      await t.run(style => { document.head.insertAdjacentHTML('beforeend','<style>'+style+'</style>'); document.querySelectorAll('.sm-chip')[3].classList.add('fx-focus') }, FOCUS)
    } }
  ]
},
{
  id:'10-plain-words', title:'10 · Plain words',
  problem:'“Unallocated”, “Derived cost anatomy”, “Disqualified”.',
  cause:'Found in app.mjs, conversation.mjs and the accuracy grades.',
  fix:'Replace them everywhere. Grade names change on screen only; the code keeps its values.',
  screens:[
    { name:'glossary', caption:'Old → new', clip:around('.fx-doc'), draw:doc(table(['Now','New','Where'],[
      ['Disqualified','<b style="color:#932420">Check failed</b>','Grades'],
      ['Partial','<b style="color:#75440a">Can’t fully check</b>','Grades'],
      ['Verified','<b style="color:#155641">Check passed</b>','Grades'],
      ['Calculation Accuracy Test','Check these numbers','Day card, About'],
      ['Total / Anatomy / Coverage','Totals / Breakdown / Missing calls','Check dialog'],
      ['Derived cost anatomy','Where the tokens went','Conversation page'],
      ['Unallocated output','Other output (the log does not say what it was)','Summaries, check dialog'],
      ['Reported thinking / reasoning','Thinking','Summaries'],
      ['quota','limit','Turn view, Summaries']])) },
    { name:'summaries', caption:'Summaries output detail', clip:around('.sm-cards .sm-sc:nth-child(2)'), async draw(t) {
      await summaries(t, 1100)
      await t.run(() => { for (const el of document.querySelectorAll('.sm-cards .allocation')) {
        const [, think = '0'] = el.textContent.match(/(?:thinking|reasoning) ([\d,]+)/) ?? []
        const [, other = '0'] = el.textContent.match(/Unallocated ([\d,]+)/) ?? []
        el.setAttribute('data-keep',''); el.innerHTML = 'Of the output: thinking '+think+' · other '+other
      } document.querySelector('p.allocation')?.remove() })
    } }
  ]
}
]

const FOCUS = `.fx-focus{outline:3px solid #2f6db5!important;outline-offset:2px;border-radius:6px;position:relative}.tr.fx-focus{outline-offset:-3px;background:#eef3fa}`
