import { test } from 'node:test'
import assert from 'node:assert/strict'
import { compact } from '../../costs.mjs'
import { page } from '../../costs-page.mjs'
import { entriesFor } from '../../usage.mjs'

const at = (day,hour = 9) => +new Date(2026,11,day,hour), now = at(4,20)
const call = (time,output,tools,more) => ({ time, tools:tools.map(name => ({ name })), usage:{ carried:0, write:0, fresh:0, output, reasoning:0, total:output }, ...more })
const talk = (id,time,calls,more) => entriesFor({ id, provider:'Claude Code', project:'shop', title:id, ...more },[{ start:time, end:time+1000, prompt:'p', model:'claude-opus-5-6', calls }])
const entries = [...talk('a',at(1),[call(at(1),50000,['Read']),call(at(1)+1,20000,['Read','Grep']),call(at(1)+2,10000,['Bash','Read'])]),...talk('b',at(2),[call(at(2),5000,[])],{ project:'<site>' })]
const data = { entries:compact(entries), folders:{ claude:'~/.claude/projects', codex:'~/.codex/sessions' } }
const show = hash => page(data,hash,now), unescape = s => s.replaceAll('&amp;','&').replaceAll('&lt;','<').replaceAll('&gt;','>').replaceAll('&quot;','"')
const links = (html,ctl) => [...html.matchAll(new RegExp(`<a data-ctl="${ctl}"[^>]*href="([^"]*)"`,'g'))].map(m => unescape(m[1]))
const amounts = (html,start) => [...html.matchAll(new RegExp(`data-n="${start}[^"]*">([^<]*)<`,'g'))].map(m => m[1])

test('only breakdowns with something to tell apart are offered',() => {
  const names = html => [...html.matchAll(/<a data-ctl="breakdown"[^>]*>.*?<b>([^<]*)</g)].map(m => m[1])
  // One model, all typed, no helper, one effort: nothing to compare there.
  assert.deepEqual(names(show('')),['By tool','By project'])
  assert.deepEqual(names(page({ ...data, entries:data.entries.slice(1) },'',now)),[])
  const models = compact([...entries,...talk('c',at(3),[call(at(3),1,[],{ model:'claude-haiku-5-5' })],{ scripted:true })])
  assert.deepEqual(names(page({ ...data, entries:models },'',now)),['By tool','By model','By project','Typed or scripted'])
})

test('a breakdown opens, a group shows its own calls, and the chip leads back',() => {
  const closed = show(''), opened = show(links(closed,'breakdown')[0])
  assert.match(opened,/aria-expanded="true"><i aria-hidden="true">▾<\/i><b>By tool/)
  // By hand, output at $20 per million: Read 50,000, several tools 30,000, no tool 5,000.
  assert.deepEqual(amounts(opened,'group:tool/'),['$1.00','$0.60','$0.10'])
  const group = show(links(opened,'group')[0])
  assert.deepEqual(links(group,'row'),[`/conversations/a/${at(1)}?turn=1&call=1`])
  const [back] = links(group,'chip')
  assert.ok(back,'a chip that takes the group away')
  assert.deepEqual(amounts(show(back),'group:tool/'),['$1.00','$0.60','$0.10'])
  // “Several tools” opens to its combinations. The order inside a call does not matter.
  const several = show(links(opened,'group')[1])
  assert.deepEqual(amounts(several,'group:several/'),['$0.40','$0.20'])
  assert.match(several,/Grep \+ Read/)
  assert.deepEqual(links(show(links(several,'group')[1]),'row'),[`/conversations/a/${at(1)}?turn=1&call=3`])
})

test('links keep all of their address in a browser from 2022, which has no URLSearchParams.size',() => {
  const size = Object.getOwnPropertyDescriptor(URLSearchParams.prototype,'size'), now = show('')
  delete URLSearchParams.prototype.size
  try {
    assert.equal(show(''),now)
    assert.match(links(now,'breakdown')[0],/\?by=tool$/)
  } finally { Object.defineProperty(URLSearchParams.prototype,'size',size) }
})

test('names from the log are shown as text, and a group with such a name opens',() => {
  const html = show('#costliest/conversations/7-days?by=project')
  assert.doesNotMatch(html,/<site>/)
  assert.match(html,/&lt;site&gt;/)
  assert.deepEqual(links(show(links(html,'group')[1]),'row').length,1)
})

test('an address that names nothing shows the list, never an error',() => {
  for (const hash of ['#x/y/z','#costliest/calls/7-days?by=no&group=x','#costliest/calls/7-days?by=tool&group=no-such-tool','#day/2026-12-01','#?by=tool&group=%']) {
    const html = show(hash)
    assert.doesNotMatch(html,/undefined|NaN/,hash)
    assert.match(html,/data-ctl="level"/,hash)
  }
})

test('one conversation, one tool, only scripted runs, only free ones: each still shows a list',() => {
  const lists = { one:talk('a',at(1),[call(at(1),50000,['Read'])]), scripted:[1,2].flatMap(n => talk('s'+n,at(n),[call(at(n),900,[])],{ scripted:true })), free:talk('z',at(2),[]), 'no price':talk('u',at(2),[call(at(2),9,[],{ model:'x' })]) }
  for (const [name,list] of Object.entries(lists)) for (const level of ['conversations','turns','calls','kinds']) for (const order of ['costliest','cheapest','chronological']) {
    const html = page({ ...data, entries:compact(list) },`#${order}/${level}/7-days`,now)
    assert.doesNotMatch(html,/undefined|NaN|Infinity/,name+' '+level)
    // One tool: nothing to choose there.
    assert.doesNotMatch(html,/data-ctl="tool"/,name)
    if (level==='conversations') assert.match(html,/<ol class="rows"><li>/,name)
  }
})
