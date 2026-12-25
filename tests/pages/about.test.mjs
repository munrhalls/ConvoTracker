import { test } from 'node:test'
import assert from 'node:assert/strict'
import { verify } from '../../accuracy.mjs'
import { about, aboutData } from '../../about.mjs'
import { parts } from '../../about-page.mjs'
import { readClaude } from '../../claude.mjs'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { encode } from '../helpers.mjs'

const folders = { claude:'~/.claude/projects', codex:'~/.codex/sessions' }, at = s => new Date(Date.UTC(2026,11,1,9,0,s)).toISOString()
const rows = name => [{ type:'user', sessionId:name, timestamp:at(0), uuid:name+'p', promptId:name, promptSource:'typed', turnOrigin:'human', message:{ role:'user', content:'<b>Hello</b>' } },
  ...[1,2].map(n => ({ type:'assistant', sessionId:name, timestamp:at(n), uuid:name+n, message:{ id:name+'-'+n, role:'assistant', model:'claude-opus-5-6', content:[{ type:'text', text:'ok' }],
    usage:{ input_tokens:10, cache_read_input_tokens:100, cache_creation_input_tokens:50, output_tokens:20, output_tokens_details:{ thinking_tokens:5 }, cache_creation:{ ephemeral_1h_input_tokens:50, ephemeral_5m_input_tokens:0 } } } }))]
async function scan(t,change = () => {},more = []) {
  const root = mkdtempSync(join(tmpdir(),'about-')), readFindings = [...more], logs = []
  t.after(() => rmSync(root,{ recursive:true }))
  mkdirSync(join(root,'p'))
  for (const name of ['a','b']) writeFileSync(join(root,'p',name+'.jsonl'),encode(rows(name)))
  const entries = await readClaude(readFindings,root,logs)
  change(entries)
  return aboutData({ entries, readFindings, coverage:{ untracked:0 }, accuracy:verify(entries,readFindings,logs) },folders)
}

test('good logs: what was found, and no warning',async t => {
  const data = await scan(t), shown = parts(data)
  assert.deepEqual(data.logs.map(l => [l.name,l.count,l.full,l.some,l.failed]),[['Claude Code',2,2,0,0]])
  assert.match(shown.found,/In 2 Claude Code logs:/)
  assert.match(shown.found,/<b>2<\/b> match and add up[\s\S]*<b>0<\/b> failed a check/)
  assert.deepEqual([shown.problems,shown.gone,shown.untracked,shown.records],['','','',''])
})

test('a wrong number: the log counts as failed, and the conversation is named with a link',async t => {
  const data = await scan(t,entries => { entries.find(e => e.id==='a').turns[0].calls[0].usage.output += 7 }), shown = parts(data)
  assert.deepEqual(data.logs.map(l => [l.count,l.full,l.failed]),[[2,1,1]])
  assert.match(shown.records,/Conversations that failed a check \(1\)/)
  assert.match(shown.records,new RegExp(`href="/conversations/a/${Date.parse(at(0))}">&lt;b&gt;Hello`))
  assert.doesNotMatch(shown.records,/<b>Hello/)
})

test('a call gone from a log that is still here is a warning, and a deleted log is not',async t => {
  const lost = trace => ({ provider:'Claude Code', trace, id:'x-'+trace, rule:'missing-observed-call' })
  const data = await scan(t,undefined,[lost('a'),lost('deleted'),{ ...lost('deleted'), id:'y' }]), shown = parts(data)
  assert.deepEqual([data.missing.map(m => m.id),data.gone],[['x-a'],2])
  assert.match(shown.problems,/1 AI call that was in a log before is gone, although the log is still here/)
  assert.match(shown.gone,/2 AI calls that this app saw before were in such logs/)
  // The deleted log is in no count of failures.
  assert.deepEqual(data.logs.map(l => [l.count,l.failed]),[[2,1]])
})

test('no logs, no history, and calls without an ID are said in words',async () => {
  const empty = { entries:[], accuracy:[], readFindings:[], coverage:{ unavailable:true, untracked:3 } }, shown = parts(aboutData(empty,folders))
  assert.match(shown.found,/No conversation logs were found on this computer yet/)
  assert.match(shown.problems,/could not be read or updated/)
  assert.match(shown.untracked,/3 calls in your logs have no ID/)
  assert.doesNotMatch(Object.values(shown).join(''),/undefined|NaN/)
})

test('every place that the script fills is on the page',async () => {
  const page = await about()
  for (const id of [...Object.keys(parts(aboutData({ entries:[], accuracy:[], readFindings:[], coverage:{} },folders))),'claude','codex']) assert.equal(page.split(`id="${id}"`).length,2,id)
  assert.match(page,/never sends your data off your computer/)
})
