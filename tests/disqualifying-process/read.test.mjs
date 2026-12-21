import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { parseCodex } from '../../codex.mjs'
import { transcript, readClaude } from '../../claude.mjs'

const fixtures = new URL('./fixtures/', import.meta.url)
function rows(name) {
  return readFileSync(new URL(name+'.jsonl', fixtures),'utf8').trimEnd().split('\n').map(JSON.parse)
}
const encode = list => list.map(r => JSON.stringify(r)).join('\n')
const calls = entries => entries.flatMap(e => e.turns.flatMap(t => t.calls))

function codex(list) {
  const findings = []
  const entries = parseCodex(encode(list), findings)
  return { findings, accepted: calls(entries) }
}
function claude(list) {
  const findings = []
  const session = transcript(Buffer.from(encode(list)), 'stream', findings)
  return { findings, accepted: calls([session]) }
}

for (const name of ['single','tools']) {
  test('Codex '+name+' preserves each source line, response ID and usage exactly once', () => {
    const list = rows(name)
    const { findings, accepted } = codex(list)
    assert.deepEqual(findings, [])
    const records = list.flatMap(({type,payload},i) => type === 'token_usage_record'
      ? [{line:i+1, responseId:payload.response_id, usage:payload.usage,
          turn:payload.turn_token_usage, thread:payload.thread_token_usage}] : [])
    assert.ok(records.length)
    assert.deepEqual(accepted.map(c => c.evidence), records)
    assert.equal(accepted.flatMap(c => c.tools).length, list.filter(r => r.type === 'response_item').length)
  })
}

test('Codex detects a deleted middle call at the next cumulative counter', () => {
  const list = rows('tools')
  list.splice(5,1)
  const { findings } = codex(list)
  assert.equal(findings[0].rule, 'thread-total-mismatch')
  assert.equal(findings[0].line, 7)
})

test('Claude stream fragments merge, copied fork history counts once, new work survives', async () => {
  const findings = []
  const entries = await readClaude(findings, fileURLToPath(new URL('claude/',fixtures)))
  const accepted = calls(entries)
  assert.deepEqual(accepted.map(c => c.id), [rows('claude/stream')[1].message.id,rows('claude/fork')[2].message.id])
  assert.deepEqual(accepted[0].evidence, {lines:[2,3],usage:rows('claude/stream')[1].message.usage})
  assert.deepEqual(findings, [{provider:'Claude Code',trace:'fork',line:2,rule:'copied-id',firstTrace:'stream',firstLine:2}])
})

for (const [provider,read,base,line,key] of [
  ['Codex',codex,rows('single').slice(0,3),3,'response_id'],
  ['Claude',claude,rows('claude/stream').slice(0,2),2,'id']
]) {
  const data = r => r.payload ?? r.message
  test(provider+' rejects coercion, negative, fractional, null and unsafe counts in every top-level bucket', () => {
    const fields = Object.keys(data(base.at(-1)).usage).filter(k => k.endsWith('_tokens'))
    assert.ok(fields.length >= 4)
    for (const field of fields) for (const bad of ['4',-1,0.5,null,2**53]) {
      const list = structuredClone(base)
      data(list.at(-1)).usage[field] = bad
      const { findings, accepted } = read(list)
      assert.equal(accepted.length,0)
      assert.deepEqual([findings[0].rule,findings[0].field,findings[0].line],['invalid-count',field,line])
    }
  })
  test(provider+' distinguishes missing identity, missing usage, missing counts and schema drift', () => {
    for (const [change,rule] of [
      [r => delete r[key],'missing-id'],
      [r => delete r.usage,'invalid-usage'],
      [r => delete r.usage.input_tokens,'missing-count'],
      [r => r.usage.extra_tokens = 1,'unknown-token-field']
    ]) {
      const list = structuredClone(base)
      change(data(list.at(-1)))
      const { findings, accepted } = read(list)
      assert.equal(findings[0].rule,rule)
      assert.equal(findings[0].line,line)
      assert.equal(accepted.length,rule === 'unknown-token-field' ? 1 : 0)
    }
  })
  test(provider+' distinguishes replay from conflicting counts without double counting', () => {
    const copy = structuredClone(base.at(-1))
    for (const rule of ['duplicate-id','conflicting-id']) {
      if (rule === 'conflicting-id') data(copy).usage.output_tokens++
      const { findings, accepted } = read([...base,copy])
      assert.equal(accepted.length,1)
      assert.equal(findings[0].rule,rule)
      assert.equal(findings[0].line,line+1)
    }
  })
  test(provider+' reports usage without a matching turn even when no entry survives', () => {
    const { findings, accepted } = read([base.at(-1)])
    assert.equal(findings[0].rule,'orphan-usage')
    assert.equal(findings[0].line,1)
    assert.equal(accepted.length,provider === 'Claude' ? 1 : 0)
  })
}

test('Codex mismatched turn IDs cannot attach to the open turn', () => {
  const list = rows('single')
  list[2].payload.turn_id = 'different'
  const { findings, accepted } = codex(list)
  assert.equal(findings[0].rule,'orphan-usage')
  assert.equal(accepted.length,0)
})

test('Claude checks nested thinking counts and unknown fields', () => {
  const list = rows('claude/stream').slice(0,2)
  const details = list[1].message.usage.output_tokens_details
  details.hidden_tokens = 12
  assert.equal(claude(list).findings[0].field,'output_tokens_details.hidden_tokens')
  details.thinking_tokens = -1
  assert.equal(claude(list).accepted.length,0)
})

test('Renamed usage record types do not disappear without a finding', () => {
  for (const [read,list] of [[codex,rows('single').slice(0,3)],[claude,rows('claude/stream').slice(0,2)]]) {
    list.at(-1).type = 'new_record'
    assert.equal(read(list).findings[0].rule,'unmatched-usage')
  }
})

test('Codex legacy quota repeats cannot create extra calls or imply modern ID coverage', () => {
  const list = rows('single').slice(0,3)
  const record = list.pop()
  const info = {last_token_usage:record.payload.usage,total_token_usage:record.payload.thread_token_usage}
  const event = {type:'event_msg',timestamp:record.timestamp,payload:{type:'token_count',info}}
  const { findings, accepted } = codex([...list,event,event])
  assert.deepEqual(findings.map(f => f.rule),['legacy-counter'])
  assert.equal(accepted.length,1)
  assert.equal(accepted[0].evidence.line,3)
  assert.deepEqual(codex([...list,record,event]).findings,[])
})

test('Interrupted writes stay visible and physical line numbers include blank lines', () => {
  for (const [input,read] of [
    [rows('single'),(s,f) => parseCodex(s,f)],
    [rows('claude/stream'),(s,f) => transcript(Buffer.from(s),'stream',f)]
  ]) {
    const findings = []
    read(encode(input)+'\n\n{"type":"assistant",', findings)
    assert.deepEqual(findings.map(f => [f.rule,f.line]),[['incomplete-line',input.length+2]])
  }
})

test('Moving one fresh token to cache keeps the total but contradicts both Codex counters', () => {
  const list = rows('single')
  list[2].payload.usage.cached_input_tokens++
  const { findings, accepted } = codex(list)
  assert.equal(accepted[0].usage.total, list[2].payload.thread_token_usage.total_tokens)
  assert.deepEqual(findings.map(f => [f.rule,f.field,f.line,f.calculated,f.reported]), [
    ['thread-component-mismatch','cached_input_tokens',3,1,0],
    ['turn-component-mismatch','cached_input_tokens',3,1,0]
  ])
})

for (const scope of ['turn','thread']) {
  test('Codex detects missing, invalid and contradictory '+scope+' counters independently for every field', () => {
    const base = rows('single')
    const name = scope+'_token_usage'
    for (const field of Object.keys(base[2].payload.usage)) {
      for (const bad of [undefined,null,-1,0.5,'0',2**53,'mismatch']) {
        const list = structuredClone(base)
        const counter = list[2].payload[name]
        counter[field] = bad === 'mismatch' ? counter[field]+1 : bad
        const { findings, accepted } = codex(list)
        const mismatch = scope+(field === 'total_tokens' ? '-total-mismatch' : '-component-mismatch')
        const rule = bad === undefined ? 'missing-counter' : bad === 'mismatch' ? mismatch : 'invalid-counter'
        assert.deepEqual(findings.map(f => [f.rule,f.scope,f.field]),[[rule,scope,field]])
        assert.equal(accepted.length,1)
      }
    }
    delete base[2].payload[name]
    assert.deepEqual(codex(base).findings.map(f => [f.rule,f.scope]),[['missing-counter',scope]])
  })
}

test('Codex resets turn counters while keeping thread history across task boundaries', () => {
  const list = rows('single')
  const [start,record,end] = structuredClone(list.slice(1))
  for (const row of [start,record,end]) row.payload.turn_id = 'next'
  record.payload.response_id = 'another'
  const thread = record.payload.thread_token_usage
  for (const field of Object.keys(thread)) thread[field] *= 2
  list.push(start,record,end)
  assert.deepEqual(codex(list).findings,[])
  record.payload.turn_token_usage.output_tokens++
  assert.deepEqual(codex(list).findings.map(f => [f.rule,f.line]),[['turn-component-mismatch',6]])
})

test('Codex reports absent source components even when both counters say zero', () => {
  const list = rows('single')
  delete list[2].payload.usage.reasoning_output_tokens
  assert.deepEqual(codex(list).findings.map(f => [f.rule,f.field]),[['missing-count','reasoning_output_tokens']])
})

test('Codex distinguishes cache writes from reads and keeps reasoning inside output', () => {
  const list = rows('single')
  const p = list[2].payload
  for (const counts of [p.usage,p.turn_token_usage,p.thread_token_usage]) {
    counts.cache_write_input_tokens = 2
    counts.cached_input_tokens = 3
    counts.reasoning_output_tokens = 4
  }
  assert.deepEqual(codex(list).findings,[])
  p.usage.cached_input_tokens--
  p.usage.cache_write_input_tokens++
  p.usage.reasoning_output_tokens--
  for (const scope of ['turn','thread']) {
    const changed = codex(list).findings.filter(f => f.scope === scope)
    assert.deepEqual(changed.map(f => f.field),['cached_input_tokens','cache_write_input_tokens','reasoning_output_tokens'])
  }
})

test('Malformed or unfamiliar counter shapes remain visible', () => {
  const list = rows('single')
  list[2].payload.thread_token_usage = []
  list[2].payload.turn_token_usage.other_tokens = 4
  assert.deepEqual(codex(list).findings.map(f => [f.rule,f.scope,f.field]),[
    ['invalid-counter','thread',undefined],
    ['unknown-token-field','turn','other_tokens']
  ])
})

function streamWith(change) {
  const list = rows('claude/stream')
  for (const row of list.slice(1)) change(row.message.usage)
  const { findings, accepted } = claude(list)
  assert.equal(accepted.length,1)
  assert.deepEqual(accepted[0].evidence,{lines:[2,3],usage:list[1].message.usage})
  return { call:accepted[0], issues:findings.map(f => [f.line,f.rule,f.field]) }
}

test('Claude cache lifetimes must account for writes exactly once per merged call', () => {
  for (const delta of [1,-1]) {
    const { call, issues } = streamWith(u => u.cache_creation.ephemeral_1h_input_tokens += delta)
    assert.equal(call.usage.total,107371)
    assert.deepEqual(issues,[[2,'cache-creation-mismatch','cache_creation_input_tokens']])
  }
  assert.deepEqual(streamWith(u => {
    u.cache_creation.ephemeral_1h_input_tokens--
    u.cache_creation.ephemeral_5m_input_tokens++
  }).issues,[])
})

test('Claude thinking can equal output but cannot exceed it or make an answer negative', () => {
  const { call, issues } = streamWith(u => u.output_tokens_details.thinking_tokens = u.output_tokens+1)
  assert.equal(call.usage.total,107371)
  assert.deepEqual(issues,[[2,'invalid-split','output_tokens_details.thinking_tokens']])
  assert.equal(call.thinkingTokens,undefined)
  assert.deepEqual(streamWith(u => u.output_tokens_details.thinking_tokens = u.output_tokens).issues,[])
})

test('Claude missing component evidence differs from measured zero and contradictory counts', () => {
  for (const field of ['cache_read_input_tokens','cache_creation_input_tokens',
    'cache_creation.ephemeral_1h_input_tokens','cache_creation.ephemeral_5m_input_tokens',
    'output_tokens_details.thinking_tokens']) {
    const [parent,child] = field.split('.')
    const { issues } = streamWith(u => child ? delete u[parent][child] : delete u[parent])
    assert.deepEqual(issues,[[2,'missing-count',field]])
  }
  const { call, issues } = streamWith(u => {
    delete u.output_tokens_details
    delete u.cache_creation
  })
  assert.equal(call.thinkingTokens,undefined)
  assert.deepEqual(issues,[[2,'missing-count','cache_creation'],[2,'missing-count','output_tokens_details.thinking_tokens']])
  assert.deepEqual(streamWith(u => u.output_tokens_details.thinking_tokens = 0).issues,[])
})

test('Claude incomplete cache details still cannot exceed all writes', () => {
  const { issues } = streamWith(u => {
    delete u.cache_creation.ephemeral_5m_input_tokens
    u.cache_creation.ephemeral_1h_input_tokens++
  })
  assert.deepEqual(issues,[[2,'missing-count','cache_creation.ephemeral_5m_input_tokens'],
    [2,'cache-creation-mismatch','cache_creation_input_tokens']])
})
