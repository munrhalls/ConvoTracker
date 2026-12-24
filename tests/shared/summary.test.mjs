import { test } from 'node:test'
import assert from 'node:assert/strict'
import { dayStats, failedChecks, presets, rankConversations, resolveWindow, summarize } from '../../summary.mjs'
import { entriesFor, sum } from '../../usage.mjs'

// Two clock changes a year: days of 23 and 25 hours.
process.env.TZ = 'Europe/Warsaw'

const usage = total => ({ carried:total-3, write:1, fresh:1, output:1, reasoning:0, total })

const turn = (start,total,extra) => ({ start, end:start+1000, prompt:'p', calls:[{ time:start, tools:[], usage:usage(total) }], readings:[], ...extra })

const entry = (id,...turns) => entriesFor({ id, provider:'Claude Code', project:'shop', title:id },turns)

const at = (day,hour,minute=0) => +new Date(2026,11,day,hour,minute)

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
    const s = summarize(entries,{from,to})
    assert.equal(s.usage.total,24)
    const d = dayStats(entries,from+12345)
    assert.equal(d.usage.total,24)
    assert.deepEqual(d.usage,s.usage)
    assert.equal(d.active,61000)
    assert.equal(d.count,1)
    assert.deepEqual(d.cards.map(c=>c.usage.total),[11,13])
    assert.equal(d.cards[0].entry,entries[0])
    assert.equal(d.cards[0].turns[0],entries[0].turns[1])
    assert.deepEqual([s.count,s.active],[1,61000])
    assert.equal(sum(rankConversations(entries,{from,to})).total,24)
  })
}

test('the ranking counts only turns in the period and adds up to its total',()=>{
  const night = entry('night',turn(at(21,23,59),1000),turn(at(22,0,1),50))
  const entries = [...night,...entry('day',turn(at(22,9),70)),...entry('two',turn(at(22,8),30),turn(at(22,11),40))]
  const range = { from:at(22,0), to:at(23,0) }
  const list = rankConversations(entries,range)
  // The same log resumed after a pause is another conversation.
  assert.deepEqual(list.map(r=>[r.entry.id,r.usage.total]),[['day',70],['night',50],['two',40],['two',30]])
  assert.equal(sum(list).total,summarize(entries,range).usage.total)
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

test('each preset starts and ends where its name says',()=>{
  const now = +new Date(2026,11,20,15,30), day = (month,date) => +new Date(2026,month,date)
  const expected = { 'Today':[day(11,20)], 'Last 2 days':[day(11,19)], 'Last 7 days':[day(11,14)], 'This week':[day(11,14)],
    'This month':[day(11,1)], 'Last month':[day(10,1),day(11,1)], 'Last 6 months':[day(5,20)] }
  assert.deepEqual(presets,Object.keys(expected))
  for (const [name,[from,to = now+1]] of Object.entries(expected)) assert.deepEqual(resolveWindow(name,[],now),{ from, to },name)
})

test('a summary counts conversations, time and tokens inside its range only',()=>{
  const claude = entry('c',turn(at(1,10),100),turn(at(1,10,5),100))
  const codex = entriesFor({ id:'x', provider:'Codex' },[turn(at(1,11),300),turn(at(2,11),999)])
  const s = summarize([...claude,...codex],{ from:at(1,0), to:at(2,0) })
  // Two conversations: 5 minutes and a second, and one second. 100 + 100 + 300 tokens.
  assert.deepEqual([s.count,s.active,s.usage.total],[2,302000,500])
})

