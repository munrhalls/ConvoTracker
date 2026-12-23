import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { howItWorks } from '../../how-it-works.mjs'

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
  says(`Re-reading is ${f.share} of the tokens but about ${f.creditShare} of the credits`)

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

const how = await howItWorks()
const mains = [...how.matchAll(/<main class="(\w+)">([\s\S]*?)<\/main>/g)]
const design = width => readFileSync(new URL(`../../design/how-it-works/${width}/how-it-works.html`,import.meta.url),'utf8')
const markup = html => html.replace(/<style>[\s\S]*?<\/style>/,'')

test('one markup really serves 1200, 1280 and 1400',()=>{
  assert.equal(markup(design(1280)),markup(design(1200)))
  assert.equal(markup(design(1400)),markup(design(1200)))
})

test('every field link has exactly one target, inside its own layout',()=>{
  assert.deepEqual(mains.map(m=>m[1]),['narrow','wide'])
  for (const [,,body] of mains) {
    const links = [...body.matchAll(/href="#([^"]+)"/g)].map(m=>m[1])
    assert.equal(new Set(links).size,6)
    for (const id of links) assert.equal(how.split(`id="${id}"`).length,2,id)
  }
})

test('How it works shows the answer first and folds the raw log',async()=>{
  const { howItWorksClaude } = await import('../../claude-pages.mjs')
  const claude = (await howItWorksClaude()).match(/<main>([\s\S]*?)<\/main>/)[1]
  for (const body of [...mains.map(m=>m[2]),claude]) {
    const heads = [...body.matchAll(/<h2>(.*?)<\/h2>/g)].map(m=>m[1])
    assert.deepEqual(heads,['1. Conversation anatomy','2. Growth trends of cost','The real conversation data file, called “trace”'])
    const [open,folded] = body.split('<details class="raw">')
    assert.ok(!/id="(n-)?f-/.test(open) && /id="(n-)?f-/.test(folded))
    assert.equal(body.split('<div').length,body.split('</div>').length)
  }
})

test('both layouts of How it works show the totals of the recorded calls',()=>{
  const sum = (list,i) => list.reduce((n,c)=>n+c.usage[i],0), { calls } = example
  const numbers = [sum(calls,5),sum(calls,1),calls.filter(c=>c.turn===4).at(-1).usage[5],
    ...[1,2,3,4,5,6,7].map(n=>sum(calls.filter(c=>c.turn===n),5))]
  for (const [,,body] of mains) for (const n of numbers) assert.ok(body.includes(fmt(n)),fmt(n))
})

test('How it works holds no trace values or scripts the server would block',()=>{
  assert.doesNotMatch(how,/01a2796b|\/home\/|\son\w+="|<script(?! type="module" src="\/(?:how-wedges|estimate)\.mjs"><\/script>)/)
})

test('the two layouts show the same numbers, each the same number of times',()=>{
  const numbers = body => body.replace(/<[^>]*>/g,' ').match(/\d[\d,.]*/g).sort()
  assert.deepEqual(numbers(mains[0][2]),numbers(mains[1][2]))
})
