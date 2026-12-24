import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { readClaude, transcript } from '../../claude.mjs'
import { claudeLog } from '../../log-claude.mjs'
import { encode, sameTurns } from '../helpers.mjs'

// Each case is a record order found in real Claude Code logs. No text is real.
const at = s => new Date(Date.UTC(2026,0,1,10,0,s)).toISOString()
const user = (s,content,more={}) => ({ type:'user', timestamp:at(s), message:{ role:'user', content }, ...more })
const typed = (s,text) => user(s,text,{ promptSource:'typed' })
const result = s => user(s,[{ type:'tool_result', tool_use_id:'t', content:'x' }])
const answer = (id,s,more={}) => ({ type:'assistant', uuid:'u'+id, timestamp:at(s), message:{ id, model:'m', content:[{ type:'text', text:'ok' }],
  usage:{ input_tokens:1, cache_creation_input_tokens:2, cache_read_input_tokens:3, output_tokens:4, output_tokens_details:{ thinking_tokens:0 }, cache_creation:{ ephemeral_1h_input_tokens:2, ephemeral_5m_input_tokens:0 } } }, ...more })
const done = s => ({ type:'system', subtype:'turn_duration', timestamp:at(s) })
function read(...rows) {
  const findings = []
  const bytes = Buffer.from(rows.map(r => typeof r === 'string' ? r : JSON.stringify(r)).join('\n')), { turns } = transcript(bytes,'s',findings)
  // The second reader must find the same turns in every one of these cases.
  sameTurns(turns,claudeLog(bytes,'s'),c => c.id)
  return { turns:turns.map(t=>[t.prompt,(t.start-Date.parse(at(0)))/1000,(t.end-Date.parse(at(0)))/1000,t.calls.length,Boolean(t.continued)]), rules:findings.map(f=>f.rule) }
}

test('an answer to a !command starts at the command',()=>{
  const bash = [user(10,'<bash-input>ls -a</bash-input>',{ rowSource:'local' }),user(12,'<bash-stdout>x</bash-stdout>',{ rowSource:'local', turnOrigin:'human' })]
  assert.deepEqual(read(typed(0,'hi'),answer('a',1),done(2),...bash,answer('b',14)),
    { turns:[['hi',0,1,1,false],['! ls -a',10,14,1,false]], rules:[] })
  assert.equal(read(typed(0,'hi'),answer('a',1),done(2),...bash).turns.length,1)
  assert.deepEqual(read(...bash,typed(20,'next'),answer('b',21)).turns,[['next',20,21,1,false]])
})

test('a long first answer stays with its prompt',()=>{
  assert.deepEqual(read(typed(0,'hi'),answer('a',1000)),{ turns:[['hi',0,1000,1,false]], rules:[] })
})

test('a long wait inside a turn continues it without an alarm',()=>{
  assert.deepEqual(read(typed(0,'hi'),answer('a',1),result(2000),answer('b',2003)),
    { turns:[['hi',0,1,1,false],['',2000,2003,1,true]], rules:[] })
  assert.deepEqual(read(typed(0,'hi'),answer('a',1),done(2),answer('b',2003)).rules,['orphan-usage'])
})

test('a damaged line inside a turn does not split it, and one that hides a prompt does',()=>{
  const id = { promptId:'p1' }, cut = '{"type":"message","role":"assistant","content":[{"type":"thinking","thinking":"half a li'
  const rows = [user(0,'hi',{ promptSource:'typed', ...id }),answer('a',1),{ ...result(2),...id },cut,answer('b',4),{ ...result(5),...id },answer('c',6),done(7)]
  assert.deepEqual(read(...rows),{ turns:[['hi',0,6,3,false]], rules:['invalid-json'] })
  // The next prompt has the same ID, as in some logs. It still starts a turn.
  assert.deepEqual(read(rows[0],answer('a',1),cut,user(3,'next',{ promptSource:'typed', ...id }),answer('b',4)).turns,[['hi',0,1,1,false],['next',3,4,1,false]])
  const findings = [], other = transcript(Buffer.from(rows.map(r => typeof r === 'string' ? r : JSON.stringify(r.promptId && r !== rows[0] ? { ...r, promptId:r.timestamp===at(5) ? 'p2' : 'p1' } : r)).join('\n')),'s',findings)
  assert.deepEqual([other.turns.length,findings.map(f=>f.rule)],[2,['invalid-json','orphan-usage']])
})

test('a slash command sent by a program keeps its name',()=>{
  const text = '<command-message>x</command-message><command-name>/x</command-name><command-args>1</command-args>'
  assert.deepEqual(read(user(0,text,{ rowSource:'local', turnOrigin:'sdk' }),answer('a',1)),{ turns:[['/x 1',0,1,1,false]], rules:[] })
})

test('a call copied from an earlier session needs no prompt here',()=>{
  assert.deepEqual(read(answer('a',1,{ requestSessionId:'old' })),{ turns:[['',1,1,1,true]], rules:[] })
  assert.deepEqual(read(answer('a',1,{ requestSessionId:'s' })).rules,['orphan-usage'])
})

test('an old !command or pause never explains a later answer without a prompt',()=>{
  const bash = user(10,'<bash-input>ls</bash-input>',{ rowSource:'local' })
  assert.deepEqual(read(bash,typed(20,'next'),answer('a',21),done(22),answer('b',23)).rules,['orphan-usage'])
  assert.deepEqual(read(bash,typed(20,'next'),user(2000,'x',{ isMeta:true }),answer('a',2003)).rules,['orphan-usage'])
  const summary = user(2000,'x',{ isCompactSummary:true })
  assert.deepEqual(read(typed(0,'hi'),answer('a',1),summary,done(2001),answer('b',2002)).rules,['orphan-usage'])
})

const says = (id,s,content,more={}) => { const row = answer(id,s,more); row.message.content = content; return row }
const text = t => ({ type:'text', text:t })
async function scan(t,logs) {
  const folder = mkdtempSync(join(tmpdir(),'claude-'))
  t.after(()=>rmSync(folder,{ recursive:true }))
  for (const [id,rows] of Object.entries(logs)) writeFileSync(join(folder,id+'.jsonl'),encode(rows)+'\n')
  return readClaude([],folder)
}

test('a turn keeps its project, title, tools and answer',async t=>{
  const [entry] = await scan(t,{ s:[typed(0,'Fix it\nplease'),says('a',1,[{ type:'thinking', thinking:'' },{ type:'tool_use', name:'Read', input:{ file_path:'/x/a.js\nmore' } }],{ cwd:'/x/shop', effort:'high' }),
    result(2),says('b',3,[text('Do')]),{ ...says('b',4,[text('ne')]), uuid:'second' }] })
  const [turn] = entry.turns
  assert.deepEqual([entry.project,entry.title,turn.result,turn.model,turn.effort],['shop','Fix it','Done','m',undefined])
  assert.deepEqual(turn.calls.map(c=>[c.tools,c.thinking]),[[[{ name:'Read', argument:'/x/a.js' }],true],[[],false]])
  // A message in two pieces is one call.
  assert.equal(entry.usage.total,20)
})

test('your own title wins over the written one, and that over the prompt',async t=>{
  const written = { type:'ai-title', aiTitle:'Written' }, own = { type:'custom-title', customTitle:'Own' }
  const titles = await scan(t,{ a:[typed(0,'x'),answer('a',1),written], b:[typed(5,'x'),own,answer('b',6),written] })
  assert.deepEqual(titles.map(e=>[e.id,e.title]),[['a','Written'],['b','Own']])
})

test('automatic work counts without a prompt, and the program’s own messages are no prompt',()=>{
  const auto = user(0,'x',{ promptSource:'system', turnOrigin:'task_notification' })
  assert.deepEqual(read(auto,answer('a',1)),{ turns:[['',0,1,1,false]], rules:[] })
  const interrupted = user(5,[text('Stopped')],{ interruptedMessageId:'a' })
  for (const own of [user(5,'x',{ isMeta:true }),user(5,'x',{ isCompactSummary:true }),interrupted])
    assert.equal(read(typed(0,'hi'),answer('a',1),own,answer('b',6)).turns.length,1)
})

test('a turn nobody typed keeps what started it, as the log names it',()=>{
  const started = (text,more) => transcript(Buffer.from([user(0,text,{ promptSource:'system', ...more }),answer('a',1)].map(r=>JSON.stringify(r)).join('\n')),'s').turns.map(t=>[t.prompt,t.startedBy])
  assert.deepEqual(started('<task-notification><summary>Background command "a &amp;&amp; b"\n done</summary></task-notification>',{ turnOrigin:'task_notification' }),[['',{ kind:'task_notification', detail:'"a && b" done' }]])
  assert.deepEqual(started('Your claude.ai usage limit has reset. Continue the task.',{ turnOrigin:'auto_continuation' }),[['',{ kind:'auto_continuation', detail:'limit' }]])
  assert.deepEqual(started('Continue.',{ turnOrigin:'auto_continuation' }),[['',{ kind:'auto_continuation', detail:'' }]])
  assert.deepEqual(started('Another <cross-session-message from="x" from-name="Docs">hi',{ origin:{ kind:'peer' } }),[['',{ kind:'peer', detail:'Docs' }]])
  // A note that arrives while a typed turn runs does not take the turn over.
  const [typedTurn,...rest] = transcript(Buffer.from([typed(0,'hi'),answer('a',1),user(2,'x',{ promptSource:'system', turnOrigin:'peer' }),answer('b',3)].map(r=>JSON.stringify(r)).join('\n')),'s').turns
  assert.deepEqual([typedTurn.prompt,typedTurn.startedBy,typedTurn.calls.length,rest.length],['hi',undefined,2,0])
})

test('a message Claude Code wrote itself is not an AI call',()=>{
  const own = answer('x',2)
  own.message.model = '<synthetic>'
  assert.deepEqual(read(typed(0,'hi'),answer('a',1),own),{ turns:[['hi',0,1,1,false]], rules:[] })
})

test('logs in project folders are read, other files are not',async t=>{
  const folder = mkdtempSync(join(tmpdir(),'claude-'))
  t.after(()=>rmSync(folder,{ recursive:true }))
  mkdirSync(join(folder,'project/deeper'),{ recursive:true })
  const log = id => encode([typed(0,'hi'),answer(id,1)])
  writeFileSync(join(folder,'project/one.jsonl'),log('a'))
  writeFileSync(join(folder,'project/deeper/two.jsonl'),log('b'))
  writeFileSync(join(folder,'project/notes.txt'),log('c'))
  assert.deepEqual((await readClaude([],folder)).map(e=>e.id).sort(),['one','two'])
})

test('a prompt with a picture keeps its text, and tags the program wrote are no prompt',()=>{
  assert.equal(read(typed(0,[{ type:'image' },text('look')]),answer('a',1)).turns[0][0],'look')
  assert.equal(read(typed(0,'hi'),answer('a',1),user(5,'<local-command-stdout>x</local-command-stdout>'),answer('b',6)).turns.length,1)
  assert.deepEqual(read(user(0,'plain'),answer('a',1)).turns[0][0],'plain')
})

test('a prompt that got no answer yet stays, with nothing counted',async t=>{
  const [entry] = await scan(t,{ s:[typed(0,'hi'),answer('a',1),typed(5,'and?')] })
  assert.deepEqual(entry.turns.map(t=>[t.prompt,t.result,t.calls.length]),[['hi','ok',1],['and?','',0]])
})
