import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { parseCodex } from '../../codex.mjs'
import { transcript } from '../../claude.mjs'
import { verify } from '../../accuracy.mjs'
import { conversation, read } from '../../conversation.mjs'
import { claudeLog } from '../../log-claude.mjs'
import { codexLog } from '../../log-codex.mjs'
import { checkPage } from '../../page-check.mjs'
import { checkResult } from '../../summary.mjs'
import { entriesFor, sum } from '../../usage.mjs'
import { encode } from '../helpers.mjs'

// The check that runs in the app: does it notice when the app's own reader is wrong?
// Two made-up logs with the same story. Three turns, a pause of 20 minutes before the last:
// 09:00 two AI calls, 09:05 one, 09:26 two.
const day = 86400000, now = +new Date(2026,11,1,12), at = (minute,second = 0) => new Date(2026,11,1,9,minute,second).toISOString()
const story = [[0,'one',[[10,100,50,20,5],[30,200,40,50,7]]],[5,'two',[[20,310,30,40,3]]],[26,'three',[[11,400,60,21,4],[12,470,70,22,6]]]]

export function claudeRows() {
  let n = 0
  return story.flatMap(([minute,prompt,calls]) => [
    { type:'user', timestamp:at(minute), promptId:prompt, promptSource:'typed', turnOrigin:'human', message:{ content:prompt } },
    ...calls.flatMap(([input,cached,write,output,thinking],i) => { n++
      return [{ type:'assistant', timestamp:at(minute,10*i+5), uuid:'u'+n, message:{ id:'m'+n, model:'model', content:[i ? { type:'text', text:'done' } : { type:'tool_use', name:'Read' }],
        usage:{ input_tokens:input, cache_read_input_tokens:cached, cache_creation_input_tokens:write, output_tokens:output, output_tokens_details:{ thinking_tokens:thinking }, cache_creation:{ ephemeral_1h_input_tokens:write, ephemeral_5m_input_tokens:0 } } } },
      ...(i ? [] : [{ type:'user', timestamp:at(minute,10*i+8), promptId:prompt, message:{ content:[{ type:'tool_result' }] } }])] }),
    { type:'system', subtype:'turn_duration', timestamp:at(minute,30) }])
}
export function codexRows() {
  let n = 0
  const thread = {}, add = (to,u) => { for (const k in u) to[k] = (to[k] ?? 0)+u[k]; return { ...to } }
  return [{ type:'session_meta', timestamp:at(0), payload:{ id:'log', cwd:'/x' } },...story.flatMap(([minute,prompt,calls]) => { const own = {}
    return [{ type:'event_msg', timestamp:at(minute), payload:{ type:'task_started', turn_id:prompt } },
      { type:'event_msg', timestamp:at(minute,1), payload:{ type:'item_completed', item:{ type:'UserMessage', content:[{ text:prompt }] } } },
      ...calls.flatMap(([input,cached,write,output,reasoning],i) => { n++
        const usage = { input_tokens:input+cached+write, cached_input_tokens:cached, cache_write_input_tokens:write, output_tokens:output, reasoning_output_tokens:reasoning, total_tokens:input+cached+write+output }
        return [...(i ? [] : [{ type:'response_item', timestamp:at(minute,3), payload:{ type:'function_call', name:'shell' } }]),
          { type:'token_usage_record', timestamp:at(minute,10*i+5), payload:{ thread_id:'log', turn_id:prompt, response_id:'m'+n, usage, turn_token_usage:add(own,usage), thread_token_usage:add(thread,usage) } }] }),
      { type:'event_msg', timestamp:at(minute,30), payload:{ type:'task_complete' } }] })]
}
const TOOLS = {
  'Claude Code':{ rows:claudeRows, read(rows,findings) {
    const { trace, turns } = transcript(Buffer.from(encode(rows)),'log',findings)
    return entriesFor(trace,turns) }, log:rows => ({ provider:'Claude Code', id:'log', ...claudeLog(Buffer.from(encode(rows)),'log') }) },
  Codex:{ rows:codexRows, read:(rows,findings) => parseCodex(encode(rows),findings), log:rows => ({ provider:'Codex', ...codexLog(encode(rows)) }) }
}
const again = entries => { for (const e of entries) { for (const t of e.turns) t.usage = sum(t.calls); e.usage = sum(e.turns); e.start = e.turns[0].start; e.end = e.turns.at(-1).end } }

// What the app would show when its reader makes one mistake, and the only rules that may see it.
// A mistake in a call is carried into every sum above it, as a real one would be.
const add = (key,n = 1000) => (e,both) => { const c = e[0].turns[0].calls[0]; c.usage[key] += n; if (key!=='reasoning') c.usage.total += n
  if (both) { const u = c.evidence.usage, k = { output:'output_tokens', fresh:'input_tokens' }[key]; if (k) u[k] += n } again(e) }
const MISTAKES = [
  ['output misread, with matching evidence','source-component',e => add('output')(e,true)],
  ['new input misread, with matching evidence','source-component',e => add('fresh')(e,true)],
  ['cached context misread','source-component',add('carried')],
  ['cache write misread','source-component',add('write')],
  ['cached context and new input swapped','source-component',e => { const u = e[0].turns[0].calls[0].usage; [u.carried,u.fresh] = [u.fresh,u.carried]; again(e) }],
  ['total of a call wrong','source-total',e => { e[0].turns[0].calls[0].usage.total++; again(e) }],
  ['tool call lost','tool-count',e => { e[0].turns[0].calls[0].tools = [] }],
  ['last call lost','call-count',e => { e.at(-1).turns[0].calls.pop(); again(e) }],
  ['a whole turn lost','call-count',e => { e[0].turns.pop(); again(e) }],
  ['a whole conversation lost','call-count',e => { e.pop() }],
  ['a call counted twice','call-count',e => { const t = e[0].turns[0]; t.calls.push(t.calls[0]); again(e) }],
  ['a call that is not in the log','call-count',e => { const t = e[0].turns[0]; t.calls.push({ ...structuredClone(t.calls[0]), id:'new', evidence:{ ...t.calls[0].evidence, responseId:'new' } }); again(e) }],
  ['a call in the wrong turn','wrong-turn',e => { const [a,b] = e[0].turns; b.calls.unshift(a.calls.pop()); again(e) }],
  ['two turns joined','wrong-turn',e => { const [a,b] = e[0].turns; a.calls.push(...b.calls); a.end = b.end; e[0].turns.pop(); again(e) }],
  ['turns put on the day before','turn-time',e => { for (const x of e) for (const t of x.turns) { t.start -= day; t.end -= day } again(e) }],
  ['turn start one second late','turn-time',e => { e[0].turns[1].start += 1000 }],
  ['turn end one second late','turn-time',e => { e[0].turns[0].end += 1000 }],
  ['sum of a turn wrong','turn-total',e => { e[0].turns[0].usage.total++ }],
  ['part of a turn wrong','turn-component',e => { const u = e[0].turns[0].usage; u.write--; u.carried++ }],
  ['pause ignored: two conversations joined','wrong-conversation',e => { e[0].turns.push(...e.pop().turns); again(e) }],
  ['one conversation split in two','wrong-conversation',e => { const t = e[0].turns.pop(); e.splice(1,0,{ ...e[0], turns:[t] }); again(e) }],
  ['sum of a conversation wrong','entry-total',e => { e[0].usage.total++ }],
  ['part of a conversation wrong','entry-component',e => { const u = e[0].usage; u.output--; u.fresh++ }],
  ['conversation start wrong','entry-time',e => { e[0].start -= 60000 }],
  ['conversation end wrong','entry-time',e => { e[0].end += 60000 }]
]
const wrong = result => result.issues.filter(i => i.grade==='Disqualified')
// Why each check is needed: a mistake that no other check sees. A wrong total and a wrong part
// come from one check. The output split is an estimate with a guard of its own, so it is left out.
const ALONE = [
  ['source',e => { const u = e[0].turns[0].calls[0].usage; u.carried++; u.fresh-- }],
  ['tool-count',e => { e[0].turns[0].calls[0].tools = [] }],
  ['call-count',e => { e[0].turns[0].calls.pop() }],
  ['wrong-turn',e => { const [a,b] = e[0].turns; b.calls.push(a.calls.pop()) }],
  ['turn',e => { const [a,b] = e[0].turns; a.usage.carried++; a.usage.total++; b.usage.carried--; b.usage.total-- }],
  ['turn-time',e => { e[0].turns[1].start += 1000 }],
  ['turn-time',e => { e[0].turns[0].end += 1000 }],
  ['wrong-conversation',e => { const t = e[0].turns.pop(); e.splice(1,0,{ ...e[0], turns:[t] }); again(e) }],
  ['entry',e => { e[0].usage.total++ }],
  ['entry-time',e => { e[0].start -= 60000 }],
  ['entry-time',e => { e[0].end += 60000 }]
]
const family = rule => rule.replace(/-(total|component)$/,'')

for (const [provider,tool] of Object.entries(TOOLS)) {
  const field = provider==='Codex' ? 'reasoning' : 'thinking'
  const setup = (rows = tool.rows()) => { const findings = [], entries = tool.read(rows,findings); return { entries, findings, logs:[tool.log(rows)] } }
  const run = ({ entries, findings, logs }) => verify(entries,findings,logs,now)

  test(provider+' funnel: a correct log raises no alarm, and every stage compares numbers',() => {
    const made = setup(), [result,...rest] = run(made)
    assert.deepEqual([rest.length,result.issues,made.findings],[0,[],[]])
    assert.deepEqual(made.entries.map(e => e.turns.map(t => t.calls.length)),[[2,1],[2]])
    for (const index of [0,1]) assert.deepEqual(Object.keys(result.compared[index]).sort(),['call','conversation','day','summary','turn'])
    // By hand: each call has 8 numbers and its place in a turn, each turn 7. The conversation has 7, and one check between its two turns.
    assert.deepEqual([result.compared[0].call,result.compared[0].turn,result.compared[0].conversation],[24,17,8])
  })

  for (const [name,rule,plant] of MISTAKES) test(`${provider} funnel notices: ${name}`,() => {
    const made = setup()
    plant(made.entries)
    const found = wrong(run(made)[0])
    assert.ok(found.some(i => i.rule===rule),JSON.stringify(found.map(i => i.rule)))
    // Every wrong number names both values, and a call also its log line.
    for (const i of found) { assert.ok('actual' in i && 'expected' in i,i.rule); if (i.stage==='call') assert.ok(i.line>0) }
  })
  test(provider+' funnel: each check catches a mistake that no other check catches',() => {
    for (const [only,plant] of ALONE) {
      const made = setup()
      plant(made.entries)
      assert.deepEqual([...new Set(wrong(run(made)[0]).map(i => family(i.rule)))].filter(rule => rule!=='invalid-output-allocation'),[only])
    }
  })
  test(provider+' funnel notices: a turn without AI calls that shows tokens',() => {
    const made = setup(), [entry] = made.entries, before = entry.turns[0]
    entry.turns.splice(1,0,{ ...before, start:before.end, calls:[], usage:{ ...sum([]), carried:9, total:9 } })
    const found = wrong(run(made)[0])
    assert.ok(found.some(i => i.rule==='turn-total' && i.turn===2 && i.actual===9 && i.expected===0))
  })
  test(`${provider} funnel notices: thinking misread`,() => {
    const made = setup(), call = made.entries[0].turns[0].calls[0]
    if (provider==='Codex') call.usage.reasoning++
    else call.thinkingTokens++
    const [issue] = wrong(run(made)[0])
    assert.deepEqual([issue.rule,issue.field,issue.actual,issue.expected],['source-component',field,6,5])
  })

  test(provider+': the panel names the wrong number, both values and the log line',() => {
    const made = setup()
    made.entries[0].turns[0].calls[0].usage.output += 1000
    const [result] = run(made), page = conversation(made.entries[0],read('',made.entries[0]),checkResult(result,0))
    const line = made.logs[0].calls.get('m1').line
    assert.match(page,new RegExp(`1 wrong number found[\\s\\S]*Turn 1 · AI call 1 · output<small>A number differs from the log\\.</small></td><td>1,020</td><td>20</td><td>${line}</td>`))
    // The other conversation of the same log stays clean.
    assert.match(conversation(made.entries[1],read('',made.entries[1]),checkResult(result,1)),/✓ No wrong number found\./)
  })

  // The made-up model has no price, so the page is checked both ways: in tokens and in dollars.
  for (const model of [undefined,provider==='Codex' ? 'gpt-6.3-astra' : 'claude-opus-5-6']) {
    const priced = () => { const made = setup(), [result] = run(made); if (model) for (const e of made.entries) for (const t of e.turns) for (const c of [t,...t.calls]) c.model = model
      return { entries:made.entries, log:index => result.turns.filter(t => t.entryIndex===index).map(t => t.log) } }
    const about = provider+(model ? ' in dollars' : ' without a price')

    test(about+': every number on the conversation page is compared, in every view',() => {
      const { entries, log } = priced()
      entries.forEach((entry,index) => {
        for (let turn=1; turn<=entry.turns.length; turn++) for (let call=1; call<=entry.turns[turn-1].calls.length; call++) for (const scope of ['call','turn','conversation']) for (const order of ['costliest','chronological']) {
          const html = conversation(entry,read(`?turn=${turn}&call=${call}&scope=${scope}&order=${order}`,entry)), page = checkPage(html,log(index),entry)
          assert.deepEqual(page.wrong,[])
          assert.ok(page.compared>(model ? 20 : 10),String(page.compared))
        }
      })
    })
    test(about+': one changed number anywhere on the conversation page is noticed',() => {
      const { entries:[entry], log } = priced(), html = conversation(entry,read('',entry))
      let planted = 0
      for (const m of html.matchAll(/(data-n="[^"]+">[^<]*?)(\d)/g)) {
        planted++
        const at = m.index+m[1].length, changed = html.slice(0,at)+(Number(m[2])+1)%10+html.slice(at+1)
        assert.ok(checkPage(changed,log(0),entry).wrong.length,m[0])
      }
      assert.ok(planted>(model ? 20 : 10),String(planted))
      // A number under another label, one that names no source, and a box that is missing.
      if (model) assert.deepEqual(checkPage(html.replace(/<span data-n="sum@\*@\*">([^<]*)<\/span>/,'$1'),log(0),entry).wrong.map(w => w.field),['an amount that says nothing about its source'])
      assert.ok(checkPage(html.replaceAll('data-n="cost@1"','data-n="cost@0"'),log(0),entry).wrong.length)
      assert.ok(checkPage(html.replaceAll(/data-n="cost@0@\d+"/g,'data-n="cost@0@7"'),log(0),entry).wrong.length)
      // A reader that takes a wrong price for right: the counts of the log do not give these dollars.
      if (model) assert.ok(checkPage(html,log(0).map(calls => calls.map(c => c.map((n,i) => i===3 ? n+1000 : n))),entry).wrong.length)
    })
  }
}

// Day and Summaries compute their sums themselves, so here the mistake is in their code.
for (const [name,rule,from,to] of [
  ['Day leaves out a turn','day-total','turns, provider:entry.provider, usage:sum(turns)','turns, provider:entry.provider, usage:sum(turns.slice(1))'],
  ['Day swaps two token types','day-component','turns, provider:entry.provider, usage:sum(turns)','turns, provider:entry.provider, usage:(u => ({ ...u, write:u.fresh, fresh:u.write }))(sum(turns))'],
  ['Day ends at 23:00','day-total','setHours(24,0,0,0)\n  const inside','setHours(9,20,0,0)\n  const inside'],
  ['Day adds up its conversations wrong','day-sum','count, active, usage:sum(cards)','count, active, usage:sum(cards.slice(1))'],
  ['the ranking leaves out a turn','summary-total','return { entry, turns, usage:sum(turns) }','return { entry, turns, usage:sum(turns.slice(1)) }'],
  ['the ranking swaps two token types','summary-component','return { entry, turns, usage:sum(turns) }','return { entry, turns, usage:(u => ({ ...u, write:u.fresh, fresh:u.write }))(sum(turns)) }'],
  ['Summaries add up a period wrong','summary-sum','const usage = sum(turns)\n','const usage = sum(turns.slice(1))\n']
]) for (const [provider,tool] of Object.entries(TOOLS)) test(`${provider} funnel notices: ${name}`,async t => {
  const dir = mkdtempSync(join(tmpdir(),'disqualify-')), root = fileURLToPath(new URL('../../',import.meta.url))
  t.after(() => rmSync(dir,{ recursive:true, force:true }))
  for (const file of ['accuracy.mjs','usage.mjs','read-evidence.mjs']) cpSync(join(root,file),join(dir,file))
  const source = readFileSync(join(root,'summary.mjs'),'utf8').replaceAll('\r\n','\n')
  assert.equal(source.split(from).length,2,'This place moved, correct the test')
  writeFileSync(join(dir,'summary.mjs'),source.replace(from,() => to))
  const { verify } = await import(pathToFileURL(join(dir,'accuracy.mjs')))
  const rows = tool.rows(), found = verify(tool.read(rows,[]),[],[tool.log(rows)],now).flatMap(wrong)
  assert.ok(found.some(i => i.rule===rule),JSON.stringify(found.map(i => i.rule)))
})

test('Day and Summaries are checked with the real functions, across midnight',() => {
  // The last turn starts after midnight: it belongs to the next day, the conversation to both.
  const rows = claudeRows().slice(0,8), shift = +new Date(2026,11,1,23,57)-Date.parse(at(0))
  for (const r of rows) r.timestamp = new Date(Date.parse(r.timestamp)+shift).toISOString()
  const tool = TOOLS['Claude Code'], entries = tool.read(rows,[]), [result] = verify(entries,[],[tool.log(rows)],+new Date(2026,11,2,12))
  assert.deepEqual(result.issues,[])
  assert.equal(entries.length,1)
  // Two days with six numbers each. The periods that hold the turns: 7, not last month.
  assert.deepEqual([result.compared[0].day,result.compared[0].summary],[12,36])
})

test('a copied answer counts in the session that asked for it, and once',() => {
  const rows = claudeRows(), copy = [...rows.slice(0,5).map(r => r.message?.id ? { ...r, requestSessionId:'log' } : r)]
  const tool = TOOLS['Claude Code'], logs = [tool.log(rows),{ provider:'Claude Code', id:'copy', ...claudeLog(Buffer.from(encode(copy)),'copy') }]
  const good = tool.read(rows,[])
  assert.deepEqual(verify(good,[],logs,now).flatMap(wrong),[])
  // Counted in the copy instead.
  const moved = [...good.map(e => ({ ...e, turns:e.turns.map(t => ({ ...t, calls:[...t.calls] })) })),{ ...good[0], id:'copy', turns:[{ ...good[0].turns[0] }] }]
  moved[0].turns.shift()
  again(moved)
  assert.ok(verify(moved,[],logs,now).flatMap(wrong).some(i => i.rule==='wrong-session'))
})

test('a pause of exactly 15 minutes starts a conversation, one second less does not',() => {
  for (const tool of Object.values(TOOLS)) for (const [seconds,count] of [[0,2],[-1,1]]) {
    // The second turn ends at 09:05:30 for Codex. Claude's ends with its tool result, at 09:05:08.
    const rows = tool.rows(), late = tool===TOOLS.Codex ? 30 : 8, shift = Date.parse(at(20,late+seconds))-Date.parse(at(26,tool===TOOLS.Codex ? 1 : 0))
    for (const r of rows) if (r.timestamp>=at(26)) r.timestamp = new Date(Date.parse(r.timestamp)+shift).toISOString()
    const entries = tool.read(rows,[])
    assert.equal(entries.length,count)
    assert.deepEqual(verify(entries,[],[tool.log(rows)],now).flatMap(wrong),[])
  }
})

test('a mistake in one conversation never marks another of the same day',() => {
  const claude = TOOLS['Claude Code'], codex = TOOLS.Codex, a = claude.rows(), b = codex.rows(), entries = [...claude.read(a,[]),...codex.read(b,[])]
  add('output')(entries)
  const results = verify(entries,[],[claude.log(a),codex.log(b)],now)
  assert.ok(wrong(results.find(r => r.provider==='Claude Code')).length)
  assert.deepEqual(wrong(results.find(r => r.provider==='Codex')),[])
})

test('the second Claude reader: pieces of one message, a differing copy of the counts, and a copy without its original',() => {
  const tool = TOOLS['Claude Code'], rows = tool.rows(), last = rows.findLastIndex(r => r.type==='assistant')
  // One more piece of the last message ends the turn later and adds only its tool call.
  rows.splice(last+1,0,{ ...rows[last], uuid:'piece', timestamp:at(26,20), message:{ ...rows[last].message, content:[{ type:'tool_use', name:'Bash' }] } })
  const [result] = verify(tool.read(rows,[]),[],[tool.log(rows)],now), log = tool.log(rows)
  assert.deepEqual(wrong(result),[])
  assert.deepEqual([log.turns.at(-1).end,log.calls.get('m5').tools,log.calls.get('m5').total],[Date.parse(at(26,20)),1,574])
  // The counts of the message win. The copy is compared by claude.mjs.
  const usage = rows[1].message.usage
  usage.iterations = [{ ...usage, output_tokens:99, type:'message' }]
  assert.deepEqual(tool.log(rows).calls.get('m1').counts,[100,50,10,20])
  // Claude Code deletes old logs. Then a copied answer is counted where it is left.
  const copy = tool.rows().map(r => r.message?.id ? { ...r, requestSessionId:'gone' } : r)
  assert.deepEqual(verify(tool.read(copy,[]),[],[tool.log(copy)],now).flatMap(wrong),[])
})

test('the second Codex reader: a repeated record, one of an unknown turn, and a second message before the first AI call',() => {
  const tool = TOOLS.Codex, rows = tool.rows(), first = rows.findIndex(r => r.type==='token_usage_record')
  const asked = structuredClone(rows[first-2])
  asked.timestamp = at(0,2)
  rows.splice(first-1,0,asked)
  assert.deepEqual(verify(tool.read(rows,[]),[],[tool.log(rows)],now).flatMap(wrong),[])
  const repeated = structuredClone(rows[first+1]), unknown = structuredClone(repeated)
  repeated.payload.usage.output_tokens = 999
  Object.assign(unknown.payload,{ turn_id:'unknown', response_id:'other' })
  const log = tool.log([...rows,repeated,unknown])
  assert.deepEqual([log.calls.size,log.calls.get('m1').counts],[5,[100,50,10,20]])
})

test('a counter of Codex that disagrees shows both values',() => {
  const tool = TOOLS.Codex, rows = tool.rows(), findings = []
  rows.findLast(r => r.type==='token_usage_record').payload.thread_token_usage.total_tokens++
  const [issue] = verify(tool.read(rows,findings),findings,[tool.log(rows)],now).flatMap(wrong)
  assert.deepEqual([issue.rule,issue.expected-issue.actual],['thread-total-mismatch',1])
})

test('an old Codex log without a record per call says that it cannot be checked',() => {
  const rows = codexRows().map(r => r.type==='token_usage_record' ? { type:'event_msg', timestamp:r.timestamp, payload:{ type:'token_count', info:{ total_token_usage:r.payload.thread_token_usage, last_token_usage:r.payload.usage } } } : r)
  const entries = TOOLS.Codex.read(rows,[]), [result] = verify(entries,[],[{ ...TOOLS.Codex.log(rows) }],now), check = checkResult(result,0)
  assert.equal(entries.length,2)
  assert.deepEqual([check.source,check.wrong],[false,[]])
  assert.match(conversation(entries[0],read('',entries[0]),check),/could not be checked/)
})
