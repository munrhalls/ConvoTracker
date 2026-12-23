import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { parseCodex } from '../codex.mjs'
import { readClaude, transcript } from '../claude.mjs'
import { verify } from '../accuracy.mjs'
import { claudeLog } from '../log-claude.mjs'
import { codexLog } from '../log-codex.mjs'

const fixtures = new URL('./fixtures/',import.meta.url)
export const fixture = name => readFileSync(new URL(name+'.jsonl',fixtures),'utf8')
export const rows = name => fixture(name).trimEnd().split('\n').map(JSON.parse)
export const encode = list => typeof list === 'string' ? list : list.map(r => JSON.stringify(r)).join('\n')
export const calls = entries => entries.flatMap(e => e.turns.flatMap(t => t.calls))
export const claudeFolder = fileURLToPath(new URL('claude/',fixtures))
export const claudeFixtures = (findings=[]) => readClaude(findings,claudeFolder)

// Call ID -> [cached context, cache write, new input, output], as the second reader finds them.
const counts = log => new Map([...log.calls].map(([id,call]) => [id,call.counts]))
export const claudeCalls = text => counts(claudeLog(Buffer.from(text)))
export const codexCalls = text => counts(codexLog(text))

// Both readers must put the same calls in the same turns, with the same start and end.
export function sameTurns(turns,log,idOf) {
  const shape = (t,ids) => ({ start:t.start, end:t.end, ids })
  assert.deepEqual(log.turns.filter(t => t.calls.length).map(t => shape(t,t.calls.map(c => c.id))),
    turns.filter(t => t.calls.length).map(t => shape(t,t.calls.map(idOf))),'the second reader finds other turns')
}

// For made-up entries without a log: the log that their evidence describes.
export function logsOf(entries) {
  const logs = new Map()
  for (const { provider, id, turns } of entries) {
    const key = provider+id, codex = provider === 'Codex'
    if (!logs.has(key)) logs.set(key,{ provider, id, calls:new Map(), turns:[] })
    const log = logs.get(key)
    for (const t of turns) {
      const turn = { start:t.start, end:t.end, calls:[] }
      log.turns.push(turn)
      for (const c of t.calls) {
        const u = c.evidence?.usage, id = codex ? c.evidence?.responseId : c.id
        if (!u || !id || log.calls.has(id)) continue
        const cached = (codex ? u.cached_input_tokens : u.cache_read_input_tokens) ?? 0, write = (codex ? u.cache_write_input_tokens : u.cache_creation_input_tokens) ?? 0
        const counts = [cached,write,codex ? u.input_tokens-cached-write : u.input_tokens,u.output_tokens]
        const call = { id, line:(c.evidence.lines ?? [c.evidence.line])[0], counts, total:codex ? u.total_tokens : counts.reduce((a,b) => a+b,0),
          thinking:codex ? u.reasoning_output_tokens : u.output_tokens_details?.thinking_tokens, tools:c.tools.length, turn }
        log.calls.set(id,call)
        turn.calls.push(call)
      }
    }
  }
  return [...logs.values()]
}
export const check = (entries,findings=[]) => verify(entries,findings,logsOf(entries))

export function codex(list) {
  const findings = []
  const entries = parseCodex(encode(list),findings)
  return { findings, entries, accepted: calls(entries) }
}
export function claude(list) {
  const findings = []
  const session = transcript(Buffer.from(encode(list)),'stream',findings)
  return { findings, turns: session.turns, trace: session.trace, accepted: calls([session]) }
}

// Damaged records that both readers must notice. `base` ends with one good usage
// record on `line`, and `key` is the field that names the call.
export function damagedRecords(provider,read,base,line,key) {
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
  test(provider+' reports usage in a renamed record type', () => {
    const list = structuredClone(base)
    list.at(-1).type = 'new_record'
    assert.equal(read(list).findings[0].rule,'unmatched-usage')
  })
  test(provider+' shows an interrupted write on its real line, blank lines included', () => {
    const { findings } = read(encode(base)+'\n\n{"type":"assistant",')
    assert.deepEqual(findings.map(f => [f.rule,f.line]),[['incomplete-line',line+2]])
  })
}
