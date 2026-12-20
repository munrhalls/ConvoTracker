import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readdir, readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join, basename } from 'node:path'
import { parseCodex } from './codex.mjs'

test('local Codex turns and entries reconcile with provider counters', async t => {
  const root = join(homedir(), '.codex', 'sessions')
  let traces = 0, calls = 0, compactions = 0
  for (const path of await readdir(root, {recursive:true})) {
    if (!/^rollout-.*\.jsonl$/.test(basename(path))) continue
    const source = await readFile(join(root,path), 'utf8')
    const entries = parseCodex(source)
    const turns = entries.flatMap(e => e.turns)
    const records = source.split('\n').filter(line => line.includes('"token_usage_record"') && line.endsWith('}'))
      .map(line => JSON.parse(line)).filter(r => r.type === 'token_usage_record').map(r => r.payload)
    if (!records.length) continue
    const totals = new Map(records.map(r => [r.turn_id,r.turn_token_usage.total_tokens]))
    const compacted = turns.flatMap(t => t.calls).filter(c => c.compaction)
    const markers = source.split('\n').filter(line => line.includes('"type":"compacted"') && line.endsWith('}'))
    assert.equal(compacted.length, markers.length, path)
    assert.equal(entries.reduce((s,e) => s+e.usage.total,0), records.at(-1).thread_token_usage.total_tokens, path)
    for (const e of entries) {
      assert.equal(e.usage.total, e.turns.reduce((s,v) => s+v.usage.total,0))
      for (const turn of e.turns) {
        const u = turn.usage
        assert.equal(u.carried+u.write+u.fresh+u.output, u.total)
        assert.equal(u.total, totals.get(turn.id) ?? 0, path + ' ' + turn.id)
      }
    }
    traces++
    calls += records.length
    compactions += compacted.length
  }
  assert.ok(traces > 0, 'No Codex traces with per-response counters')
  t.diagnostic(JSON.stringify({ traces, calls, compactions }))
})
