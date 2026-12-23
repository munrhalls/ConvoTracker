import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { parseCodex, readCodex } from '../../codex.mjs'
import { codexLog } from '../../log-codex.mjs'
import { encode, sameTurns } from '../helpers.mjs'

// Record shapes as found in real Codex logs. No text is real.
const at = s => new Date(Date.UTC(2026,0,1,10,0,s)).toISOString()
const event = (s,type,more) => ({ type:'event_msg', timestamp:at(s), payload:{ type, ...more } })
const item = (s,type,more) => ({ type:'response_item', timestamp:at(s), payload:{ type, ...more } })
const says = (s,phase,text) => item(s,'message',{ role:'assistant', phase, content:[{ type:'output_text', text }] })
const asks = (s,text) => event(s,'item_completed',{ item:{ type:'UserMessage', content:[{ type:'text', text }] } })
const none = { input_tokens:0, cached_input_tokens:0, cache_write_input_tokens:0, output_tokens:0, reasoning_output_tokens:0, total_tokens:0 }
// Writes a log and keeps Codex's own running counters, as Codex does.
function log(...list) {
  let thread = { ...none }, turn, id, n = 0
  const add = (a,b) => Object.fromEntries(Object.keys(none).map(k => [k,a[k]+b[k]]))
  return encode([{ type:'session_meta', timestamp:at(0), payload:{ id:'s', cwd:'/x/shop' } },...list.map(row => {
    if (row.payload?.type === 'task_started') { id = row.payload.turn_id; turn = { ...none } }
    if (!row.call) return row
    const [input,cached,output,reasoning] = row.call
    const usage = { ...none, input_tokens:input, cached_input_tokens:cached, output_tokens:output, reasoning_output_tokens:reasoning, total_tokens:input+output }
    thread = add(thread,usage)
    turn = add(turn,usage)
    return { type:'token_usage_record', timestamp:at(row.s), payload:{ turn_id:id, response_id:'r'+(++n), usage, turn_token_usage:turn, thread_token_usage:thread } }
  })])
}
const start = (s,turn_id) => event(s,'task_started',{ turn_id })
const call = (s,...counts) => ({ s, call:counts })
const read = (...list) => {
  const text = log(...list), findings = [], entries = parseCodex(text,findings)
  assert.deepEqual(findings,[])
  // The second reader must find the same turns in every one of these cases.
  sameTurns(entries.flatMap(e => e.turns),codexLog(text),c => c.evidence.responseId)
  return entries
}

test('a turn keeps its prompt, model, tools and final answer',() => {
  const [entry] = read(start(0,'a'),{ type:'turn_context', timestamp:at(1), payload:{ model:'gpt-x', effort:'high' } },asks(2,'Fix it\nplease'),
    item(3,'reasoning',{ summary:[] }),item(4,'function_call',{ name:'shell', arguments:'{"cmd":"ls -a\\nmore"}' }),item(4,'custom_tool_call',{ name:'patch', input:'line 1\nline 2' }),call(5,100,40,10,3),
    says(6,'commentary','Working'),says(7,'final_answer','Done'),says(7,'commentary','Bye'),call(8,120,100,5,0),event(9,'task_complete',{ turn_id:'a' }))
  const [turn] = entry.turns
  assert.deepEqual([entry.project,entry.title,turn.prompt,turn.model,turn.effort,turn.result],['shop','Fix it','Fix it\nplease','gpt-x','high','Done'])
  assert.deepEqual([turn.start,turn.end],[Date.parse(at(2)),Date.parse(at(9))])
  assert.deepEqual(turn.calls.map(c => c.tools),[[{ name:'shell', argument:'ls -a' },{ name:'patch', argument:'line 1' }],[]])
  assert.deepEqual(turn.usage,{ carried:140, write:0, fresh:80, output:15, reasoning:3, total:235 })
})

test('the answer in task_complete wins, and a stopped turn is marked',() => {
  const [entry] = read(start(0,'a'),asks(1,'hi'),call(2,10,0,5,0),says(3,'final_answer','Half'),event(4,'task_complete',{ last_agent_message:'Whole' }),
    start(5,'b'),asks(6,'more'),call(7,20,10,5,0),event(8,'turn_aborted',{ reason:'interrupted' }))
  assert.deepEqual(entry.turns.map(t => [t.result,Boolean(t.aborted)]),[['Whole',false],['',true]])
})

test('compaction belongs to the call before it and costs nothing extra',() => {
  const [entry] = read(start(0,'a'),asks(1,'hi'),call(2,10,0,5,0),{ type:'compacted', timestamp:at(3), payload:{ message:'' } },call(4,20,10,5,0))
  assert.deepEqual(entry.turns[0].calls.map(c => Boolean(c.compaction)),[true,false])
  assert.equal(entry.usage.total,40)
})

test('fifteen quiet minutes start a new conversation',() => {
  const turns = pause => read(start(0,'a'),asks(0,'one'),call(1,10,0,5,0),start(1+pause,'b'),asks(1+pause,'two'),call(2+pause,20,10,5,0))
  assert.deepEqual(turns(899).map(e => e.turns.length),[2])
  assert.deepEqual(turns(900).map(e => [e.turns.length,e.usage.total]),[[1,15],[1,25]])
})

test('a record after the end of a turn changes nothing',() => {
  const turn = [start(0,'a'),asks(1,'hi'),call(2,10,0,5,0),event(3,'task_complete',{ turn_id:'a' })]
  assert.deepEqual(read(...turn,event(60,'thread_settings_applied',{}))[0],read(...turn)[0])
})

test('the log of a subagent keeps its own ID, not that of its parent',() => {
  const lines = log(start(0,'a'),asks(1,'hi'),call(2,10,0,5,0)).split('\n').map(line => JSON.parse(line))
  for (const { type, payload } of lines) if (type === 'token_usage_record') payload.thread_id = 's'
  lines.splice(1,0,{ type:'session_meta', timestamp:at(0), payload:{ id:'parent', cwd:'/y/other' } })
  const text = encode(lines), [entry] = parseCodex(text)
  assert.deepEqual([entry.id,entry.project,entry.forkedFrom,codexLog(text).id],['s','shop','parent','s'])
})

test('limit readings keep Codex windows and leave other limits out',() => {
  const limits = (s,limit_id,used_percent,window_minutes=300) => event(s,'token_count',{ info:null, rate_limits:{ limit_id, primary:{ used_percent, window_minutes, resets_at:2000 }, secondary:{ used_percent:7, window_minutes:10080, resets_at:3000 } } })
  const [entry] = read(start(0,'a'),asks(1,'hi'),call(2,10,0,5,0),limits(3,'codex',12),limits(4,'other',90),limits(5,undefined,13,60))
  assert.deepEqual(entry.turns[0].readings,[
    { time:Date.parse(at(3)), primary:{ used:12, reset:2000000 }, secondary:{ used:7, reset:3000000 } },
    { time:Date.parse(at(5)), secondary:{ used:7, reset:3000000 } }])
})

test('logs in dated folders are read, other files are not',async t => {
  const home = mkdtempSync(join(tmpdir(),'codex-')), day = join(home,'sessions/2026/01/01')
  t.after(() => { delete process.env.CODEX_HOME; rmSync(home,{ recursive:true }) })
  mkdirSync(day,{ recursive:true })
  process.env.CODEX_HOME = home
  const text = log(start(0,'a'),asks(1,'hi'),call(2,10,0,5,0))
  writeFileSync(join(day,'rollout-1.jsonl'),text)
  writeFileSync(join(day,'other.jsonl'),text)
  assert.deepEqual((await readCodex()).map(e => e.usage.total),[15])
})
