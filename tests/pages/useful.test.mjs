import { test } from 'node:test'
import assert from 'node:assert/strict'
import { entriesFor } from '../../usage.mjs'
import { conversation, read } from '../../conversation.mjs'
import { at, both, mount, names, priced, shares, text } from './stub.mjs'

// Each screen answers the reader's question: what used my tokens, and what can I do about it?
const turn = (start,total,extra) => ({ start, end:start+1000, prompt:'p', readings:[],
  calls:[{ time:start, tools:[], usage:{ carried:total-3, write:1, fresh:1, output:1, reasoning:0, total } }], ...extra })
const entry = (id,...turns) => entriesFor({ id, provider:'Claude Code', project:'shop', title:id },turns)
const show = (t,entries,extra,options) => mount(t,{ entries, accuracy:[], ...extra },options)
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
  assert.equal(stack.at(-1),'/app#day/2026-12-01?claude')
  click('about')
  assert.deepEqual(names(back()),['writer','cached','small'])
  assert.match(click('leave',2) && stack.at(-1),/^\/app#day\/2026-12-01\/writer\/\d+\?claude$/)
})

test('one tool needs no choice, and a tool without use that day says so',async t=>{
  await t.test('one tool',async t=>{
    const { page } = await show(t,both().filter(e=>e.provider==='Codex'),{},{ hash:'#day/2026-12-01?claude' })
    assert.deepEqual([names(page()),page().includes('data-action="tool"')],[['codex'],false])
  })
  await t.test('empty',async t=>{
    const { click, stack } = await show(t,[priced('later','Claude Code','claude-opus-5-6',at(3,9),{ output:9 }),priced('codex','Codex','gpt-6.3-astra',at(1,15),{ output:9 })],{},{ hash:'#day/2026-12-03' })
    assert.match(click('tool','codex'),/No Codex conversations on this day/)
    assert.deepEqual([names(click('newest')),stack.at(-1)],[['codex'],'/app#day/2026-12-01?codex'])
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
  assert.equal(stack.at(-1),'/app#day/2026-12-01')
  assert.equal(step('Previous'),undefined)
})

test('an empty day and a computer without logs say what to do next',async t=>{
  await t.test('empty day',async t=>assert.match((await show(t,entry('a',turn(at(1,9),50)),{},{ hash:'#day/2026-12-03' })).page(),/No conversations on this day[\s\S]*data-action="newest"/))
  await t.test('no logs',async t=>assert.match((await show(t,[])).page(),/No conversations found on this computer yet[\s\S]*~\/\.claude\/projects/))
})

test('Back from a conversation page returns to it, open',async t=>{
  const list = entry('log a',turn(at(1,9),50)), card = `/app#day/2026-12-01/log%20a/${at(1,9)}`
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

test('a range that ends before it starts says so and changes nothing',async t=>{
  const { click, stack } = await show(t,entry('a',turn(at(1,9),50)),{},{ hash:'#summaries' })
  click('sumcustom')
  const field = { 'sm-fd':{ value:'2026-12-02' }, 'sm-ft':{ value:'08:00' }, 'sm-td':{ value:'2026-12-01' }, 'sm-tt':{ value:'08:00' }, 'sm-err':{} }
  document.getElementById = id => field[id] ?? {}
  click('sumapply')
  assert.equal(field['sm-err'].textContent,'“To” must be later than “From”.')
  assert.equal(stack.at(-1),'/app#summaries')
})

test('a conversation page shows the prompt of the open turn and links to it',()=>{
  const list = entry('log a',turn(at(1,9),100,{ prompt:'small <one>' }),turn(at(1,9,5),900,{ prompt:'fix the "cart"' })), [e] = list
  const page = conversation(e,read('?turn=2',e))
  assert.ok(page.includes(`<b>Turn 2</b><q title="fix the &quot;cart&quot;">“fix the &quot;cart&quot;”</q><a data-ctl="openturn" href="/app#turn/log%20a/${at(1,9)}/2">`))
  assert.match(conversation(e,read('?turn=1',e)),/“small &lt;one&gt;”/)
  const [silent] = entry('b',turn(at(1,9),100,{ prompt:'' }))
  assert.match(conversation(silent,read('',silent)),/No typed prompt in the log/)
})
