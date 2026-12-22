import { test } from 'node:test'
import assert from 'node:assert/strict'
import { dayStats, failedChecks, presets, rankConversations, resolveWindow, summarize, trend } from '../../summary.mjs'
import { entriesFor, sum } from '../../usage.mjs'

// Two clock changes a year: days of 23 and 25 hours.
process.env.TZ = 'Europe/Warsaw'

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

function midnight(from,to) {
  return entriesFor({provider:'Codex',id:'night'}, [from-60000,from,to-60000,to].map((start,i) => {
    const total = [7,11,13,17][i]
    const usage = {fresh:total,carried:0,write:0,output:0,reasoning:0,total}
    return {start,end:start+1000,readings:[],prompt:'prompt '+i,calls:[{usage,tools:[]}]}
  }))
}

for (const [month,date,hours] of [[0,2,24],[2,29,23],[9,25,25]]) {
  test('Day and Summary conserve turn starts across '+hours+' hours', () => {
    const from = +new Date(2026,month,date), to = +new Date(2026,month,date+1)
    assert.equal(to-from,hours*3600000)
    const entries = midnight(from,to)
    const s = summarize(entries,{from,to},none)
    assert.equal(s.usage.total,24)
    const d = dayStats(entries,from+12345)
    assert.equal(d.usage.total,24)
    assert.deepEqual(d.usage,s.usage)
    assert.equal(d.active,61000)
    assert.equal(d.count,1)
    assert.deepEqual(d.cards.map(c=>c.usage.total),[11,13])
    assert.equal(d.cards[0].entry,entries[0])
    assert.equal(d.cards[0].turns[0],entries[0].turns[1])
    assert.equal(s.providers[0].total,24)
    assert.equal(s.traces[0].usage.total,24)
    assert.equal(s.buckets.reduce((n,b)=>n+b.total,0),24)
    assert.equal(s.parts.reduce((n,p)=>n+p[3],0),24)
  })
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

test('there is no comparison without earlier data',()=>{
  assert.equal(trend([],'Today',resolveWindow('Today',[],at(20,15)),none),null)
})

test('each preset starts and ends where its name says',()=>{
  const now = +new Date(2026,11,20,15,30), day = (month,date) => +new Date(2026,month,date)
  const expected = { 'Today':[day(11,20)], 'Last 2 days':[day(11,19)], 'Last 7 days':[day(11,14)], 'This week':[day(11,14)],
    'Last month':[day(10,1),day(11,1)], 'Last 6 months':[day(5,20)] }
  assert.deepEqual(presets,Object.keys(expected))
  for (const [name,[from,to = now+1]] of Object.entries(expected)) assert.deepEqual(resolveWindow(name,[],now),{ from, to },name)
  // The span before is just as long and ends where the period begins.
  const entries = [...entry('old',turn(at(12,15),10)),...entry('before',turn(at(13,12),30)),...entry('older',turn(at(3,12),500)),...entry('now',turn(at(20,9),60))]
  const { from } = resolveWindow('Last 7 days',entries,now)
  assert.equal(trend(entries,'Last 7 days',{ from, to:now+1 },none).avg,40)
  assert.equal(trend(entries,'Last 2 days',{ from:at(20,0), to:at(21,0) },none),null)
})

test('a summary counts turns, tools, limits and providers inside its range only',()=>{
  const tools = n => ({ calls:[{ time:0, tools:Array(n).fill({}), usage:usage(100) }] })
  const claude = entry('c',turn(at(1,10),0,tools(4)),turn(at(1,10,5),0,tools(1)))
  const codex = entriesFor({ id:'x', provider:'Codex' },[turn(at(1,11),300,{}),turn(at(2,11),999,{})])
  const readings = { claude:[{ time:at(1,10), primary:{ used:40 } },{ time:at(1,11), primary:{ used:9 } },{ time:at(2,1), primary:{ used:99 } }], codex:[] }
  const s = summarize([...claude,...codex],{ from:at(1,0), to:at(2,0) },readings)
  assert.deepEqual([s.count,s.tools,s.turns.length,s.usage.total,s.active],[2,5,3,500,at(1,10,5)-at(1,10)+2000])
  assert.deepEqual(s.providers,[{ color:'claude', peaks:{ primary:40 }, total:200 },{ color:'codex', peaks:{}, total:300 }])
  assert.deepEqual(s.traces.map(r=>r.usage.total),[300,200])
  assert.deepEqual(s.turns.map(r=>r.usage.total),[300,100,100])
  assert.deepEqual(s.buckets.filter(b=>b.total).map(b=>[b.from,b.claude,b.codex]),[[at(1,10),200,0],[at(1,11),0,300]])
})

test('chart bars are ten minutes, an hour or a day long',()=>{
  const hour = 3600000, from = at(1,0)
  for (const [span,unit,bars] of [[3*hour-1,'10 minutes',18],[3*hour,'hour',3],[48*hour,'hour',48],[48*hour+1,'day',3]]) {
    const s = summarize([],{ from, to:from+span },none)
    assert.deepEqual([s.unit,s.buckets.length],[unit,bars])
  }
})
