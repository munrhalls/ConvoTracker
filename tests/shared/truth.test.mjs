import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseCodex } from '../../codex.mjs'
import { compact, dayName, period, view } from '../../costs.mjs'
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
  test(name+': every call, turn, conversation and period equals the log lines',async () => {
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
      // The day of the conversation, as Costs lists it.
      const { from, to } = period(dayName(entry.start)), [row,...more] = view(compact([entry]),{ from, to }).items
      assert.deepEqual([row.tokens,more],[total(lines.flat(2)),[]])
    }
    assert.deepEqual(found,raw)
    const all = add([...raw.values()])
    for (const level of ['conversations','turns','calls']) {
      const shown = view(compact(entries),{ level, zero:true, runs:true })
      assert.deepEqual([shown.total.tokens,total(shown.items.map(i => i.tokens))],[total(all),total(all)])
    }
  })
}

test('the raw reader counts what is written, by hand',() => {
  assert.deepEqual([...codexCalls(fixture('single')).values()],[[0,0,13365,119]])
  assert.deepEqual([...claudeCalls(fixture('claude/stream')).values()],[[9248,51160,2,46961]])
  assert.equal(codexCalls(fixture('tools')).size,10)
})
