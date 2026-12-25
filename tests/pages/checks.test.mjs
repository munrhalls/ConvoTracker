import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseCodex } from '../../codex.mjs'
import { dayText } from '../../summary.mjs'
import { check as verify, claudeFixtures, fixture } from '../helpers.mjs'
import { mount as page } from './stub.mjs'

const words = { Verified:'Check passed', Partial:'Can’t fully check', Disqualified:'Check failed' }
const names = { fresh:'New input', carried:'Cached context', write:'Cache write', output:'Output', reasoning:'Thinking', thinking:'Thinking', work:'Work', answer:'Answer' }

const single = fixture('single')
// `accuracy` is what the server adds. An old server sends none.
const mount = (t,entries,readFindings,{ old, ...options } = {}) =>
  page(t,{ entries, readFindings, accuracy:old ? undefined : verify(entries,readFindings) },options)

for (const corrupt of [false,true]) {
  test('About leads with the privacy notice and Day opens the proof, corrupt='+corrupt, async t => {
    const findings = []
    const entries = parseCodex(corrupt ? single.replace('"cached_input_tokens":0','"cached_input_tokens":1') : single,findings)
    const {snapshot,click,dialog} = await mount(t,entries,findings)
    click('pick',entries[0].start)
    assert.match(click('expand',0),/Check these numbers/)
    click('inspect',0)
    assert.ok(dialog.open)
    const about = click('about')
    assert.match(about,/<main class="about-page">\s*<section class="privacy"><svg[\s\S]*?<\/svg><h2>TokenCostLens never sends your data off your computer\. You can turn your internet off and it works the same/)
    assert.doesNotMatch(about,/I flipped|trace-choice|class="proof"|327,831|01a2796b|c14eefd6/)
    assert.match(about,/data-action="checkOwn" data-value="">Check a conversation/)
    // The verdict leads the dialog, and About counts the same result.
    assert.match(dialog.innerHTML,corrupt ? /<p class="verdict bad"><b>A check failed/ : /<p class="verdict ok"><b>The numbers match the log/)
    assert.match(about,corrupt ? /Disqualified">1<\/strong> failed a check/ : /Verified">1<\/strong> match and add up[\s\S]*Verified">0<\/strong> failed/)
    const proof = dialog.innerHTML.match(/<article class="proof">[\s\S]*?<\/article>/)?.[0]
    assert.ok(proof)
    assert.ok(proof.includes(snapshot.accuracy[0].id))
    assert.equal(proof.match(/Of the output: thinking 0 · <span[^>]*>other 119</g)?.length,2)
    assert.match(proof,/Line 3/)
    assert.match(proof,/&quot;total_tokens&quot;: 13484/)
    assert.match(proof,/13,484/)
    assert.match(proof,/Passed · conversation/)
    assert.match(proof,/Passed · call · turn/)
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
  assert.doesNotMatch(about,/327,831|Whole turn|Records that could not be read|data-action="inspect"/)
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
    assert.ok(about.includes('Whole turn: '+turn.usage.total.toLocaleString('en-US')+' tokens'))
    assert.match(about,new RegExp(`href="/app#turn/${entries[0].id}/${entries[0].start}/1">Open this turn`))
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
  click('pick',entry.start)
  assert.match(click('expand',1),/data-action="inspect" data-value="1"/)
  click('inspect',1)
  assert.match(dialog.innerHTML,/Evidence is incomplete/)
  assert.match(dialog.innerHTML,/A check failed/)
  assert.match(dialog.innerHTML,/no log can prove/)
  assert.match(dialog.innerHTML,/· 1 turn ·/)
  assert.match(dialog.innerHTML,/estimated answer 119/)
  assert.match(dialog.innerHTML,/<details class="technical"><summary>How output is split<\/summary><p>[^<]*commentary/)
  assert.match(dialog.innerHTML,/<summary>Technical details<\/summary><p>Passed · /)
  assert.match(dialog.innerHTML,/&lt;\/pre&gt;&lt;img&gt;/)
  assert.doesNotMatch(dialog.innerHTML,/<img>|id-13/)
})

test('old server without accuracy data cannot be mistaken for an empty scan',async t=>{
  const {click} = await mount(t,parseCodex(single),[],{ old:true })
  assert.match(click('about'),/Restart the local server/)
})

test('the proof distinguishes missing reasoning from reported zero',async t=>{
  const findings = []
  const entries = parseCodex(single.replace('"reasoning_output_tokens":0,',''),findings)
  const [e] = entries
  e.start = e.end = e.turns[0].start = e.turns[0].end = Date.now()-1
  const {click,dialog} = await mount(t,entries,findings)
  click('inspect',0)
  assert.match(dialog.innerHTML,/thinking unknown · <span[^>]*>other 119<\/span> · 1 call without usable detail/)
  assert.match(dialog.innerHTML,/estimated work 119 · estimated answer 0/)
  assert.match(dialog.innerHTML,/commentary/)
})

test('impossible thinking suppresses estimates and retains the original count',async t=>{
  const entries = structuredClone(await claudeFixtures([])) // Later tests share what was read.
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
  assert.match(page,/data-action="how" data-value="codex">‹ How it works/)
  // Inside a screen, not the screen itself.
  assert.match(page,/href="\/how-it-works" aria-current="true">How it works</)
  assert.match(page,/class="on" aria-current="page">Codex proof<\/button><button[^>]*data-value="claude">Claude Code proof</)
  click('checkOwn')
  assert.equal(document.opened,`/conversations/${entries[0].id}/${entries[0].start}#check`)
  click('day')
  click('expand',0)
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
  assert.match(document.body.innerHTML,/About TokenCostLens/)
  assert.match(document.body.innerHTML,/href="\/">Costs<\/a><a[^>]*href="\/how-it-works">How it works<\/a><a[^>]*href="\/app#about" aria-current="page">About</)
  click('how')
  assert.equal(document.opened,'/how-it-works')
})

test('each open conversation on Day links to its own conversation, and the way back opens that day',async t=>{
  const findings = []
  const [first] = parseCodex(single,findings)
  const later = structuredClone(first)
  const shift = 24*3600000
  for (const item of [later,...later.turns]) { item.start += shift; item.end += shift }
  const {click,stack} = await mount(t,[later,first],findings,{ hash:'#day/'+dayText(first.start) })
  const link = e => `href="/conversations/${e.id}/${e.start}"`
  assert.ok(click('expand',1).includes(link(first)))
  assert.ok(!document.body.innerHTML.includes(link(later)))
  click('pick',later.start)
  assert.ok(click('expand',0).includes(link(later)))
  // The address already names the day, so the browser's Back button returns to it.
  assert.equal(stack.at(-1),'/app#day/'+dayText(later.start))
})

test('How it works opens on the tool used last, or the one a button names',async t=>{
  const entries = await claudeFixtures([])
  const {click} = await mount(t,entries,[])
  for (const [value,address] of [['','/how-it-works/claude'],['codex','/how-it-works'],['claude','/how-it-works/claude']]) {
    click('how',value)
    assert.equal(document.opened,address)
  }
})

const evidence = '<main class="ev"><h1>How do you know?</h1></main>'
test('the evidence page opens with the reader’s own logs',async t=>{
  const words = page => page.replace(/<[^>]+>/g,' ').replace(/\s+/g,' ')
  const open = async (t,entries,findings,value,options) => { const {click} = await mount(t,entries,findings,{ evidence, ...options }); click('evidence',value); await settle(); return words(document.body.innerHTML) }
  await t.test('own Claude logs, with the share that is shown',async t=>{
    const entries = await claudeFixtures([])
    // Two conversations of one session share one count.
    const again = structuredClone(entries[0])
    for (const item of [again,...again.turns]) { item.start += 3600000*24; item.end += 3600000*24 }
    for (const turn of again.turns) for (const call of turn.calls) call.id += '-again'
    entries.push(again)
    for (const e of entries) e.background = { status:'known', counted:1000, listed:875, total:125, helper:0, usage:{} }
    const page = await open(t,entries,[],'claude')
    assert.match(page,/Your own 2 Claude Code logs [\s\S]*0 failed a check 87% of Claude Code’s own token count is shown/)
    assert.match(page,/So totals for Claude Code run low\.[\s\S]*Counted over 2 closed sessions\./)
    assert.match(page,/\/usage/)
  })
  await t.test('own Codex log that failed',async t=>{
    const findings = []
    const page = await open(t,parseCodex(single.replace('"cached_input_tokens":0','"cached_input_tokens":1'),findings),findings,'')
    assert.match(page,/Your own 1 Codex log 0 match and add up 1 failed a check Numbers in a log that failed may be wrong/)
    assert.doesNotMatch(page,/own token count is shown|\/usage/)
  })
  await t.test('no own logs',async t=>assert.match(await open(t,parseCodex(single),[],'claude'),/There are no Claude Code logs on this computer yet/))
  await t.test('own logs, old server',async t=>assert.match(await open(t,parseCodex(single),[],'',{ old:true }),/Restart the local server to see the checks/))
})
