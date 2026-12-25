import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { readClaude } from '../../claude.mjs'
import { readCodex } from '../../codex.mjs'
import { callsOf, weigh } from '../../estimate.mjs'
import { claudeUsage, codexUsage } from '../usage-by-hand.mjs'
import { folder } from './compare.mjs'

const tools = {
  'Claude Code':[folder(process.env.CLAUDE_CONFIG_DIR,'.claude','projects'),/\.jsonl$/,claudeUsage,() => readClaude([],undefined,[]),call => call.id],
  Codex:[folder(process.env.CODEX_HOME,'.codex','sessions'),/^(?:.*[\\/])?rollout-.*\.jsonl$/,codexUsage,() => readCodex([],[]),call => call.evidence?.responseId]
}
for (const [provider,[root,name,byHand,read,idOf]] of Object.entries(tools)) test(provider+': the price of every call on this computer equals its log lines times the official price',{ skip:root.missing },async t => {
  // Logs grow while this runs. The app reads first, so the second calculator knows every call it shows.
  const entries = await read(), logged = new Map()
  for (const path of readdirSync(root.path,{ recursive:true }).filter(p => name.test(p))) for (const [id,used] of byHand(readFileSync(join(root.path,path),'utf8'))) logged.set(id,used)
  let priced = 0, left = 0
  for (const { call, turn } of entries.flatMap(callsOf)) {
    if (!idOf(call)) continue
    const used = weigh(call,turn,provider)?.reduce((a,b) => a+b)*1e6, expected = logged.get(idOf(call))
    assert.notEqual(expected,undefined,'a call that is not in the logs')
    if (expected === null) { assert.ok(Number.isNaN(used),'a model without an official price has dollars'); left++; continue }
    assert.ok(Math.abs(used-expected) <= 1e-9*expected,`${idOf(call)}: ${used} here, ${expected} by hand`)
    priced++
  }
  t.diagnostic(`${priced} calls priced, ${left} without a price`)
})
