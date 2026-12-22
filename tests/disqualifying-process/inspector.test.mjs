import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { parseCodex } from '../../codex.mjs'
import { readClaude } from '../../claude.mjs'
import { verify } from '../../accuracy.mjs'
import { dayText } from '../../summary.mjs'

const words = { Verified:'Check passed', Partial:'Can’t fully check', Disqualified:'Check failed' }
const names = { fresh:'New input', carried:'Cached context', write:'Cache write', output:'Output', reasoning:'Thinking', thinking:'Thinking', work:'Work', answer:'Answer' }

const fixtures = new URL('./fixtures/',import.meta.url)
const single = readFileSync(new URL('single.jsonl',fixtures),'utf8')

// Exercise the real event handlers with a local snapshot and no network or private files.
async function mount(t,entries,readFindings,legacy=false,evidence='<main class="ev"></main>',hash='') {
  const snapshot = {entries,readFindings,accuracy:legacy ? undefined : verify(entries,readFindings),notes:{},claudeReadings:[]}
  const before = structuredClone(snapshot)
  const listeners = {}, body = {}, dialog = {showModal(){this.open=true}}
  globalThis.document = {
    body, defaultView:{location:{hash,assign(url){ document.opened = url }},history:{pushState(a,b,url){ document.address = url },replaceState(a,b,url){ document.address = url }},setTimeout(){},clearTimeout,addEventListener(){}},
    addEventListener(name,fn){ listeners[name]=fn },
    getElementById:id=>id==='inspection'?dialog:{},
    querySelector:()=>({scrollTop:0,scrollIntoView(){ document.scrolled = true }})
  }
  t.after(()=>{ delete globalThis.document; assert.deepEqual(snapshot,before) })
  t.mock.method(globalThis,'fetch',async url=>url.startsWith('/evidence') ? {ok:evidence!==null,text:async()=>evidence} : {ok:true,json:async()=>snapshot})
  await import('../../app.mjs?'+encodeURIComponent(t.name))
  function click(action,value) {
    const el = {dataset:{action,value},hasAttribute:()=>false}
    listeners.click({target:{closest:()=>el}})
    return body.innerHTML
  }
  return {snapshot,click,dialog}
}

for (const corrupt of [false,true]) {
  test('About leads with the privacy notice and Day opens the proof, corrupt='+corrupt, async t => {
    const findings = []
    const entries = parseCodex(corrupt ? single.replace('"cached_input_tokens":0','"cached_input_tokens":1') : single,findings)
    const {snapshot,click,dialog} = await mount(t,entries,findings)
    const day = click('pick',entries[0].start)
    assert.match(day,/Check these numbers/)
    click('inspect',0)
    assert.ok(dialog.open)
    const about = click('about')
    assert.match(about,/<main class="about-page">\s*<section class="privacy"><h2>ConvoTracker never sends your data off your computer, so you can turn your internet off and it works the same/)
    assert.doesNotMatch(about,/I flipped|trace-choice|class="proof"|327,831|01a2796b|c14eefd6/)
    assert.match(about,/data-action="day" data-value="">Go to Day/)
    const proof = dialog.innerHTML.match(/<article class="proof">[\s\S]*?<\/article>/)?.[0]
    assert.ok(proof)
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
  const entries = await readClaude(findings,fileURLToPath(new URL('claude/',fixtures)))
  findings.push({provider:'Codex',trace:'<img>',rule:'orphan-usage',line:9})
  const {click,dialog,snapshot} = await mount(t,entries,findings)
  const about = click('about')
  const stream = snapshot.accuracy.findIndex(r=>r.id==='stream')
  click('inspect',stream)
  assert.match(dialog.innerHTML,/Lines 2, 3/)
  assert.match(dialog.innerHTML,/&quot;thinking_tokens&quot;: 45843/)
  assert.match(dialog.innerHTML,/thinking 45,843 · <span[^>]*>other 1,118</)
  assert.match(dialog.innerHTML,/107,371/)
  // A record with no accepted turn has no Day card, so About leads to it.
  const orphan = snapshot.accuracy.findIndex(r=>r.id==='<img>')
  assert.match(about,/Records that could not be read \(1\)/)
  assert.ok(about.includes('data-action="inspect" data-value="'+orphan+'"'))
  assert.doesNotMatch(about,/<img>/)
  click('inspect',orphan)
  assert.match(dialog.innerHTML,/orphan-usage/)
  assert.match(dialog.innerHTML,/Line 9/)
  assert.match(dialog.innerHTML,/&lt;img&gt;/)
  assert.doesNotMatch(dialog.innerHTML,/<img>|107,371/)
})

test('empty scans have no invented example',async t=>{
  const {click} = await mount(t,[],[])
  const about = click('about')
  assert.match(about,/A chart appears here once your logs hold/)
  assert.doesNotMatch(about,/327,831|Turn total|Records that could not be read|data-action="inspect"/)
})

for (const failed of [false,true]) {
  test('the About pictures use the reader’s own turn, failed record='+failed,async t=>{
    const entries = parseCodex(single,[])
    const [turn] = entries[0].turns
    const call = turn.calls[0]
    turn.calls = [1,2,3].map(n=>{ const copy = structuredClone(call); copy.evidence.responseId = 'call-'+n; return copy })
    for (const key in turn.usage) turn.usage[key] = 3*call.usage[key]
    entries[0].usage = { ...turn.usage }
    const {click} = await mount(t,entries,failed ? [{provider:'Codex',trace:entries[0].id,rule:'duplicate-id'}] : [])
    const about = click('about')
    // A turn from a record that failed its check is never used for the pictures.
    if (failed) return assert.match(about,/A chart appears here once your logs hold/)
    assert.ok(about.includes('Turn total</dt><dd>'+turn.usage.total.toLocaleString('en-US')+'</dd>'))
    assert.equal(about.match(/title="Call \d+: /g).length,3)
  })
}

test('About lists calls that went missing, where the Day warning leads',async t=>{
  const {click} = await mount(t,[],[{provider:'Codex',trace:'gone',id:'call-9',rule:'missing-observed-call'}])
  assert.match(click('about'),/Previously seen calls missing[^<]*\(1\)[\s\S]*call-9/)
})

test('each proof opens in the dialog and keeps raw markup inert',async t=>{
  const findings = []
  const entries = parseCodex(single,findings)
  const [entry] = parseCodex(single.replace('id-13','other').replace('"usage":{','"usage":{"note":"</pre><img>",'),findings)
  entry.turns[0].result = "sanitized answer"
  const {click,dialog} = await mount(t,[...entries,entry],findings)
  assert.match(click('pick',entry.start),/data-action="inspect" data-value="1"/)
  click('inspect',1)
  assert.match(dialog.innerHTML,/Evidence is incomplete/)
  assert.match(dialog.innerHTML,/A check failed/)
  assert.match(dialog.innerHTML,/no log can prove/)
  assert.match(dialog.innerHTML,/· 1 turn</)
  assert.match(dialog.innerHTML,/estimated answer 119/)
  assert.match(dialog.innerHTML,/<details class="technical"><summary>How output is split<\/summary><p>[^<]*commentary/)
  assert.match(dialog.innerHTML,/<summary>Technical details<\/summary><p>Passed · /)
  assert.match(dialog.innerHTML,/&lt;\/pre&gt;&lt;img&gt;/)
  assert.doesNotMatch(dialog.innerHTML,/<img>|id-13/)
})

test('old server without accuracy data cannot be mistaken for an empty scan',async t=>{
  const {click} = await mount(t,parseCodex(single),[],true)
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
  const entries = await readClaude([],fileURLToPath(new URL('claude/',fixtures)))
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

test('An adjacent Codex difference is visible in the proof without changing grades', async t => {
  const list = single.trim().split('\n').map(JSON.parse)
  const info = {last_token_usage:{...list[2].payload.usage,output_tokens:120}}
  list.splice(3,0,{type:'event_msg',timestamp:list[3].timestamp,payload:{type:'token_count',info}})
  const findings = []
  const entries = parseCodex(list.map(row=>JSON.stringify(row)).join('\n'),findings)
  const {click,dialog,snapshot} = await mount(t,entries,findings)
  assert.deepEqual(snapshot.accuracy,verify(parseCodex(single),[]))
  click('inspect',0)
  assert.match(dialog.innerHTML,/Line 4 · Adjacent token_count reports different values/)
  assert.match(dialog.innerHTML,/It may describe another call. Grades are unchanged\./)
  assert.match(dialog.innerHTML,/&quot;output_tokens&quot;: 120/)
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
  assert.match(click('checkOwn'),/Check these numbers/)
  click('inspect',0)
  assert.match(dialog.innerHTML,/data-action="evidence"/)
})

test('a Claude test points to the Claude proof',async t=>{
  const findings = []
  const entries = await readClaude(findings,fileURLToPath(new URL('claude/',fixtures)))
  const {click,dialog} = await mount(t,entries,findings)
  click('about')
  click('inspect',0)
  assert.match(dialog.innerHTML,/data-action="evidence" data-value="claude"/)
})

test('an old server gives a restart hint, not an empty page',async t=>{
  const {click} = await mount(t,[],[],false,null)
  click('evidence','')
  await settle()
  assert.match(document.body.innerHTML,/Restart the local server/)
})

test('How it works sits before About, opens its own page, and leads back to a screen',async t=>{
  const {click} = await mount(t,[],[],false,undefined,'#about')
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
  const {click} = await mount(t,[later,first],findings,false,undefined,'#day/'+dayText(first.start))
  const link = e => `href="/conversations/${e.id}/${e.start}"`
  assert.ok(document.body.innerHTML.includes(link(first)))
  assert.ok(!document.body.innerHTML.includes(link(later)))
  assert.ok(click('pick',later.start).includes(link(later)))
  // The address already names the day, so the browser's Back button returns to it.
  assert.equal(document.address,'/#day/'+dayText(later.start))
})
