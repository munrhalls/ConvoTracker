import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readCodex } from '../../codex.mjs'
import { codexCalls } from '../helpers.mjs'
import { compareWithLogs, folder } from './compare.mjs'

const root = folder(process.env.CODEX_HOME,'.codex','sessions')
test('every Codex call on this computer equals its log lines and Codex’s own turn counters',{ skip:root.missing },async t => {
  const entries = await compareWithLogs(t,root.path,/rollout-[^/]*\.jsonl$/,readCodex,codexCalls,call => call.evidence.responseId)
  for (const { turns } of entries) for (const turn of turns) {
    const counter = turn.calls.findLast(c => c.evidence.turn)?.evidence.turn
    if (counter) assert.equal(turn.usage.total,counter.total_tokens)
  }
})
