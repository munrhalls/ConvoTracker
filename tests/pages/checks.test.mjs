import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseCodex } from '../../codex.mjs'
import { verify } from '../../accuracy.mjs'
import { dayText } from '../../summary.mjs'
import { claudeFixtures, fixture } from '../helpers.mjs'
import { mount as page } from './stub.mjs'

const words = { Verified:'Check passed', Partial:'Can’t fully check', Disqualified:'Check failed' }
const names = { fresh:'New input', carried:'Cached context', write:'Cache write', output:'Output', reasoning:'Thinking', thinking:'Thinking', work:'Work', answer:'Answer' }

const single = fixture('single')
// `accuracy` is what the server adds. An old server sends none.
const mount = (t,entries,readFindings,{ old, ...options } = {}) =>
  page(t,{ entries, readFindings, accuracy:old ? undefined : verify(entries,readFindings) },options)

for (const corrupt of [false,true]) {
  test('About and Day show identical Codex evidence, corrupt='+corrupt, async t => {
    const findings = []
    const entries = parseCodex(corrupt ? single.replace('"cached_input_tokens":0','"cached_input_tokens":1') : single,findings)
    const {snapshot,click,dialog} = await mount(t,entries,findings)
    const day = click('pick',entries[0].start)
    assert.match(day,/Check these numbers/)
    click('inspect',0)
    assert.ok(dialog.open)
    const about = click('about')
    assert.match(about,/<main class="about-page">\s*<section[^>]*><h2>ConvoTracker never sends your data off your computer, so you can turn your internet off and it works the same/)
    assert.equal(about.match(/How do I know /g).length,2)
    assert.equal(about.split("I flipped this question: how do I know it's wrong as soon as possible?").length,3)
    assert.doesNotMatch(about,/327,831|01a2796b|c14eefd6/)
    const proof = dialog.innerHTML.match(/<article class="proof">[\s\S]*?<\/article>/)?.[0]
    assert.ok(proof && about.includes(proof))
    assert.ok(proof.includes(snapshot.accuracy[0].id))
    assert.equal(proof.match(/Of the output: thinking 0 · <span[^>]*>other 119</g)?.length,2)
    assert.match(proof,/Line 3/)
    assert.match(proof,/&quot;total_tokens&quot;: 13484/)
    assert.match(proof,/13,484/)
    assert.match(proof,/source-total/)
    assert.match(proof,/Can’t fully check/)
    assert.equal(proof.match(/class="grades"/g)?.length,2)
    assert.equal(proof.match(/class="components"/g)?.length,2)
    for (const result of [snapshot.accuracy[0],...snapshot.accuracy[0].turns]) {
      for (const [key,value] of Object.entries(result.components)) {
        assert.ok(proof.includes(names[key]+' <strong class="grade '+value+'">'+words[value]+'</strong>'))
      }
    }
    if (corrupt) {
      assert.match(proof,/Reader findings/)
      assert.match(proof,/Check failed<\/strong> The token counts do not add up. <code>thread-component-mismatch/)
      assert.match(proof,/&quot;calculated&quot;: 1/)
      assert.match(proof,/Check failed/)
      assert.match(proof,/13,364/)
    } else {
      assert.doesNotMatch(proof,/Check failed/)
      assert.match(proof,/Check passed/)
      assert.match(proof,/13,365/)
    }
  })
}

test('Claude fragments and rejected-only records remain inspectable and escaped', async t => {
  const findings = []
  const entries = await claudeFixtures(findings)
  findings.push({provider:'Codex',trace:'<img>',rule:'orphan-usage',line:9})
  const {click,select,panel,dialog,snapshot} = await mount(t,entries,findings)
  click('about')
  const stream = snapshot.accuracy.findIndex(r=>r.id==='stream')
  select(stream)
  click('inspect',stream)
  assert.ok(dialog.innerHTML.includes(panel.innerHTML))
  assert.match(panel.innerHTML,/Lines 2, 3/)
  assert.match(panel.innerHTML,/&quot;thinking_tokens&quot;: 45843/)
  assert.match(panel.innerHTML,/thinking 45,843 · <span[^>]*>other 1,118</)
  assert.match(panel.innerHTML,/107,371/)
  select(snapshot.accuracy.findIndex(r=>r.id==='<img>'))
  assert.match(panel.innerHTML,/orphan-usage/)
  assert.match(panel.innerHTML,/Line 9/)
  assert.match(panel.innerHTML,/&lt;img&gt;/)
  assert.doesNotMatch(panel.innerHTML,/<img>|107,371/)
})

test('empty scans have no invented example',async t=>{
  const {click} = await mount(t,[],[])
  const about = click('about')
  assert.match(about,/No traces/)
  assert.doesNotMatch(about,/327,831|data-action="inspect"/)
})

test('selecting a different trace opens that exact proof and keeps raw markup inert',async t=>{
  const findings = []
  const entries = parseCodex(single,findings)
  const [entry] = parseCodex(single.replace('id-13','other').replace('"usage":{','"usage":{"note":"</pre><img>",'),findings)
  entry.turns[0].result = "sanitized answer"
  const {click,select,panel,dialog} = await mount(t,[...entries,entry],findings)
  const about = click('about')
  assert.equal(about.match(/href="#example"/g)?.length,2)
  assert.match(about,/data-action="inspectExample"/)
  assert.match(about,/Evidence is incomplete/)
  assert.match(about,/A check failed/)
  select(1)
  click('inspectExample')
  assert.ok(dialog.innerHTML.includes(panel.innerHTML))
  assert.match(panel.innerHTML,/other/)
  assert.match(panel.innerHTML,/estimated answer 119/)
  assert.match(panel.innerHTML,/commentary/)
  assert.match(panel.innerHTML,/&lt;\/pre&gt;&lt;img&gt;/)
  assert.doesNotMatch(panel.innerHTML,/<img>|id-13/)
  assert.match(click('pick',entry.start),/data-action="inspect" data-value="1"/)
  click('inspect',1)
  assert.ok(dialog.innerHTML.includes(panel.innerHTML))
})

test('old server without accuracy data cannot be mistaken for an empty scan',async t=>{
  const {click} = await mount(t,parseCodex(single),[],{ old:true })
  assert.match(click('about'),/Restart the local server/)
})

test('Summary and proof distinguish missing reasoning from reported zero',async t=>{
  const findings = []
  const entries = parseCodex(single.replace('"reasoning_output_tokens":0,',''),findings)
  const [e] = entries
  e.start = e.end = e.turns[0].start = e.turns[0].end = Date.now()-1
  const {click,dialog} = await mount(t,entries,findings)
  click('inspect',0)
  for (const markup of [dialog.innerHTML,click('summary')]) assert.match(markup,/thinking unknown · <span[^>]*>other 119<\/span> · 1 call without usable detail/)
  assert.match(dialog.innerHTML,/estimated work 119 · estimated answer 0/)
  assert.match(dialog.innerHTML,/commentary/)
})

test('impossible thinking suppresses estimates and retains the original count',async t=>{
  const entries = await claudeFixtures([])
  const e = entries.find(e=>e.id==='stream')
  const call = e.turns[0].calls[0]
  call.evidence.usage.output_tokens_details.thinking_tokens = 46962
  delete call.thinkingTokens
  const {click,dialog} = await mount(t,[e],[])
  click('inspect',0)
  assert.match(dialog.innerHTML,/Conflicting output counts/)
  assert.match(dialog.innerHTML,/&quot;thinking_tokens&quot;: 46962/)
  assert.doesNotMatch(dialog.innerHTML,/estimated answer/)
})

test('An adjacent Codex difference is visible in both proofs without changing grades', async t => {
  const list = single.trim().split('\n').map(JSON.parse)
  const info = {last_token_usage:{...list[2].payload.usage,output_tokens:120}}
  list.splice(3,0,{type:'event_msg',timestamp:list[3].timestamp,payload:{type:'token_count',info}})
  const findings = []
  const entries = parseCodex(list.map(row=>JSON.stringify(row)).join('\n'),findings)
  const {click,dialog,snapshot} = await mount(t,entries,findings)
  assert.deepEqual(snapshot.accuracy,verify(parseCodex(single),[]))
  click('inspect',0)
  for (const proof of [dialog.innerHTML,click('about')]) {
    assert.match(proof,/Line 4 · Adjacent token_count reports different values/)
    assert.match(proof,/It may describe another call. Grades are unchanged\./)
    assert.match(proof,/&quot;output_tokens&quot;: 120/)
  }
})

const settle = () => new Promise(resolve=>setImmediate(resolve))

test('the evidence page opens from About and from a Codex test, and leads back',async t=>{
  const findings = []
  const entries = parseCodex(single,findings)
  const {click,dialog} = await mount(t,entries,findings)
  assert.match(click('about'),/data-action="evidence"/)
  click('evidence','')
  await settle()
  const page = document.body.innerHTML
  assert.match(page,/<main class="ev">/)
  assert.match(page,/data-action="about" data-value="">‹ About/)
  assert.doesNotMatch(page,/aria-current/)
  assert.match(click('checkOwn'),/id="trace-choice"/)
  assert.ok(document.scrolled)
  click('inspect',0)
  assert.match(dialog.innerHTML,/data-action="evidence"/)
})

test('a Claude test points to the Claude proof',async t=>{
  const findings = []
  const entries = await claudeFixtures(findings)
  const {click,dialog} = await mount(t,entries,findings)
  click('about')
  click('inspect',0)
  assert.match(dialog.innerHTML,/data-action="evidence" data-value="claude"/)
})

test('an old server gives a restart hint, not an empty page',async t=>{
  const {click} = await mount(t,[],[],{ evidence:null })
  click('evidence','')
  await settle()
  assert.match(document.body.innerHTML,/Restart the local server/)
})

test('How it works sits before About, opens its own page, and leads back to a screen',async t=>{
  const {click} = await mount(t,[],[],{ hash:'#about' })
  assert.match(document.body.innerHTML,/About ConvoTracker/)
  assert.match(click('day'),/>Summaries<\/button><button[^>]*data-action="how"[^>]*>How it works<\/button><button[^>]*>About</)
  click('how')
  assert.equal(document.opened,'/how-it-works')
})

test('each Day card links to its own conversation, and the way back opens that day',async t=>{
  const findings = []
  const [first] = parseCodex(single,findings)
  const later = structuredClone(first)
  const shift = 24*3600000
  for (const item of [later,...later.turns]) { item.start += shift; item.end += shift }
  const {click,stack} = await mount(t,[later,first],findings,{ hash:'#day/'+dayText(first.start) })
  const link = e => `href="/conversations/${e.id}/${e.start}"`
  assert.ok(document.body.innerHTML.includes(link(first)))
  assert.ok(!document.body.innerHTML.includes(link(later)))
  assert.ok(click('pick',later.start).includes(link(later)))
  // The address already names the day, so the browser's Back button returns to it.
  assert.equal(stack.at(-1),'/#day/'+dayText(later.start))
})
