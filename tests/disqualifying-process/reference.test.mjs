import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { readClaude, transcript } from '../../claude.mjs'

// Frozen ccusage 20.1.4 daily rows. See README for the isolated replay.
// Columns are input, cache creation, cache read, output and total.
const reference = [
  [4,102320,18496,93922,214742],
  [6,51371,227067,54557,333001]
]

test('Claude differs from ccusage by exactly one repeated usage on each UTC day', async () => {
  const entries = await readClaude([],fileURLToPath(new URL('./fixtures/claude/',import.meta.url)))
  assert.deepEqual(entries.map(e => new Date(e.start).toISOString().slice(0,10)),['2020-01-01','2020-01-02'])
  for (const [i,{ usage }] of entries.entries()) {
    const actual = [usage.fresh,usage.write,usage.carried,usage.output,usage.total]
    assert.deepEqual(reference[i].map((n,j) => n-actual[j]),[2,51160,9248,46961,107371])
  }
})

test('Claude agrees with ccusage on the isolated first fragment', () => {
  const stream = readFileSync(new URL('./fixtures/claude/stream.jsonl',import.meta.url),'utf8')
  const session = transcript(Buffer.from(stream.split('\n').slice(0,2).join('\n')),'stream')
  const u = session.turns[0].calls[0].usage
  assert.deepEqual([u.fresh,u.write,u.carried,u.output,u.total],[2,51160,9248,46961,107371])
})
