import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { howItWorks } from '../../how-it-works.mjs'
import { howItWorksClaude } from '../../claude-pages.mjs'
import { example as priced } from '../../how-parts.mjs'
import { CLAUDE, OPENAI } from '../usage-by-hand.mjs'

const read = path => readFileSync(new URL(path,import.meta.url),'utf8')
const page = read('../../design/evidence/01-evidence.html').match(/<main[\s\S]*<\/main>/)[0]
const example = JSON.parse(read('../fixtures/example-calls.json'))
const fmt = n => n.toLocaleString('en-US')

// Everything the page states about the example, worked out from the 36 recorded calls.
function facts({calls,distinctCallIds}) {
  const running = Array(6).fill(0), turns = [], gaps = []
  calls.forEach(({turn,usage,codexRunningTotal},i) => {
    const [input,cached,write,output,reasoning,total] = usage
    assert.equal(input+output,total)
    assert.ok(cached+write<=input && reasoning<=output)
    usage.forEach((n,k)=>{ running[k] += n })
    assert.deepEqual(running,codexRunningTotal)
    turns[turn-1] = running[5]
    if (i) gaps.push(calls[i-1].usage[0]-cached)
  })
  assert.equal(distinctCallIds,calls.length)
  assert.ok(calls.every(c=>c.usage[2]===0))
  const [c10,c11,c12] = calls.filter(c=>c.turn===4).slice(9).map(c=>c.usage)
  const [input,cached,,output,,total] = running
  const credits = [cached*10,(input-cached)*200,output*1000]
  return {
    calls:calls.length, gaps, turns, c10, c11, c12, total,
    share:(100*cached/total).toFixed(1)+'%',
    creditShare:Math.round(100*credits[0]/credits.reduce((a,b)=>a+b))+'%'
  }
}

test('every number on the evidence page follows from the recorded calls',()=>{
  const f = facts(example)
  const {c10,c11,c12} = f
  const fresh = u => u[0]-u[1]
  const says = text => assert.ok(page.includes(text),text)
  const cell = (label,n) => assert.match(page,new RegExp(label+'[^<]*</td><td>'+fmt(n)+'</td>'))
  cell('Input: everything',c12[0])
  cell('remembered',c12[1])
  cell('newly stored',c12[2])
  cell('Output: everything',c12[3])
  cell('thinking',c12[4])
  cell('Total, as written',c12[5])
  says(`${fmt(c12[0])} − ${fmt(c12[1])} = ${fmt(fresh(c12))}`)
  says(`${fmt(c12[1])} + ${fmt(fresh(c12))} + ${fmt(c12[3])} = ${fmt(c12[5])}`)
  says(`The sum would be ${fmt(c12[5]+c12[1])}`)
  says(`The app would say ${fmt(f.total-c12[5])}, which is ${fmt(c12[5])} too low`)
  f.turns.forEach((n,i)=>assert.match(page,new RegExp(`<td>Turn ${i+1}[^<]*</td><td>${fmt(n)}</td><td>${fmt(n)}</td><td class="ok">0</td>`)))
  says(`${fmt(c11[1])} + ${fmt(fresh(c11))} = ${fmt(c11[0])} in total. Call 12 then re-read ${fmt(c12[1])}`)
  says(`${f.calls} notes in the file, ${f.calls} AI calls`)
  says(`all ${f.gaps.length} calls that have a call before them. Each re-read all but ${Math.min(...f.gaps)} to ${Math.max(...f.gaps)} tokens`)
  says(`Re-reading is ${f.share} of the tokens but about ${f.creditShare} of the dollars`)

  // Bars must be as long as the numbers written in them.
  for (const [,flex,label] of page.matchAll(/style="flex:(\d+)[^"]*">([^/]*?)<\/i>/g)) {
    const shown = label.match(/[\d,]+/)?.[0]
    if (shown && Number(flex)>200) assert.equal(fmt(Number(flex)),shown)
  }
  const width = [c10[0],c12[0]-c10[0],c11[1],fresh(c11),c12[0]-c11[0],c12[1],fresh(c12)]
  assert.deepEqual([...page.split('Call 10 was given')[1].split('class="limit"')[0].matchAll(/flex:(\d+)/g)].map(m=>Number(m[1])),width)

  // Any other large number or percentage needs a source. 2,721 calls: all local Codex traces, 22 Dec 2026.
  const known = new Set(['2,721',f.share,f.creditShare,...f.turns.map(fmt),...[c10,c11,c12].flat().map(fmt),
    fmt(fresh(c11)),fmt(fresh(c12)),fmt(c12[5]+c12[1]),fmt(f.total-c12[5])])
  const text = page.replace(/<[^>]+>/g,' ')
  for (const [n] of text.matchAll(/\d{1,3}(?:,\d{3})+|[\d.]+%/g)) assert.ok(known.has(n),'no source for '+n)
})

test('a lost, repeated or altered call breaks the proof',()=>{
  for (const damage of [
    calls=>calls.splice(20,1),
    calls=>calls.splice(20,0,calls[20]),
    calls=>{ calls[20].usage[1]++ }
  ]) {
    const copy = structuredClone(example)
    damage(copy.calls)
    assert.throws(()=>facts(copy))
  }
})

test('the evidence page holds no paths, IDs or scripts',()=>{
  assert.doesNotMatch(page,/01a2796b|\/home\/|<script|on\w+=/)
})

const how = await howItWorks(), claude = await howItWorksClaude()

test('every field link has exactly one target',()=>{
  const links = new Set([...how.matchAll(/href="#([^"]+)"/g)].map(m=>m[1]))
  assert.ok(links.size>=4,String(links.size))
  for (const id of links) assert.equal(how.split(`id="${id}"`).length,2,id)
})

test('the Codex example holds the recorded calls and nothing else',()=>{
  const saved = JSON.parse(read('../../codex-example.json'))
  assert.deepEqual(saved.turns.flat().map(c=>c.usage),example.calls.map(({usage:[input,cached,write,output]})=>[input-cached-write,write,cached,output]))
  assert.deepEqual(saved.turns.map(t=>t.length),[1,2,3,4,5,6,7].map(n=>example.calls.filter(c=>c.turn===n).length))
  assert.doesNotMatch(JSON.stringify(saved),/[0-9a-f]{8}-|\//)
})

// Every amount of part 1, multiplied again here with the prices typed a second time.
for (const [provider,page,file,model,T,C,prices] of [
  ['Codex',how,'codex-example.json','gpt-6.3-astra',3,11,([fresh,cached,output])=>[fresh,fresh,cached,output]],
  ['Claude Code',claude,'claude-example.json','claude-sonnet-5-5',undefined,undefined,([fresh,,hour,cached,output])=>[fresh,hour,cached,output]]]) {
  test(provider+': the example is worked out from its token counts, and its sums add up on the screen',()=>{
    const data = JSON.parse(read('../../'+file)), list = prices((provider==='Codex' ? OPENAI : CLAUDE)[data.model])
    assert.equal(data.model,model)
    const cost = calls => calls.reduce((n,c)=>n+c.usage.reduce((m,tokens,i)=>m+tokens*list[i],0),0)/1e6
    const text = page.replace(/<[^>]+>/g,' ').replace(/\s+/g,' '), amount = name => Number(text.match(new RegExp(name+' \\$([\\d.]+)'))?.[1] ?? assert.fail(name))
    // tokens × price of the open call: each kind with its own price.
    const kinds = [...page.matchAll(/<small>(New input|Cache write|Cache read|Output)<\/small><b>[^<]*<\/b><small>[\d,]+ × \$([\d.]+)<\/small>/g)].map(m=>[m[1],Number(m[2])])
    assert.deepEqual(kinds,[['Cache read',list[2]],['Cache write',list[1]],['New input',list[0]],['Output',list[3]]])
    const near = (a,b,name) => assert.ok(Math.abs(a-b)<=.0001001,`${name}: ${a} is not ${b}`)
    near(amount('The whole conversation'),cost(data.turns.flat()),'conversation')
    data.turns.forEach((calls,i)=>near(amount('Turn '+(i+1)),cost(calls),'turn '+(i+1)))
    const f = priced(data,provider)
    assert.ok(Math.abs(f.cost-cost(data.turns.flat()))<1e-9)
    // The boxes of a sum add up to its result, to the last digit that is shown.
    const sums = [...page.matchAll(/<div class="eq"><div class="terms">([\s\S]*?)<\/div><span class="op">=<\/span><div class="res"[^>]*><span>([^<]*)<\/span><b>\$([\d.]+)<\/b>/g)]
    assert.equal(sums.length,2)
    for (const [,terms,name,result] of sums) {
      const parts = [...terms.matchAll(/<b>(?:&lt;)?\$([\d.]+)<\/b>/g)].map(m=>Number(m[1]))
      assert.ok(parts.length>1)
      near(parts.reduce((a,b)=>a+b),Number(result),name)
    }
    const turns = [...page.match(/<div class="terms all">([\s\S]*?)<div class="op down_eq">/)[1].matchAll(/<b>\$([\d.]+)<\/b>/g)].map(m=>Number(m[1]))
    assert.equal(turns.length,data.turns.length)
    near(turns.reduce((a,b)=>a+b),amount('The whole conversation'),'turns')
    if (T!==undefined) near(Number(text.match(new RegExp(`= AI call ${C+1} \\$([\\d.]+)`))[1]),cost([data.turns[T][C]]),'call')
  })
}

test('How it works shows the dollars first, folds the raw log, and says what dollars cannot tell',()=>{
  for (const page of [how,claude]) {
    const heads = [...page.matchAll(/<h2>(.*?)<\/h2>/g)].map(m=>m[1])
    assert.deepEqual(heads,['1. Conversation anatomy','2. Every AI call reads the conversation again','The real conversation data file, called “trace”','3. Why dollars stand in for usage'])
    const [open,folded] = page.split('<details class="raw">')
    assert.ok(!/id="f-/.test(open) && /id="f-/.test(folded))
    assert.equal(page.split('<div').length,page.split('</div>').length)
    assert.match(page,/Not your bill, not your limit/)
    assert.match(page,/What percentage of your limit a conversation used\. The app never shows one\./)
  }
})

test('the price table lists every price of the app',()=>{
  for (const [page,list,order] of [[how,OPENAI,([fresh,cached,output])=>[cached,fresh,output]],[claude,CLAUDE,([fresh,five,hour,cached,output])=>[cached,five,hour,fresh,output]]]) {
    const rows = [...page.split('All prices the app uses')[1].matchAll(/<tr><td>([^<]*)<\/td>(.*?)<\/tr>/g)].map(m=>[...m[2].matchAll(/\$([\d.,]+)/g)].map(x=>Number(x[1])))
    assert.ok(rows.length>3)
    const known = new Set(Object.values(list).map(p=>order(p).join()))
    for (const row of rows) assert.ok(known.has(row.join()),row.join())
    assert.equal(new Set(rows.map(r=>r.join())).size,known.size)
  }
})

test('How it works holds no trace values or scripts the server would block',()=>{
  assert.doesNotMatch(how,/01a2796b|\/home\/|undefined|NaN|\son\w+="|<script(?! type="module" src="\/how-wedges\.mjs"><\/script>)/)
})
