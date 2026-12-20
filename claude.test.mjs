import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readdir, readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { readClaude } from './claude.mjs'
import { readClaudeQuota } from './claude-quota.mjs'
import { attachClaudeQuota } from './usage.mjs'

test('Claude calls match distinct usage records across local transcripts', async t => {
  const root = join(homedir(), '.claude', 'projects')
  const expected = new Map()
  // Independently read the full assistant rows, ignoring how turns were grouped.
  for (const path of await readdir(root, {recursive:true})) {
    if (!path.endsWith('.jsonl')) continue
    const source = await readFile(join(root,path), 'utf8')
    for (const line of source.split('\n')) {
      if (!/"type"\s*:\s*"assistant"/.test(line)) continue
      const row = JSON.parse(line)
      if (row.type !== 'assistant') continue
      const m = row.message, u = m.usage
      const split = [u.cache_read_input_tokens, u.cache_creation_input_tokens, u.input_tokens, u.output_tokens]
      if (!split.some(Boolean)) continue
      if (expected.has(m.id)) assert.deepEqual(split,expected.get(m.id))
      else expected.set(m.id,split)
    }
  }
  const entries = await readClaude()
  const turns = entries.flatMap(e => e.turns)
  assert.ok(expected.size)
  t.diagnostic(JSON.stringify({ entries:entries.length, turns:turns.length, calls:expected.size }))
  for (const entry of entries) {
    assert.equal(entry.usage.total, entry.turns.reduce((n,t) => n+t.usage.total,0))
    assert.ok(entry.end >= entry.start)
    for (const turn of entry.turns) {
      const u = turn.usage
      assert.equal(u.total,u.carried+u.write+u.fresh+u.output)
      assert.equal(u.total,turn.calls.reduce((n,c) => n+c.usage.total,0))
      for (const { id,usage } of turn.calls) {
        assert.deepEqual([usage.carried,usage.write,usage.fresh,usage.output],expected.get(id),id)
        expected.delete(id)
      }
    }
  }
  assert.equal(expected.size,0,'Missing Claude calls')
  await t.test('Claude quota stays within the recorded session and turn', async check => {
    const samples = await readClaudeQuota()
    attachClaudeQuota(entries, samples)
    if (!samples.length) {
      assert.ok(turns.every(turn => !turn.readings.length))
      return check.skip('No Claude status-line samples captured yet')
    }
    const matched = new Set()
    for (const entry of entries) {
      for (const turn of entry.turns) {
        for (const sample of turn.readings) {
          assert.equal(sample.session,entry.id)
          assert.ok(sample.time >= turn.start && sample.time <= turn.end + 1000)
          assert.ok(!matched.has(sample))
          matched.add(sample)
        }
      }
    }
    check.diagnostic(`${matched.size} of ${samples.length} readings matched turns`)
    for (const sample of samples) {
      if (matched.has(sample)) continue
      assert.ok(!entries.some(e => e.id === sample.session &&
        e.turns.some(t => t.start <= sample.time && sample.time <= t.end)))
    }
  })
})
