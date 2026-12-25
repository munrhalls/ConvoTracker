import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { entriesFor } from '../../usage.mjs'
import { boxes, conversation, costed, find, percent, read as state } from '../../conversation.mjs'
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
const made = (...turns) => entriesFor({id:'made',provider:'Codex',title:'<Made>'},turns.map((list,i)=>({model:'gpt-6.3-astra',start:at+i,end:at+i+1,calls:list.map(call)})))[0]
const large = made(...Array.from({length:53},(_,i)=>Array.from({length:i===30 ? 40 : 1+i%4},(_,j)=>10000+((i*7919+j*104729)%90000))))
const words = page => page.replace(/<[^>]+>/g,' ').replaceAll('&lt;','<').replaceAll('&gt;','>').replace(/\s+/g,' ')
const show = (entry,search = '',check) => conversation(entry,state(search,entry),check)
const shown = (page,key) => page.match(new RegExp(`data-n="${key.replace(/[*]/g,'\\*')}">([^<]*)<`))?.[1].replace('&lt;','<')

// GPT-6.3 Astra by hand, in dollars per million tokens: new input 8, cache read 0.4, cache write 8, output 40.
const byHand = list => list.reduce((n,{ usage:[input,carried,write,output] }) => n+(input-carried-write)*8+carried*.4+write*8+output*40,0)/1e6

test('the recorded conversation costs what Codex counted times the price list',()=>{
  const page = show(example), cents = n => '$'+n.toFixed(2)
  assert.equal(shown(page,'sum@*@*'),cents(byHand(calls)))
  for (let turn=1; turn<=7; turn++) assert.equal(shown(show(example,'?turn='+turn),'cost@'+(turn-1)),cents(byHand(calls.filter(c=>c.turn===turn))),'turn '+turn)
  let sum = 0
  // tokens x price = dollars, of the whole conversation. Codex's last running total has the tokens.
  const [input,cached,write,output,,total] = calls.at(-1).codexRunningTotal, text = words(show(example,'?scope=conversation')), fmt = n => n.toLocaleString('en-US')
  for (const [name,n,price] of [['Cache read',cached,.4],['New input',input-cached-write,8],['Output',output,40]])
  {
    const [,dollars] = text.match(new RegExp(`${name} ${fmt(n)} \\$${price.toFixed(2)} \\$([\\d.]+) ${price/.4}×`)) ?? assert.fail(name)
    // Each part is rounded up or down so that the parts add up to the total that is shown.
    assert.ok(Math.abs(dollars-n*price/1e6)<.01,name)
    sum += Math.round(100*dollars)
  }
  assert.equal(sum,Math.round(100*byHand(calls)))
  assert.ok(text.includes(`Conversation ${fmt(total)} ${cents(byHand(calls))}`))
})

test('it opens on what was clicked, and otherwise on the costliest turn and call',()=>{
  const costs = costed(example).turns, top = list => list.reduce((best,x,i) => x.cost>list[best].cost ? i : best,0), t = top(costs)
  assert.deepEqual([state('',example).turn,state('',example).call],[t,top(costs[t].calls)])
  for (const [turn,{ calls }] of costs.entries()) for (const n of calls.keys()) {
    const page = show(example,`?turn=${turn+1}&call=${n+1}&kind=output`)
    assert.ok(page.includes(`Turn ${turn+1}<small>`) && page.includes(`AI call ${n+1}<small>`))
    assert.match(page,/class="seg kind lit"[^>]*><b>Output</)
  }
  // An address that names nothing in this conversation opens the costliest instead.
  for (const search of ['?turn=0','?turn=99','?turn=x&call=-1&turns=9-1&order=no&kind=no&scope=no']) assert.doesNotThrow(()=>show(example,search))
  assert.equal(state('?turn=99',example).turn,t)
})

test('every box adds up at every step, and every turn and call can be opened, in each order',()=>{
  for (const order of ['chronological','costliest','cheapest']) {
    const seen = new Set(), todo = ['?order='+order], opened = new Set()
    while (todo.length) {
      const search = todo.pop()
      if (seen.has(search)) continue
      seen.add(search)
      const s = state(search,large), page = show(large,search)
            const boxed = [...page.matchAll(/data-ctl="turnbox" href="([^"]*)"[^]*?data-n="cost@([\d,]+)"/g)]
      assert.deepEqual(boxed.flatMap(m=>m[2].split(',').map(Number)).sort((a,b)=>a-b),large.turns.map((_,i)=>i))
      const inTurn = [...page.matchAll(/data-ctl="callbox" href="[^"]*"[^>]*><b>[^]*?data-n="cost@\d+@([\d,]+)"/g)].flatMap(m=>m[1].split(',').map(Number))
      assert.deepEqual(inTurn.sort((a,b)=>a-b),large.turns[s.turn].calls.map((_,i)=>i))
      // A box of one turn opens it. A box of several opens into smaller ones.
      for (const [,href,list] of boxed) if (list.includes(',')) todo.push(href.replaceAll('&amp;','&')); else opened.add(Number(list))
      assert.ok(seen.size<400)
    }
    assert.equal(opened.size,53,order)
  }
  const values = costed(large).turns.map(t=>t.cost)
  for (const picked of [0,30,52]) {
    const list = boxes(values,picked)
    assert.ok(Math.abs(list.reduce((n,b)=>n+b.total,0)-values.reduce((a,b)=>a+b))<1e-9)
    assert.ok(list.reduce((n,b)=>n+b.min,0)<=730 && list.some(b=>b.from===picked && b.to===picked))
  }
})

test('missing calls, several models, no price, midnight, failed checks and markup stay truthful',()=>{
  assert.match(show(made([])),/\$0[^]*no AI calls for this conversation/)
  const gap = made([50],[])
  assert.match(show(gap,'?turn=2'),/no AI calls for this turn/)
  assert.doesNotMatch(show(gap,'?turn=2'),/NaN|undefined|Infinity|<Made>/)
  const mixed = made([50],[60])
  mixed.turns[0].model = 'claude-opus-5-6'
  mixed.turns[1].model = 'gpt-<new>'
  mixed.end = mixed.start+12*3600000
  const page = show(mixed)
  assert.match(page,/Tue 22 Dec 14:05 – Wed 23 Dec 02:05 · Codex · claude-opus-5-6, gpt-&lt;new&gt; ·/)
  assert.match(page,/<b>\d+ tokens have no known price<\/b>/)
  assert.doesNotMatch(page,/NaN|undefined|Infinity|gpt-<new>/)
  // Without any price: tokens, and never a made-up dollar.
  const free = made([50],[60])
  for (const t of free.turns) t.model = 'unknown'
  assert.match(words(show(free)),/no price Estimated.*Turn 1 50 tokens.*Turn 2 60 tokens/)
  assert.doesNotMatch(show(free),/\$\d/)
  const check = wrong => ({ stages:{ call:9 }, compared:9, missing:0, source:true, wrong })
  assert.doesNotMatch(show(mixed,'',check([])),/may be wrong/)
  assert.match(show(mixed,'',check([{ rule:'invalid-json', line:7 }])),/may be wrong[\s\S]*A line of the log is damaged and cannot be read\. Log line 7\./)
})

test('id and start together choose the conversation',()=>{
  const list = [{id:'a',start:1},{id:'a',start:2},{id:'b c',start:1}]
  assert.equal(find(list,'/conversations/a/2'),list[1])
  assert.equal(find(list,'/conversations/b%20c/1'),list[2])
  for (const path of ['/conversations/a/3','/conversations/c/1','/conversations/a','/']) assert.equal(find(list,path),undefined)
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
