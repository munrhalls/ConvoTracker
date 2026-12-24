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

// Usage differs from tokens on purpose: 'cached' has the most tokens and little usage.
const priced = (id,provider,model,time,usage) => entriesFor({ id, provider, project:'shop', title:id },
  [{ start:time, end:time+1000, prompt:'p', readings:[], model, calls:[{ time, tools:[], usage:{ carried:0, write:0, fresh:0, output:0, reasoning:0, ...usage, total:Object.values(usage).reduce((a,b)=>a+b) } }] }])[0]
// By hand, in dollars: 2M × 0.2 = 0.4 · 50k × 20 = 1 · 60k × 1,000 credits = 60 credits = 2.4 · 10k × 20 = 0.2. Together 4.
const both = () => [priced('small','Claude Code','claude-opus-5-6',at(1,20),{ output:10000 }),priced('codex','Codex','gpt-6.3-astra',at(1,15),{ output:60000 }),
  priced('writer','Claude Code','claude-opus-5-6',at(1,12),{ output:50000 }),priced('cached','Claude Code','claude-opus-5-6',at(1,9),{ carried:2000000 })]
const names = page => [...page.matchAll(/<b title="shop · (\w+)"/g)].map(m=>m[1])
const shares = page => [...page.matchAll(/<b class="cv-u">([^<]*)</g)].map(m=>m[1])

test('Day ranks by usage, not tokens, with both tools on one scale',async t=>{
  const { click, page, stack, back } = await show(t,both(),{},{ hash:'#day/2026-12-01' })
  assert.deepEqual([names(page()),shares(page())],[['codex','writer','cached','small'],['60%','25%','10%','5%']])
  assert.match(text(page()),/AI tool Usage Tokens Claude Code 40% 2\.06M Codex 60% 60k Kind of token Usage Tokens Cached context 10% 2M Output 90% 120k/)
  const time = click('order','time')
  assert.deepEqual([names(time),shares(time)],[['small','codex','writer','cached'],['5%','60%','25%','10%']])
  // One tool alone: its own 100%, its own numbers, and no word of the other.
  click('order','')
  const claude = click('tool','claude')
  assert.deepEqual([names(claude),shares(claude)],[['writer','cached','small'],['63%','25%','13%']])
  assert.doesNotMatch(claude,/AI tool<\/th>|both tools/)
  assert.match(text(claude),/2\.06M tokens used/)
  // The address keeps the choice, also on the way back from another screen.
  assert.equal(stack.at(-1),'/#day/2026-12-01?claude')
  click('about')
  assert.deepEqual(names(back()),['writer','cached','small'])
  assert.match(click('leave',2) && stack.at(-1),/^\/#day\/2026-12-01\/writer\/\d+\?claude$/)
})

test('one tool needs no choice, and a tool without use that day says so',async t=>{
  await t.test('one tool',async t=>{
    const { page } = await show(t,both().filter(e=>e.provider==='Codex'),{},{ hash:'#day/2026-12-01?claude' })
    assert.deepEqual([names(page()),page().includes('data-action="tool"')],[['codex'],false])
  })
  await t.test('empty',async t=>{
    const { click, stack } = await show(t,[priced('later','Claude Code','claude-opus-5-6',at(3,9),{ output:9 }),priced('codex','Codex','gpt-6.3-astra',at(1,15),{ output:9 })],{},{ hash:'#day/2026-12-03' })
    assert.match(click('tool','codex'),/No Codex conversations on this day/)
    assert.deepEqual([names(click('newest')),stack.at(-1)],[['codex'],'/#day/2026-12-01?codex'])
  })
})

test('a model without a price has no share, and its tokens are named',async t=>{
  const { page } = await show(t,[priced('review','Codex','codex-<new>',at(1,9),{ output:5000 }),...both()],{},{ hash:'#day/2026-12-01' })
  assert.deepEqual([names(page()).at(-1),shares(page()).at(-1)],['review','no price'])
  assert.deepEqual(shares(page()).slice(0,4),['60%','25%','10%','5%'])
  assert.match(page(),/Not in usage:<\/b> 5k tokens of codex-&lt;new&gt;/)
})

test('a long day shows ten, says what the rest used, and never hides the open one',async t=>{
  const day = Array.from({ length:12 },(_,i)=>priced('c'+i,'Codex','gpt-6.3-astra',at(1,20,59-i),{ output:i<10 ? 1000 : 500 }))
  const { click, page } = await show(t,day,{},{ hash:'#day/2026-12-01' })
  assert.equal(names(page()).length,10)
  assert.match(page(),/Show 2 more · 9% of usage/)
  assert.equal(names(click('moreRows')).length,12)
  await t.test('open',async t=>{
    const { page } = await show(t,day,{},{ hash:`#day/2026-12-01/c11/${at(1,20,48)}` })
    assert.equal(names(page()).length,12)
    assert.match(page(),/<li id="card-11" class="on">/)
  })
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
  await t.test('empty day',async t=>assert.match((await show(t,entry('a',turn(at(1,9),50)),{},{ hash:'#day/2026-12-03' })).page(),/No conversations on this day[\s\S]*data-action="newest"/))
  await t.test('no logs',async t=>assert.match((await show(t,[])).page(),/No conversations found on this computer yet[\s\S]*~\/\.claude\/projects/))
})

test('Back from a conversation page returns to it, open',async t=>{
  const list = entry('log a',turn(at(1,9),50)), card = `/#day/2026-12-01/log%20a/${at(1,9)}`
  await t.test('leaving keeps the card in the address',async t=>{
    const { click, stack } = await show(t,list,{},{ hash:'#day/2026-12-01' })
    click('leave',0)
    assert.equal(stack.at(-1),card)
  })
  await t.test('arriving scrolls to it',async t=>{
    const asked = []
    const { page } = await show(t,list,{},{ hash:card.slice(1), scrolled:asked })
    assert.match(page(),/id="card-0" class="on"/)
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
  assert.match(conversation(...(([x])=>[x,start(x)])(entry('b',turn(at(1,9),100,{ prompt:'' })))),/no typed prompt in the log/)
})
