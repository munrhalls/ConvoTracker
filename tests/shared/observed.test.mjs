import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { parseCodex } from '../../codex.mjs'
import { transcript } from '../../claude.mjs'
import { fixture } from '../helpers.mjs'
import { checkObservedCalls } from '../../observed-calls.mjs'

function setup(t) {
  const dir = pathToFileURL(mkdtempSync(join(tmpdir(),'call-history-'))+'/')
  t.after(() => rmSync(dir,{ recursive:true, force:true }))
  const file = new URL('observed-calls.json', dir)
  function scan(entries) {
    const findings = []
    const coverage = checkObservedCalls(entries,findings,dir)
    return { ...coverage, findings }
  }
  return { scan, file }
}

test('A lost final Codex call stays missing across reloads until it returns', t => {
  const { scan, file } = setup(t)
  const source = fixture('tools')
  const complete = parseCodex(source)
  const last = complete[0].turns[0].calls.at(-1).evidence.responseId
  const lines = source.trimEnd().split('\n')
  lines.splice(-2,1)
  const findings = []
  const cut = parseCodex(lines.join('\n'),findings)
  assert.deepEqual(findings,[]) // No later provider counter survives.
  assert.equal(scan(complete).firstScan,true)
  const expected = [{provider:'Codex',trace:complete[0].id,id:last,rule:'missing-observed-call'}]
  assert.deepEqual(scan(cut).findings,expected)
  assert.deepEqual(scan(cut).findings,expected)
  assert.deepEqual(scan(complete).findings,[])
  assert.equal(scan([]).missing,10)
  for (const record of JSON.parse(readFileSync(file))) {
    assert.deepEqual(Object.keys(record).sort(),['id','provider','trace'])
  }
})

test('Replacing an ID at equal cost and call count cannot hide the loss', t => {
  const { scan } = setup(t)
  const entries = parseCodex(fixture('single'))
  scan(entries)
  const call = entries[0].turns[0].calls[0]
  const original = call.evidence.responseId
  call.evidence.responseId = 'replacement'
  assert.equal(scan(entries).findings[0].id,original)
  assert.equal(scan([]).missing,2)
})

test('Claude fragments count once across forks and disappear only when all copies are gone', t => {
  const { scan } = setup(t)
  const {trace,turns} = transcript(Buffer.from(fixture('claude/stream')),'stream')
  assert.equal(scan([]).firstScan,true) // No evidence before the first observation.
  scan([{ ...trace,turns }])
  assert.equal(scan([{ ...trace,id:'copy',turns }]).missing,0)
  const { findings } = scan([])
  assert.deepEqual(findings,[{provider:'Claude Code',trace:'stream',id:turns[0].calls[0].id,rule:'missing-observed-call'}])
})

test('An ID in a different Codex trace cannot conceal a missing call. Legacy calls stay untracked', t => {
  const { scan } = setup(t)
  const entries = parseCodex(fixture('single'))
  scan(entries)
  entries[0].id = 'another'
  assert.equal(scan(entries).missing,1)
  delete entries[0].turns[0].calls[0].evidence.responseId
  assert.equal(scan(entries).untracked,1)
})

test('A subagent call saved under its parent before is not missing now', t => {
  const { scan } = setup(t)
  const [entry] = parseCodex(fixture('single'))
  scan([{ ...entry, id:'parent' }])
  assert.deepEqual(scan([{ ...entry, forkedFrom:'parent' }]).findings,[])
  assert.deepEqual(scan([{ ...entry, forkedFrom:'parent' }]).findings,[])
  assert.equal(scan([]).missing,2)
})

test('Invalid saved history cannot silently reset the baseline', t => {
  const { scan, file } = setup(t)
  for (const bad of ['{','[{}]']) {
    writeFileSync(file,bad)
    assert.throws(() => scan(parseCodex(fixture('single'))))
    assert.equal(readFileSync(file,'utf8'),bad)
  }
})
