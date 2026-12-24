import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseCodex } from '../../codex.mjs'
import { dayStats, rankConversations, summarize } from '../../summary.mjs'
import { claudeCalls, claudeFixtures, codexCalls, fixture } from '../helpers.mjs'

// What the app shows must be what the log lines say, at every level.
const total = list => list.reduce((a,b) => a+b,0)
const split = u => [u.carried,u.write,u.fresh,u.output]
const add = list => [0,1,2,3].map(i => total(list.map(call => call[i])))
const logs = {
  'Codex, one call': [codexCalls(fixture('single')),() => parseCodex(fixture('single'))],
  'Codex, tool loop': [codexCalls(fixture('tools')),() => parseCodex(fixture('tools'))],
  // The fork repeats a message of the stream. The raw reader counts it once too.
  'Claude Code, stream and fork': [claudeCalls(fixture('claude/stream')+fixture('claude/fork')),claudeFixtures]
}
for (const [name,[raw,read]] of Object.entries(logs)) {
  test(name+': every call, turn, conversation, day and summary equals the log lines',async () => {
    const entries = await read(), found = new Map()
    for (const entry of entries) {
      const lines = entry.turns.map(turn => turn.calls.map(call => {
        const id = call.id ?? call.evidence.responseId
        assert.ok(!found.has(id),'counted twice')
        found.set(id,split(call.usage))
        assert.equal(call.usage.total,total(raw.get(id)))
        return raw.get(id)
      }))
      entry.turns.forEach((turn,i) => assert.deepEqual(split(turn.usage),add(lines[i])))
      assert.deepEqual(split(entry.usage),add(lines.flat()))
      const from = new Date(entry.start).setHours(0,0,0,0)
      assert.deepEqual(split(dayStats([entry],from).usage),add(lines.flat()))
    }
    assert.deepEqual(found,raw)
    const all = add([...raw.values()])
    const ever = { from:0, to:Date.now() }
    assert.deepEqual(split(summarize(entries,ever).usage),all)
    assert.deepEqual(add(rankConversations(entries,ever).map(r => split(r.usage))),all)
  })
}

test('the raw reader counts what is written, by hand',() => {
  assert.deepEqual([...codexCalls(fixture('single')).values()],[[0,0,13365,119]])
  assert.deepEqual([...claudeCalls(fixture('claude/stream')).values()],[[9248,51160,2,46961]])
  assert.equal(codexCalls(fixture('tools')).size,10)
})
