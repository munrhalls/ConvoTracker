import { test } from 'node:test'
import assert from 'node:assert/strict'
import { entriesFor } from '../../usage.mjs'
import { ask, at, both, mount, names, priced, shares, text } from './stub.mjs'

// Summaries answers: what used up my limit in this period, and what can I do about it?
// Prices per million, in dollars, from the official lists (see ../usage-by-hand.mjs):
// Opus 5.6 output 20, cached 0.2 · Sonnet 5.6 output 10 · Haiku 4.5 output 5 · GPT-6.2 Sol output 10, cached 0.1.
const OPUS = 'claude-opus-5-6', SONNET = 'claude-sonnet-5-6', SOL = 'gpt-6.2-sol', DAY = 86400000
const show = (t,entries,hash,extra) => mount(t,{ entries, accuracy:[], ...extra },{ hash:hash.replace(/^\//,'') })
const range = (from,to) => `/app#summaries/${from}-${to}`, first = range(at(1,0),at(2,0))
const table = (page,head) => text(page.match(new RegExp(`<table class="est"><tr><th>${head}</th>.*?</table>`,'s'))?.[0] ?? '').trim()
const all = (page,pattern) => [...page.matchAll(pattern)].map(m=>text(m[0]).trim())

test('one day on Summaries equals Day, for both tools and for each',async t=>{
  const { open } = await show(t,[priced('review','Codex','codex-<new>',at(1,8),{ output:5000 }),...both()],'/')
  const read = page => ({ names:names(page), shares:shares(page), tokens:all(page,/<span class="cv-t" title.*?<\/span>/g), tool:table(page,'AI tool'), kind:table(page,'Kind of token'),
    left:all(page,/<p><b>Not in usage.*?<\/p>/g), numbers:all(page,/<div class="nums">.*?<\/span><\/div><\/div>/gs) })
  // By hand, of 4 dollars: 2.4, 1, 0.4 and 0.2. Claude Code alone: 1, 0.4 and 0.2 of 1.6.
  for (const [tool,order,parts] of [['',['codex','writer','cached','small','review'],['60%','25%','10%','5%','no price']],
    ['?claude',['writer','cached','small'],['63%','25%','13%']],['?codex',['codex','review'],['100%','no price']]]) {
    const day = read(open('/app#day/2026-12-01'+tool)), summary = read(open(first+tool))
    assert.deepEqual([summary.names,summary.shares],[order,parts])
    assert.deepEqual(summary,day)
    assert.equal(summary.left.length,tool==='?claude' ? 0 : 1)
    assert.equal(summary.tool==='',tool!=='')
    assert.equal(summary.numbers.length,1)
  }
})

// Output only, except 'delta': 200k × 20 = 4 · 200k × 10 = 2 · 150k × 10 = 1.5 · 5M × 0.2 = 1 · 80k × 10 = 0.8 · 50k × 10 = 0.5 · 40k × 5 = 0.2. Together 10 dollars.
const projects = () => [priced('a','Claude Code',OPUS,at(1,9),{ output:200000 },'alpha'),priced('b','Claude Code',SONNET,at(1,10),{ output:200000 },'beta'),priced('c','Codex',SOL,at(1,11),{ output:150000 },'gamma'),
  priced('d','Claude Code',OPUS,at(1,12),{ carried:5000000 },'delta'),priced('e','Claude Code',SONNET,at(1,13),{ output:80000 },'epsilon'),priced('f','Codex',SOL,at(1,14),{ output:50000 },'zeta'),
  priced('g','Claude Code','claude-haiku-4-5',at(1,15),{ output:40000 },'eta'),priced('h','Codex','codex-new',at(1,16),{ output:5000 },'alpha')]

test('the tables add up by project, tool, model and kind of token',async t=>{
  const { page } = await show(t,projects(),first)
  // Top five, then the rest: 0.5 + 0.2 = 0.7. The model without a price adds tokens, never usage.
  assert.equal(table(page(),'Project'),'Project Usage Tokens alpha 40% 205k beta 20% 200k gamma 15% 150k delta 10% 5M epsilon 8% 80k Other projects (2) 7% 90k')
  // 4 + 2 + 1 + 0.8 + 0.2 = 8 and 1.5 + 0.5 = 2.
  assert.equal(table(page(),'AI tool'),'AI tool Usage Tokens Claude Code 80% 5.52M Codex 20% 205k')
  // Opus 4 + 1, Sonnet 2 + 0.8, Sol 1.5 + 0.5.
  assert.equal(table(page(),'Model'),'Model Usage Tokens claude-opus-5-6 50% 5.2M claude-sonnet-5-6 28% 280k gpt-6.2-sol 20% 200k claude-haiku-4-5 2% 40k codex-new no price 5k')
  assert.equal(table(page(),'Kind of token'),'Kind of token Usage Tokens Cached context 10% 5M Output 90% 725k')
  assert.match(page(),/A smaller model has a lower price for the same tokens\. See the prices: <a href="\/how-it-works\/claude#usage">Claude Code<\/a> · <a href="\/how-it-works#usage">Codex<\/a>/)
  // Only tools and kinds of token have a color with a meaning.
  assert.deepEqual([page().match(/<th>Project.*?<\/table>/s)[0].includes('<i'),page().match(/<th>Model.*?<\/table>/s)[0].includes('<i')],[false,false])
})

test('a table with one row is left out, and a missing project has a plain name',async t=>{
  await t.test('one of each',async t=>{
    const { page } = await show(t,both().filter(e=>e.provider==='Claude Code'),first)
    assert.deepEqual(['Project','AI tool','Model'].map(head=>table(page(),head)),['','',''])
    assert.doesNotMatch(page(),/A smaller model/)
  })
  await t.test('no project',async t=>{
    const { page } = await show(t,[priced('a','Claude Code',OPUS,at(1,9),{ output:30 }),priced('b','Claude Code',OPUS,at(1,10),{ output:10 },null)],first)
    assert.equal(table(page(),'Project'),'Project Usage Tokens shop 75% 30 No project name 25% 10')
  })
})

test('a turn after midnight belongs to the next day',async t=>{
  const night = entriesFor({ id:'night', provider:'Claude Code', project:'shop', title:'night' },[ask(at(1,23,59),OPUS,{ output:9000 }),ask(at(2,0),OPUS,{ output:1000 })])
  const { page, open } = await show(t,[...night,priced('day','Claude Code',OPUS,at(2,9),{ output:3000 })],range(at(2,0),at(3,0)))
  // Of 4,000 output tokens: 3,000 and 1,000.
  assert.deepEqual([names(page()),shares(page())],[['day','night'],['75%','25%']])
  assert.match(text(page()),/Wed 2 Dec · Claude Code · 1 of 2 turns in this period/)
  assert.match(page(),new RegExp(`href="/conversations/night/${at(1,23,59)}"`))
  assert.match(text(open(first)),/Tue 1 Dec · Claude Code · 1 of 2 turns in this period 100% 9k/)
})

test('parts of a paused session say what they used together',async t=>{
  // Three times 20k × 20 = 0.4 is 1.2. The other: 390k × 20 + 5M × 0.2 = 8.8. So 12%, where tokens would say 1%.
  const split = entriesFor({ id:'split', provider:'Claude Code', project:'shop', title:'split' },[9,11,13].map(h=>ask(at(1,h),OPUS,{ output:20000 })))
  const { page, open } = await show(t,[...split,priced('whole','Claude Code',OPUS,at(1,15),{ output:390000, carried:5000000 })],first)
  assert.equal(page().split(' · one of 3 parts of a paused session: 12% together</small>').length-1,3)
  // Only the parts inside the period count: 0.8 of 0.8.
  assert.equal(open(range(at(1,0),at(1,12))).split('one of 2 parts of a paused session: 100% together').length-1,2)
})

test('advice counts only what long calls re-read, for each tool, from 10% of its usage',async t=>{
  const lines = page => all(page,/<p class="advice">.*?<\/p>/g).flatMap(line=>[...line.matchAll(/(\d+%) of your (Claude Code|Codex) usage/g)].map(m=>[m[2],m[1]]))
  for (const [name,entries,expected] of [
    // 200k × 0.2 = 0.04 re-read, 17,900 × 20 = 0.358 written: 0.04 of 0.398 is 10.05%. With 18,500 it is 9.8%.
    ['at the limit',[priced('a','Claude Code',OPUS,at(1,9),{ carried:200000, output:17900 })],[['Claude Code','10%']]],
    ['below it',[priced('a','Claude Code',OPUS,at(1,9),{ carried:200000, output:18500 })],[]],
    // 150k is not over 150k. One token more is.
    ['at the border',[priced('a','Claude Code',OPUS,at(1,9),{ carried:150000 })],[]],
    ['over the border',[priced('a','Claude Code',OPUS,at(1,9),{ carried:150001 })],[['Claude Code','100%']]],
    // Each tool against its own usage. Codex: 300k × 0.1 = 0.03 of 0.06. Claude Code: 0.04 of 0.04 + 6,000 × 20 = 0.16.
    ['both tools',[priced('a','Claude Code',OPUS,at(1,9),{ carried:200000, output:6000 }),priced('b','Codex',SOL,at(1,10),{ carried:300000, output:3000 })],[['Claude Code','25%'],['Codex','50%']]]
  ]) await t.test(name,async t=>assert.deepEqual(lines((await show(t,entries,first)).page()),expected))
})

test('a weekly limit links to what used it since the window began',async t=>{
  const now = Date.now(), reset = now+2*DAY, begin = reset-7*DAY
  const codex = priced('codex','Codex',SOL,now-DAY,{ output:10 })
  codex.turns[0].readings.push({ time:now-DAY, primary:{ used:1, reset:now+3600000 }, secondary:{ used:50, reset:reset+DAY } })
  const entries = [codex,priced('inside','Claude Code',OPUS,begin,{ output:10 }),priced('before','Claude Code',OPUS,begin-1,{ output:10 })]
  const links = page => [...page.matchAll(/href="(\/app#summaries\/(\d+)-(\d+)\?(\w+))">See what used it/g)].map(m=>m.slice(1))
  const { page, open } = await show(t,entries,'#summaries',{ claudeReadings:[{ session:'s', time:now-1000, primary:{ used:9, reset:now+3600000 }, secondary:{ used:40, reset } }] })
  const [claude,other,...more] = links(page())
  assert.deepEqual([claude[1],claude[3],other[1],other[3],more.length],[String(begin),'claude',String(begin+DAY),'codex',0])
  assert.ok(Number(claude[2])>=now && Number(claude[2])<=Date.now()+1)
  const window = open(claude[0])
  assert.deepEqual(names(window),['inside'])
  assert.match(window,/data-action="tool" data-value="claude" aria-pressed="true"/)
  assert.equal(links(window).length,1)
  assert.equal(links(open('/')).length,0)
  // A window that has ended is not a current limit.
  await t.test('ended',async t=>assert.deepEqual(links((await show(t,entries.slice(1),'#summaries',{ claudeReadings:[{ session:'s', time:1, secondary:{ used:40, reset:now-1 } }] })).page()),[]))
})

test('a period from before the first log says when the logs start',async t=>{
  const { page, open } = await show(t,[priced('new','Codex',SOL,at(5,9),{ output:10 }),priced('old','Claude Code',OPUS,at(1,9),{ output:10 })],range(at(-7,0),at(6,0)))
  assert.match(text(page()),/Mon 23 Nov 2026 00:00 – Sat 5 Dec 2026 23:59 · your logs start 1 Dec 2026/)
  assert.match(text(open(range(at(1,0),at(6,0))+'?codex')),/your Codex logs start 5 Dec 2026/)
  // The hours before the first conversation of that day are not missing logs.
  assert.doesNotMatch(text(open(range(at(1,0),at(6,0)))),/logs start/)
})

test('an empty period says so, without zeros or tables',async t=>{
  const { page, open, click } = await show(t,both(),range(at(3,0),at(4,0)))
  for (const [html,words] of [[page(),'No conversations in this period.'],[open(range(at(3,0),at(4,0))+'?codex'),'No Codex conversations in this period.']]) {
    assert.ok(text(html).includes(words))
    assert.doesNotMatch(html,/<table|class="nums"|class="day-list"|NaN|Infinity/)
  }
  assert.deepEqual(names(click('newest')),['codex'])
})

test('the address keeps period and tool, also between Day and Summaries',async t=>{
  const { page, open, click, back, stack } = await show(t,both(),'#summaries')
  const on = html => [...html.matchAll(/data-value="([^"]*)" aria-pressed="true"/g)].map(m=>m[1])
  assert.deepEqual(on(page()),['','Last 7 days'])
  for (const [name,slug] of [['Today','today'],['Last 2 days','last-2-days'],['Last 7 days','last-7-days'],['This week','this-week'],['This month','this-month'],['Last month','last-month'],['Last 6 months','last-6-months']]) {
    assert.deepEqual(on(click('sumpreset',name)),['',name])
    assert.equal(stack.at(-1),'/app#summaries/'+slug)
    assert.deepEqual(on(open(`/app#summaries/${slug}?codex`)),['codex',name])
    open('/app#summaries')
  }
  click('sumpreset','This month')
  click('tool','claude')
  assert.equal(stack.at(-1),'/app#summaries/this-month?claude')
  assert.deepEqual(on(click('day')).slice(0,1),['claude'])
  assert.equal(stack.at(-1),'/app#today?claude')
  click('tool','codex')
  assert.deepEqual(on(click('summary')),['codex','This month'])
  assert.deepEqual(on(click('sumpreset','Last month')),['codex','Last month'])
  assert.deepEqual(on(back()),['codex','This month'])
  // About counts both tools together, so its button opens both.
  click('about')
  assert.deepEqual(on(click('sumpreset','Last 7 days')),['','Last 7 days'])
  click('tool','claude')
  click('sumquick',6)
  assert.match(stack.at(-1),/^\/app#summaries\/\d+-\d+\?claude$/)
})

test('ten rows first, then twenty more, and a new choice starts again',async t=>{
  const list = Array.from({ length:35 },(_,i)=>priced('c'+i,'Claude Code',OPUS,at(1,9,i),{ output:100 }))
  const { page, click } = await show(t,[...list,priced('x','Codex','none',at(1,8),{ output:1 })],first)
  // 25 of the 35 equal ones are left, and one without a price: 25/35 = 71%.
  assert.deepEqual([names(page()).length,/Show 20 more of 26 left · 71% of usage/.test(page())],[10,true])
  assert.deepEqual([names(click('moreRows')).length,/Show 6 more · 14% of usage/.test(page())],[30,true])
  assert.deepEqual([names(click('moreRows')).length,page().includes('class="show-all"')],[36,false])
  assert.equal(names(click('tool','claude')).length,10)
})

test('a failed check is marked in the list, as on Day',async t=>{
  const entries = [priced('bad','Claude Code',OPUS,at(1,9),{ output:20 }),priced('good','Claude Code',OPUS,at(1,10),{ output:10 })]
  const accuracy = entries.map((e,i)=>({ provider:e.provider, id:e.id, turns:[{ entryIndex:i, index:0, issues:[] }], issues:i ? [] : [{ rule:'invalid-json', line:3, grade:'Disqualified' }] }))
  const { page } = await show(t,entries,first,{ accuracy })
  assert.deepEqual(all(page(),/<a class="cv".*?<\/a>/gs).map(row=>row.includes('⚠ check failed')),[true,false])
  assert.doesNotMatch(page(),/numbers checked/)
})

test('the numbers of a period count its own turns, and nothing is hidden for having no tokens',async t=>{
  const tools = n => Array.from({ length:n },()=>({ name:'Bash', argument:'' })), work = (time,n) => { const turn = ask(time,OPUS,{ output:10 }); turn.calls[0].tools = tools(n); return turn }
  // Inside: 3 + 4 tool calls. The turn a minute before the period has 9. A turn without any AI call is still a turn.
  const entries = [...entriesFor({ id:'a', provider:'Claude Code', project:'shop', title:'a' },[work(at(1,23,59),9),work(at(2,0),3)]),...entriesFor({ id:'b', provider:'Claude Code', project:'shop', title:'b' },[work(at(2,9),4)]),
    ...entriesFor({ id:'none', provider:'Claude Code', project:'shop', title:'none' },[{ start:at(2,12), end:at(2,12)+1000, prompt:'p', readings:[], calls:[] }])]
  entries[1].turns[0].continued = true
  const { page } = await show(t,entries,range(at(2,0),at(3,0)))
  // b and none started inside. b goes on from another turn, so it is not a new one: 2 turns.
  assert.match(text(page()),/2 conversations started 2 s conversation time 20 tokens used 7 AI tool calls 2 conversation turns/)
  assert.deepEqual(names(page()).sort(),['a','b','none'])
})

test('show more after midnight keeps the period on the page',async t=>{
  const now = Date.now(), midnight = new Date(now).setHours(0,0,0,0)
  const { page, click } = await show(t,Array.from({ length:12 },(_,i)=>priced('c'+i,'Claude Code',OPUS,midnight,{ output:100-i })),'/app#summaries/today')
  assert.equal(names(page()).length,10)
  t.mock.method(Date,'now',()=>now+DAY)
  assert.equal(names(click('moreRows')).length,12)
})

test('only models without a price: no share is made up',async t=>{
  const { page } = await show(t,Array.from({ length:13 },(_,i)=>priced('c'+i,'Codex','none',at(1,9,i),{ output:10 })),first)
  assert.match(page(),/>Show 3 more<\/button>/)
})

test('Summaries does not change the place on Day',async t=>{
  const { click, back } = await show(t,both(),'/app#day/2026-12-01')
  const column = document.querySelector('.col')
  column.scrollTop = 300
  click('summary')
  assert.equal(column.scrollTop,0)
  back()
  assert.equal(column.scrollTop,300)
})
