import { test } from 'node:test'
import assert from 'node:assert/strict'
import { trend } from '../../summary.mjs'
import { entriesFor } from '../../usage.mjs'
import { conversation, start } from '../../conversation.mjs'
import { mount } from './stub.mjs'

// Each screen answers the reader's question: what used my tokens, and what can I do about it?
const at = (day,hour,minute=0) => +new Date(2026,11,day,hour,minute)
const turn = (start,total,extra) => ({ start, end:start+1000, prompt:'p', readings:[],
  calls:[{ time:start, tools:[], usage:{ carried:total-3, write:1, fresh:1, output:1, reasoning:0, total } }], ...extra })
const entry = (id,...turns) => entriesFor({ id, provider:'Claude Code', project:'shop', title:id },turns)
const show = (t,entries,extra,options) => mount(t,{ entries, accuracy:[], ...extra },options)
const range = `#summaries/${at(1,0)}-${at(2,0)}`
const text = page => page.replace(/<[^>]+>/g,' ').replace(/\s+/g,' ')

test('Day names what used the most, largest first, and opens it',async t=>{
  const day = [...entry('late',turn(at(1,20),100)),...entry('small',turn(at(1,15),50)),...entry('mid',turn(at(1,12),250)),...entry('big',turn(at(1,9),600))]
  const { click, page } = await show(t,day,{},{ hash:'#day/2026-12-01' })
  const [top] = page().match(/<section class="day-top">[\s\S]*?<\/section>/)
  assert.deepEqual([...top.matchAll(/title="shop · (\w+)"/g)].map(m=>m[1]),['big','mid','late'])
  assert.match(text(top),/top 3 of 4 conversations · 95% of the day’s tokens/)
  assert.match(text(page()),/50 tokens logged · 5% of the day/)
  assert.match(click('jump',3),/data-action="expand" data-value="3" aria-expanded="true"/)
})

test('Show all ranks every conversation of the day, and another day starts short again',async t=>{
  const day = [...entry('a',turn(at(1,20),100)),...entry('b',turn(at(1,15),50)),...entry('c',turn(at(1,12),250)),...entry('d',turn(at(1,9),600)),...['e','f','g','h'].flatMap((id,i)=>entry(id,turn(at(2,9+i),10)))]
  const { click, page } = await show(t,day,{},{ hash:'#day/2026-12-01' })
  const names = () => [...page().match(/<section class="day-top">[\s\S]*?<\/section>/)[0].matchAll(/title="shop · (\w+)"/g)].map(m=>m[1])
  click('topall')
  assert.deepEqual(names(),['d','c','a','b'])
  click('pick',at(2,9))
  assert.equal(names().length,3)
})

const automatic = (start,total,kind,detail) => turn(start,total,{ prompt:'', startedBy:{ kind, detail } })
test('turns the reader did not type say what started them, on every screen',async t=>{
  const list = entry('auto',turn(at(1,9),100),automatic(at(1,9,5),300,'task_notification','Build <done>'),automatic(at(1,9,10),400,'auto_continuation','limit'),automatic(at(1,9,12),100,'auto_continuation',''),turn(at(1,9,14),100,{ prompt:'' }))
  const { click, page } = await show(t,list,{},{ hash:'#day/2026-12-01' })
  click('expand',0)
  for (const said of ['A background task reported back: Build &lt;done&gt;','Claude Code continued after your usage limit reset','Claude Code started this turn itself','No prompt in the log'])
    assert.ok(page().includes(`<span class="p auto" title="${said}">${said}</span>`),said)
  click('turn',1)
  assert.match(page(),/NO TYPED PROMPT[\s\S]*A background task reported back: Build &lt;done&gt;/)
  assert.match(conversation(list[0],{ ...start(list[0]), all:true }),/">A background task reported back: Build &lt;done&gt;<\/span>/)
})

test('Summaries says what started without a prompt, when it is a real share',async t=>{
  for (const [name,typed,shown] of [['many untyped turns',300,true],['few untyped turns',9000,false]]) await t.test(name,async t=>{
    const list = entry('auto',turn(at(1,9),typed),automatic(at(1,9,5),500,'auto_continuation','limit'),automatic(at(1,9,10),200,'task_notification','x'))
    const { page } = await show(t,list,{},{ hash:range })
    assert.equal(/70% of these tokens are in 2 turns\. Claude Code continued after your usage limit reset: 1 turn, 500\. A background task reported back: 1 turn, 200\./.test(text(page())),shown)
    assert.equal(page().includes('Started without a prompt from you'),shown)
  })
})

test('Day and Summaries say when the logs were read',async t=>{
  for (const hash of ['','#summaries']) await t.test('read at '+(hash || 'day'),async t=>
    assert.match((await show(t,entry('a',turn(at(1,9),50)),{},{ hash })).page(),/data-action="reload"[^>]*>Logs read at \d\d:\d\d · Reload/))
})

test('Day with few conversations needs no top list',async t=>{
  const { page } = await show(t,entry('one',turn(at(1,9),50)),{},{ hash:'#day/2026-12-01' })
  assert.doesNotMatch(page(),/day-top|of the day/)
})

test('previous and next go to the nearest day with conversations',async t=>{
  const { click, page, stack } = await show(t,[...entry('c',turn(at(9,9),50)),...entry('b',turn(at(5,9),50)),...entry('a',turn(at(1,9),50))],{},{ hash:'#day/2026-12-05' })
  const step = name => page().match(new RegExp(`aria-label="${name} day with conversations" (?:data-action="pick" data-value="(\\d+)"|disabled)`))[1]
  assert.deepEqual([step('Previous'),step('Next')],[String(at(1,9)),String(at(9,9))])
  click('pick',step('Previous'))
  assert.equal(stack.at(-1),'/#day/2026-12-01')
  assert.equal(step('Previous'),undefined)
})

test('an empty day and a computer without logs say what to do next',async t=>{
  await t.test('empty day',async t=>assert.match((await show(t,entry('a',turn(at(1,9),50)),{},{ hash:'#day/2026-12-03' })).page(),/No conversations on this day[\s\S]*data-action="checkOwn"/))
  await t.test('no logs',async t=>assert.match((await show(t,[])).page(),/No conversations found on this computer yet[\s\S]*~\/\.claude\/projects/))
})

test('Back from a conversation page returns to its card',async t=>{
  const list = entry('log a',turn(at(1,9),50)), card = `/#day/2026-12-01/log%20a/${at(1,9)}`
  await t.test('leaving keeps the card in the address',async t=>{
    const { click, stack } = await show(t,list,{},{ hash:'#day/2026-12-01' })
    click('leave',0)
    assert.equal(stack.at(-1),card)
  })
  await t.test('arriving scrolls to it',async t=>{
    const asked = []
    const { page } = await show(t,list,{},{ hash:card.slice(1), scrolled:asked })
    assert.match(page(),/id="card-0"/)
    assert.deepEqual(asked,['card-0'])
  })
})

test('rows of one paused session say so and give their sum',async t=>{
  const { page } = await show(t,[...entry('split',turn(at(1,9),300),turn(at(1,12),200)),...entry('whole',turn(at(1,15),500))],{},{ hash:range })
  assert.equal(page().split('one of 2 parts of a paused session: 500 together, 50%').length-1,2)
})

test('advice appears only when long conversations use a real share',async t=>{
  for (const [name,small,shown] of [['large share',100000,true],['small share',3000000,false]]) await t.test(name,async t=>{
    const calls = Array.from({ length:small/100000 },(_,i)=>turn(at(1,9,i),100000))
    const { page } = await show(t,[...entry('long',turn(at(1,15),200000)),...entry('short',...calls)],{},{ hash:range })
    assert.equal(/67% of these tokens are in AI calls/.test(text(page())),shown)
    assert.equal(page().includes('How to use less'),shown)
  })
})

test('a range that ends before it starts says so and changes nothing',async t=>{
  const { click, stack } = await show(t,entry('a',turn(at(1,9),50)),{},{ hash:'#summaries' })
  click('sumcustom')
  const field = { 'sm-fd':{ value:'2026-12-02' }, 'sm-ft':{ value:'08:00' }, 'sm-td':{ value:'2026-12-01' }, 'sm-tt':{ value:'08:00' }, 'sm-err':{} }
  document.getElementById = id => field[id] ?? {}
  click('sumapply')
  assert.equal(field['sm-err'].textContent,'“To” must be later than “From”.')
  assert.equal(stack.at(-1),'/#summaries')
})

test('almost no earlier use by this hour is not an alarm',()=>{
  const none = { claude:[], codex:[] }
  const days = early => [1,2,3].flatMap(d => entry('d'+d,turn(at(d,1),early),turn(at(d,14),1000)))
  const now = [...entry('now',turn(at(4,1),900))], today = { from:at(4,0), to:at(4,2) }
  assert.deepEqual(trend([...now,...days(10)],'Today',today,none),{ early:true })
  assert.equal(trend([...now,...days(100)],'Today',today,none).ratio,9)
})

test('a conversation page shows the prompt of the open turn and links to it',()=>{
  const [e] = entry('log a',turn(at(1,9),100,{ prompt:'small <one>' }),turn(at(1,9,5),900,{ prompt:'fix the "cart"' }))
  const page = conversation(e,start(e))
  assert.match(page,new RegExp(`Turn 2 · 90.0% of the tokens · </b><span title="fix the &quot;cart&quot;">“fix the &quot;cart&quot;”</span><a href="/#turn/log%20a/${at(1,9)}/2">`))
  assert.match(page,/“small &lt;one&gt;”/)
  assert.match(text(page),/the first used 100 tokens, the last 900/)
  assert.match(conversation(...(([x])=>[x,start(x)])(entry('b',turn(at(1,9),100,{ prompt:'' })))),/No prompt in the log/)
})
