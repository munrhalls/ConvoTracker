import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { entriesFor, sum } from '../../usage.mjs'
import { biggest, boxes, conversation, find, open, percent, start } from '../../conversation.mjs'
import { conversationShell } from '../../conversation-shell.mjs'

const read = path => readFileSync(new URL('../'+path,import.meta.url),'utf8')

// 36 calls recorded from one real Codex conversation. Its tool calls are not in the fixture.
const calls = JSON.parse(read('fixtures/example-calls.json')).calls
const at = new Date(2026,11,22,14,5).getTime()
const recorded = Array.from({length:7},(_,i)=>({ start:at+i*60000, end:at+(i===6 ? 36 : i+1)*60000, model:'gpt-6.3-astra',
  calls:calls.filter(c=>c.turn===i+1).map(({usage:[input,carried,write,output,reasoning,total]})=>
    ({ tools:[], usage:{carried,write,fresh:input-carried-write,output,reasoning,total} })) }))
const [example] = entriesFor({id:'example',provider:'Codex',project:'work',title:'Example conversation'},recorded)

const call = total => ({ tools:[], usage:{carried:total-3,write:1,fresh:1,output:1,reasoning:0,total} })
const made = (...turns) => entriesFor({id:'made',provider:'Codex',title:'<Made>'},turns.map((list,i)=>({start:at+i,end:at+i+1,calls:list.map(call)})))[0]
const large = made(...Array.from({length:53},(_,i)=>Array.from({length:i===30 ? 40 : 1+i%4},(_,j)=>10000+((i*7919+j*104729)%90000))))
const press = (entry,state,box,kind='turn') => open(entry,state,{open:kind,from:String(box.from),to:String(box.to)})

test('the recorded conversation shows the counts Codex wrote, turn by turn and in the open call',()=>{
  const page = conversation(example,start(example)), fmt = n => n.toLocaleString('en-US')
  const text = page.replace(/<[^>]+>/g,' ').replace(/\s+/g,' ')
  assert.match(text,/ 7 turns · 36 AI calls · 1,015,461 tokens /)
  let before = Array(6).fill(0)
  for (let turn=1; turn<=7; turn++) {
    // Codex's own running total after the turn. The difference is the turn.
    const total = calls.findLast(c=>c.turn===turn).codexRunningTotal
    const [input,cached,write,output,,all] = total.map((n,i)=>n-before[i])
    before = total
    const row = text.split('Conversation turn '+turn+' ')[1]
    assert.ok(row.startsWith(`${fmt(all)} tokens · ${calls.filter(c=>c.turn===turn).length} AI call`),row.slice(0,60))
    for (const [name,n] of [['Cached context',cached],['Cache write',write],['New input',input-cached-write],['Output',output]])
      assert.match(row,new RegExp(`${name} ${fmt(n)} [&\\w;.]+% of turn`))
    assert.ok(row.includes(`After turn ${turn}: ${fmt(total[5])} tokens so far, ${fmt(total[1])} of them cached context`))
  }
  // The biggest call of the biggest turn is open: 38,370 in, 30,780 of it cached, 1,013 out.
  assert.match(text,/AI call 12 39,383 tokens · 3\.9% of conversation/)
  assert.match(text,/Cached context 30,780 · 78\.2% Cache write 0 · 0\.0% New input 7,590 · 19\.3% Output 1,013 · 2\.6%/)
})

test('every box adds up at every step, and every turn and call can be opened',()=>{
  const seen = new Set(), seenCalls = new Set()
  function walk(items,state,kind,opened,depth=0) {
    assert.ok(depth<20)
    const list = boxes(items,state[kind],state[kind+'s'])
    assert.equal(list[0].from,0)
    assert.equal(list.at(-1).to,items.length-1)
    list.forEach((box,i)=>{
      if (i) assert.equal(box.from,list[i-1].to+1)
      assert.equal(box.total,sum(items.slice(box.from,box.to+1)).total)
    })
    assert.ok(list.reduce((n,box)=>n+box.min,0)<=860)
    assert.ok(list.some(box=>box.from===state[kind] && box.to===state[kind]))
    const range = state[kind+'s'] ?? [0,items.length-1]
    for (const box of list) {
      if (box.from===box.to) opened.add(press(large,state,box,kind)[kind])
      else if (box.from>=range[0] && box.to<=range[1]) walk(items,press(large,state,box,kind),kind,opened,depth+1)
    }
  }
  const state = start(large)
  walk(large.turns,state,'turn',seen)
  walk(large.turns[state.turn].calls,state,'call',seenCalls)
  assert.equal(seen.size,53)
  assert.equal(seenCalls.size,large.turns[state.turn].calls.length)
})

test('opening another turn shows that turn and its biggest call',()=>{
  const state = press(example,start(example),{from:4,to:4})
  const page = conversation(example,state), turn = example.turns[4]
  assert.equal(state.call,biggest(turn.calls))
  assert.match(page,/Turn 5<small>255,148 tokens · 6 AI calls/)
  assert.ok(page.includes(`AI call ${state.call+1}<small>${turn.calls[state.call].usage.total.toLocaleString('en-US')} tokens`))
  assert.equal(page.match(/aria-pressed="true"/g).length,2)
})

test('long conversations show 8 turns, then all',()=>{
  const first = conversation(large,start(large))
  assert.equal(first.match(/class="turn"/g).length,8)
  assert.match(first,/Show 45 more turns/)
  const all = conversation(large,open(large,start(large),{open:'more'}))
  assert.equal(all.match(/class="turn"/g).length,53)
  assert.ok(all.includes(`After turn 53: <b>${large.usage.total.toLocaleString('en-US')}</b>`))
})

test('id and start together choose the conversation',()=>{
  const list = [{id:'a',start:1},{id:'a',start:2},{id:'b c',start:1}]
  assert.equal(find(list,'/conversations/a/2'),list[1])
  assert.equal(find(list,'/conversations/b%20c/1'),list[2])
  for (const path of ['/conversations/a/3','/conversations/c/1','/conversations/a','/']) assert.equal(find(list,path),undefined)
})

test('missing calls, several models, midnight, failed checks and markup in titles stay truthful',()=>{
  const none = made([])
  assert.match(conversation(none,start(none)),/no AI calls for this conversation/)
  const gap = made([50],[])
  const page = conversation(gap,press(gap,start(gap),{from:1,to:1}))
  assert.match(page,/Turn 2<small>0 tokens · 0 AI calls[\s\S]*no AI calls for this turn/)
  assert.doesNotMatch(page,/NaN|undefined|Infinity|<Made>/)
  const mixed = made([50],[60])
  mixed.turns[0].model = 'one'
  mixed.turns[1].model = 'two'
  mixed.end = mixed.start+12*3600000
  assert.match(conversation(mixed,start(mixed)),/22 Dec 14:05 – 23 Dec 02:05<\/b> · Codex · one, two ·/)
  const check = wrong => ({ stages:{ call:9 }, compared:9, missing:0, source:true, wrong })
  assert.doesNotMatch(conversation(mixed,start(mixed),check([])),/may be wrong/)
  assert.match(conversation(mixed,start(mixed),check([{ rule:'invalid-json', line:7 }])),/may be wrong[\s\S]*A line of the log is damaged and cannot be read\. Log line 7\./)
})

test('percentages never round a real part to nothing or to everything',()=>{
  assert.deepEqual([percent(0,9),percent(1,9999),percent(9998,9999),percent(9,9),percent(1,3),percent(0,0)],
    ['0.0%','&lt;0.1%','&gt;99.9%','100.0%','33.3%','0.0%'])
})

test('the page shell has every width and no inline script',async()=>{
  const shell = await conversationShell()
  assert.equal(shell.match(/@media \((?:min|max)-width:[^{]*\{body\{margin:0;width:3640px/g).length,4)
  assert.equal(shell.match(/<script/g).length,1)
  assert.match(shell,/<script type="module" src="\/conversation\.mjs">/)
})
