import { test } from 'node:test'
import assert from 'node:assert/strict'
import { dayText } from '../../summary.mjs'
import { entriesFor } from '../../usage.mjs'
import { mount } from './stub.mjs'

const usage = total => ({ carried:total-3, write:1, fresh:1, output:1, reasoning:0, total })

const turn = (start,total,extra) => ({ start, end:start+1000, prompt:'p', calls:[{ time:start, tools:[], usage:usage(total) }], readings:[], ...extra })

const entry = (id,...turns) => entriesFor({ id, provider:'Claude Code', project:'shop', title:id },turns)

const at = (day,hour,minute=0) => +new Date(2026,11,day,hour,minute)

const issue = (rule,line,grade='Disqualified') => ({ rule, line, grade })

const show = (t,entries,extra,options) => mount(t,{ entries, accuracy:[], ...extra },options)
const conversations = () => [...entry('log a',turn(at(1,9),50),turn(at(1,9,5),60)),...entry('log a',turn(at(1,15),70))]

test('Back returns from a turn to its day, and through every screen',async t=>{
  const { click, back, stack, page } = await show(t,conversations())
  click('pick',at(1,0))
  assert.equal(stack.at(-1),'/app#day/2026-12-01')
  click('expand',0)
  click('turn',0)
  assert.match(click('turn',1),new RegExp(`href="/conversations/log%20a/${at(1,9)}\\?turn=2">‹ Conversation[\\s\\S]*Turn 2 of 2`))
  assert.equal(stack.at(-1),`/app#turn/log%20a/${at(1,9)}/2`)
  assert.match(back(),/data-action="expand" data-value="0" aria-expanded="true"/)
  click('summary')
  click('sumpreset','This month')
  assert.equal(stack.at(-1),'/app#summaries/this-month')
  click('about')
  back()
  assert.match(page(),/data-value="This month" aria-pressed="true"/)
  assert.match(back(),/data-value="Last 7 days" aria-pressed="true"/)
  assert.match(back(),/Tue 1 Dec 2026/)
})

test('reload opens the same screen, and an address of a lost turn opens Day',async t=>{
  for (const [hash,text] of [[`#turn/log%20a/${at(1,15)}/1`,/Turn 1 of 1/],['#summaries/this-week',/data-value="This week" aria-pressed="true"/],
    [`#summaries/${at(1,8)}-${at(1,20)}`,/<h3>Custom range<\/h3>/],['#about',/About TokenCostLens/],['#day/2026-12-01',/Tue 1 Dec 2026/],
    ['#turn/gone/1/1',/No conversations on this day|Where your usage went/],['#nonsense',/No conversations on this day|Where your usage went/]]) {
    await t.test(hash,async t=>assert.match((await show(t,conversations(),{},{ hash })).page(),text))
  }
})

test('today has the plain address, so a reload tomorrow shows tomorrow',async t=>{
  const { click, stack } = await show(t,conversations())
  click('pick',at(1,0))
  click('today')
  assert.equal(stack.at(-1),'/app')
})

test('everything clickable is a button or link, and Escape closes popups',async t=>{
  const { click, key, page } = await show(t,conversations())
  const screens = [click('pick',at(1,0)),click('expand',0),click('cal'),click('turn',0),click('summary'),click('sumcustom'),click('about')]
  for (const [tag,name,attributes] of screens.join('').matchAll(/<(\w+)([^>]*data-action[^>]*)>/g)) {
    // The bars repeat the buttons under them.
    if (attributes?.includes('class="c ') || name.includes('class="c ')) continue
    assert.match(tag,/^<(button|a) /)
  }
  click('day')
  assert.match(click('cal'),/class="calpop"/)
  assert.doesNotMatch(key('Escape'),/class="calpop"/)
  click('summary')
  assert.match(click('sumcustom'),/class="sm-rng"/)
  assert.doesNotMatch(key('Escape'),/class="sm-rng"/)
  assert.ok(page())
})

test('a failed check is on the card with its reason and can be filtered',async t=>{
  const entries = [...entry('bad',turn(at(1,9),50)),...entry('good',turn(at(1,9),50))]
  const accuracy = entries.map((e,i)=>({ provider:e.provider, id:e.id, turns:[{ entryIndex:i, index:0, issues:[] }], issues:i ? [] : [issue('invalid-json',3)] }))
  const { click } = await show(t,entries,{ accuracy })
  assert.match(click('pick',at(1,0)),/title="shop · bad"[\s\S]*?⚠ check failed[\s\S]*title="shop · good"/)
  const day = click('expand',0)
  assert.match(day,/A line of the log is damaged/)
  assert.match(day,/1 of 2 conversations have a failed check/)
  assert.doesNotMatch(click('failed'),/title="shop · good"/)
  assert.match(click('failed'),/title="shop · good"/)
})

test('the limit box follows the setup, and an old server shows no steps',async t=>{
  const script = '/app/claude-quota.mjs', old = { session:'s', time:1, primary:{ used:5, reset:2 } }
  for (const [name,extra,text] of [
    ['off',{ claudeSetup:{ state:'off', script } },/Turn on your Claude Code limit \(once\)[\s\S]*node \/app\/claude-quota\.mjs/],
    ['other',{ claudeSetup:{ state:'other', script } },/keep your status line/],
    ['on',{ claudeSetup:{ state:'on', script } },/Waiting for the first reading/],
    ['expired',{ claudeSetup:{ state:'on', script }, claudeReadings:[old] },/No current reading/],
    ['old',{},/no limit reading yet/]
  ]) await t.test(name,async t=>{
    const { click } = await show(t,conversations(),extra)
    assert.match(click('pick',at(1,0)),text)
  })
})

test('one name per token type, and no old words',async t=>{
  const { click } = await show(t,conversations())
  const all = [click('pick',at(1,0)),click('expand',0),click('turn',0),click('summary'),click('about')].join('').replace(/<[^>]+>/g,' ')
  assert.doesNotMatch(all,/cache read|cached input|cached \/ read|carried context|accumulated context|fresh input|unallocated|disqualified|quota|accuracy test/i)
  for (const name of ['New input','Cache write','Cached context','Output']) assert.ok(all.includes(name),name)
  assert.equal(dayText(at(1,0)),'2026-12-01')
})

test('leaving with Back saves a note, and a redraw keeps keyboard focus',async t=>{
  t.after(()=>{ delete globalThis.CSS })
  const { click, back } = await show(t,conversations())
  click('pick',at(1,0))
  click('summary')
  let left = 0, asked
  document.activeElement = { dataset:{ note:'k' }, blur(){ left++ } }
  back()
  assert.equal(left,1)
  document.activeElement = null
  click('summary')
  globalThis.CSS = { escape:text=>text }
  document.activeElement = { dataset:{ action:'sumpreset', value:'Today' }, getAttribute:()=>null, blur(){ left++ } }
  document.querySelector = s => { if (s.includes('data-action')) asked = s; return s==='dialog[open]' ? null : { focus(){}, scrollTop:0 } }
  click('sumpreset','Today')
  assert.equal(asked,'[data-action="sumpreset"][data-value="Today"]')
  assert.equal(left,1)
})

test('a page that loads late does not replace the screen opened since',async t=>{
  const { click, page } = await show(t,conversations())
  click('evidence')
  click('summary')
  await new Promise(resolve=>setImmediate(resolve))
  assert.match(page(),/class="sm-page"/)
})

test('a conversation that goes on after midnight keeps its note, turn numbers and share',async t=>{
  const midnight = +new Date(2026,0,2)
  const entries = entriesFor({ id:'night', provider:'Codex' },[turn(midnight-60000,1000,{ prompt:'before' }),turn(midnight,11,{ prompt:'after' })])
  const { click, back } = await show(t,entries)
  assert.match(click('pick',midnight),/class="cv-t" title="11">11</)
  const open = click('expand',0)
  assert.ok(open.includes('data-note="Codex:night:'+(midnight-60000)+'"'))
  assert.match(open,/started on an earlier day/)
  assert.match(open,/data-action="turn" data-value="1"/)
  assert.doesNotMatch(open,/before/)
  assert.match(click('turn',1),/Turn 2 of 2/)
  click('turn',0)
  assert.match(back(),/data-action="turn" data-value="1"/)
})

test('About answers with the same seven days as Summaries, and leaves older use out',async t=>{
  const now = Date.now(), today = new Date(now).setHours(0,0,0,0)
  const { click } = await show(t,[...entry('new',turn(now-1000,5000)),...entry('old',turn(today-8*86400000,70000))])
  const about = click('about')
  assert.match(about,/<div class="big"><b title="5,000">/)
  assert.match(about,/Cached context<\/th><td>[^<]*<\/td><td class="n">4,997</)
  assert.match(about,/data-action="sumpreset" data-value="Last 7 days"/)
  assert.match(click('sumpreset','Last 7 days'),/title="5,000"/)
})

test('About sizes background use once per session, and only when it is known',async t=>{
  const known = { status:'known', total:1500 }
  // One session, two conversations: both carry the same session sum.
  const entries = [...conversations().map(e=>({ ...e, background:known })),...entry('b',turn(at(2,9),50)).map(e=>({ ...e, background:{ status:'pending' } }))]
  assert.match((await show(t,entries)).click('about'),/Known so far: <b title="1,500">1.5k<\/b>, on top of the 230 counted for Claude Code/)
  await t.test('unknown',async t=>assert.doesNotMatch((await show(t,conversations())).click('about'),/Known so far/))
})
