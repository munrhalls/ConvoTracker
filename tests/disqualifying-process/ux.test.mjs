import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { entriesFor, sum } from '../../usage.mjs'
import { claudeSetup } from '../../claude-quota.mjs'
import { dayText, failedChecks, rankConversations, resolveWindow, summarize, trend } from '../../summary.mjs'

const none = { claude:[], codex:[] }
const usage = total => ({ carried:total-3, write:1, fresh:1, output:1, reasoning:0, total })
const turn = (start,total,extra) => ({ start, end:start+1000, prompt:'p', calls:[{ time:start, tools:[], usage:usage(total) }], readings:[], ...extra })
const entry = (id,...turns) => entriesFor({ id, provider:'Claude Code', project:'shop', title:id },turns)
const at = (day,hour,minute=0) => +new Date(2026,11,day,hour,minute)

// 100 tokens at every hour, every day, from the given date up to now.
const steady = (from,now) => {
  const list = []
  for (const d = new Date(from); +d<=now; d.setHours(d.getHours()+1)) list.push(entry('h'+(+d),turn(+d,100))[0])
  return list
}

test('steady use is about 1× at any moment of a day, week or month',()=>{
  for (const now of [at(22,12,30),at(23,1,30),at(27,23,30)]) {
    const entries = steady(+new Date(2026,9,1),now)
    for (const name of ['Today','This week','This month']) {
      const change = trend(entries,name,resolveWindow(name,entries,now),none)
      assert.ok(Math.abs(change.ratio-1)<0.02,name+' '+change.ratio)
    }
  }
})

test('the comparison names its cut-off, and the first hour has none',()=>{
  const now = at(22,14), entries = steady(+new Date(2026,9,1),now)
  const change = (name,time=now) => trend(entries,name,resolveWindow(name,entries,time),none)
  assert.equal(change('Today').unit,'your usual by 14:00')
  assert.equal(change('Today').note,'avg of previous 7 days by this time:')
  assert.equal(change('This week').unit,'your usual by Tue 14:00')
  assert.equal(change('This week').note,'avg of previous 4 weeks by this point:')
  assert.equal(change('This month').note,'1–22 of last month:')
  assert.deepEqual(change('Today',at(22,0,59)),{ early:true })
  assert.deepEqual(change('This week',at(21,0,59)),{ early:true })
})

test('time before the first log never counts as quiet time',()=>{
  const now = at(22,12), entries = steady(+new Date(2026,10,20),now)
  const change = name => trend(entries,name,resolveWindow(name,entries,now),none)
  assert.equal(change('This month'),null)
  assert.ok(Math.abs(change('This week').ratio-1)<0.02)
  const short = steady(at(20,0),now)
  const today = trend(short,'Today',resolveWindow('Today',short,now),none)
  assert.equal(today.note,'avg of previous 2 days by this time:')
  assert.ok(Math.abs(today.ratio-1)<0.02)
})

test('a longer month is not compared with days of itself',()=>{
  const now = +new Date(2026,2,31,12), entries = steady(+new Date(2026,0,1),now)
  const change = trend(entries,'This month',resolveWindow('This month',entries,now),none)
  assert.equal(change.avg,28*24*100)
  assert.equal(change.note,'1–28 of last month:')
})

test('the ranking counts only turns in the period and adds up to its total',()=>{
  const night = entry('night',turn(at(21,23,59),1000),turn(at(22,0,1),50))
  const entries = [...night,...entry('day',turn(at(22,9),70)),...entry('two',turn(at(22,8),30),turn(at(22,11),40))]
  const range = { from:at(22,0), to:at(23,0) }
  const list = rankConversations(entries,range)
  // The same log resumed after a pause is another conversation.
  assert.deepEqual(list.map(r=>[r.entry.id,r.usage.total]),[['day',70],['night',50],['two',40],['two',30]])
  assert.equal(sum(list).total,summarize(entries,range,none).usage.total)
})

const issue = (rule,line,grade='Disqualified') => ({ rule, line, grade })
test('a failure shows on its own conversation, and on all when it has no turn',()=>{
  const turns = [{ entryIndex:0, index:0, issues:[issue('orphan-usage',4)] },{ entryIndex:0, index:1, issues:[] },{ entryIndex:1, index:0, issues:[issue('missing-source',9,'Partial')] }]
  const placed = { turns, issues:[issue('orphan-usage',4)] }
  assert.deepEqual([failedChecks(placed,0),failedChecks(placed,0,[1]),failedChecks(placed,1)].map(l=>l.length),[1,0,0])
  const loose = { turns, issues:[issue('orphan-usage',4),issue('invalid-json',7)] }
  assert.deepEqual(failedChecks(loose,1).map(i=>i.rule),['invalid-json'])
  assert.deepEqual(failedChecks(undefined,0),[])
})

test('the limit steps know a missing, foreign and connected status line',async t=>{
  const directory = await mkdtemp(join(tmpdir(),'convotracker-'))
  t.after(()=>rm(directory,{recursive:true}))
  const file = join(directory,'settings.json'), script = join(directory,'line.sh')
  const state = async command => {
    await writeFile(file,JSON.stringify({ secret:'x', statusLine:command && { type:'command', command } }))
    const result = await claudeSetup(file)
    assert.deepEqual(Object.keys(result),['state','script'])
    return result.state
  }
  assert.equal((await claudeSetup(join(directory,'none.json'))).state,'off')
  assert.equal(await state(),'off')
  assert.equal(await state('node /x/claude-quota.mjs'),'on')
  await writeFile(script,'echo hi')
  assert.equal(await state('bash '+script),'other')
  await writeFile(script,'input=$(cat)\nprintf %s "$input" | node /x/claude-quota.mjs')
  assert.equal(await state('bash '+script),'on')
})

// The real event handlers with a stub page. Back is what the browser does: pop, then tell the app.
async function mount(t,entries,extra={},hash='') {
  const listeners = {}, body = {}, stack = ['/'+hash]
  const location = { get hash(){ return stack.at(-1).slice(1) } }
  const stub = { scrollTop:0, scrollIntoView(){}, focus(){} }
  globalThis.document = {
    body, querySelector:s=>s==='dialog[open]' ? null : stub, querySelectorAll:()=>[], getElementById:()=>({}),
    addEventListener(name,fn){ listeners[name] = fn },
    defaultView:{ location, setTimeout(){}, clearTimeout(){}, addEventListener(name,fn){ listeners[name] = fn },
      history:{ pushState(a,b,url){ stack.push(url) }, replaceState(a,b,url){ stack[stack.length-1] = url } } }
  }
  t.after(()=>{ delete globalThis.document })
  const snapshot = { entries, accuracy:[], notes:{}, claudeReadings:[], ...extra }
  t.mock.method(globalThis,'fetch',async()=>({ ok:true, json:async()=>snapshot, text:async()=>'<main></main>' }))
  await import('../../app.mjs?'+encodeURIComponent(t.name))
  const page = () => body.innerHTML
  return { stack, page,
    click(action,value=''){ listeners.click({ target:{ closest:()=>({ dataset:{ action, value }, hasAttribute:()=>false }) } }); return page() },
    back(){ stack.pop(); listeners.popstate(); return page() },
    key(key){ listeners.keydown({ key }); return page() } }
}
const conversations = () => [...entry('log a',turn(at(1,9),50),turn(at(1,9,5),60)),...entry('log a',turn(at(1,15),70))]

test('Back returns from a turn to its day, and through every screen',async t=>{
  const { click, back, stack, page } = await mount(t,conversations())
  click('pick',at(1,0))
  assert.equal(stack.at(-1),'/#day/2026-12-01')
  click('expand',0)
  click('turn',0)
  assert.match(click('turn',1),/Turn 2 of 2[\s\S]*<nav class="tabs">/)
  assert.equal(stack.at(-1),`/#turn/log%20a/${at(1,9)}/2`)
  assert.match(back(),/aria-expanded="true">▾ Hide 2/)
  click('summary')
  click('sumpreset','Last 7 days')
  assert.equal(stack.at(-1),'/#summaries/last-7-days')
  click('about')
  back()
  assert.match(page(),/data-value="Last 7 days" aria-pressed="true"/)
  assert.match(back(),/data-value="Overview" aria-pressed="true"/)
  assert.match(back(),/Tue 1 Dec 2026/)
})

test('reload opens the same screen, and an address of a lost turn opens Day',async t=>{
  for (const [hash,text] of [[`#turn/log%20a/${at(1,15)}/1`,/Turn 1 of 1/],['#summaries/this-week',/data-value="This week" aria-pressed="true"/],
    [`#summaries/${at(1,8)}-${at(1,20)}`,/<h2>Custom range<\/h2>/],['#about',/About ConvoTracker/],['#day/2026-12-01',/Tue 1 Dec 2026/],
    ['#turn/gone/1/1',/<h2 class="ch">Conversations/],['#nonsense',/<h2 class="ch">Conversations/]]) {
    await t.test(hash,async t=>assert.match((await mount(t,conversations(),{},hash)).page(),text))
  }
})

test('today has the plain address, so a reload tomorrow shows tomorrow',async t=>{
  const { click, stack } = await mount(t,conversations())
  click('pick',at(1,0))
  click('today')
  assert.equal(stack.at(-1),'/')
})

test('everything clickable is a button or link, and Escape closes popups',async t=>{
  const { click, key, page } = await mount(t,conversations())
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
  const { click } = await mount(t,entries,{ accuracy })
  const day = click('pick',at(1,0))
  assert.equal(day.split('⚠ Check failed').length,2)
  assert.match(day,/A line of the log is damaged/)
  assert.match(day,/1 of 2 conversations have a failed check/)
  assert.doesNotMatch(click('failed'),/data-trace="good"/)
  assert.match(click('failed'),/data-trace="good"/)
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
    const { click } = await mount(t,conversations(),extra)
    assert.match(click('pick',at(1,0)),text)
  })
})

test('one name per token type, and no old words',async t=>{
  const { click } = await mount(t,conversations())
  const all = [click('pick',at(1,0)),click('expand',0),click('turn',0),click('summary'),click('about')].join('').replace(/<[^>]+>/g,' ')
  assert.doesNotMatch(all,/cache read|cached input|cached \/ read|carried context|accumulated context|fresh input|unallocated|disqualified|quota|accuracy test/i)
  for (const name of ['New input','Cache write','Cached context','Output']) assert.ok(all.includes(name),name)
  assert.equal(dayText(at(1,0)),'2026-12-01')
})

test('leaving with Back saves a note, and a redraw keeps keyboard focus',async t=>{
  t.after(()=>{ delete globalThis.CSS })
  const { click, back } = await mount(t,conversations())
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
  const { click, page } = await mount(t,conversations())
  click('evidence')
  click('summary')
  await new Promise(resolve=>setImmediate(resolve))
  assert.match(page(),/class="rank-table"/)
})

test('the whole tab on How it works is the link',async()=>{
  const { BAR_STYLE } = await import('../../how-it-works.mjs')
  assert.match(BAR_STYLE,/#tabs span:has\(a\)\{position:relative\}/)
  assert.match(BAR_STYLE,/#tabs span a::after\{content:"";position:absolute;inset:-1\.5px/)
})
