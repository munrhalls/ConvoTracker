import { test } from 'node:test'
import assert from 'node:assert/strict'
import { transcript } from '../../claude.mjs'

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
  const { turns } = transcript(Buffer.from(rows.map(r=>JSON.stringify(r)).join('\n')),'s',findings)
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
