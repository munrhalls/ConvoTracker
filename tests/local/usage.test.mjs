import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { readClaude } from '../../claude.mjs'
import { readCodex } from '../../codex.mjs'
import { FULL, callsOf, limitWindows, weigh } from '../../estimate.mjs'
import { claudeUsage, codexUsage } from '../usage-by-hand.mjs'
import { folder } from './compare.mjs'

const tools = {
  'Claude Code':[folder(process.env.CLAUDE_CONFIG_DIR,'.claude','projects'),/\.jsonl$/,claudeUsage,async () => { const logs = []; return { entries:await readClaude([],undefined,logs), hits:logs.flatMap(l => l.hits ?? []) } },call => call.id],
  Codex:[folder(process.env.CODEX_HOME,'.codex','sessions'),/^(?:.*[\\/])?rollout-.*\.jsonl$/,codexUsage,async () => ({ entries:await readCodex([],[]), hits:[] }),call => call.evidence?.responseId]
}
for (const [provider,[root,name,byHand,read,idOf]] of Object.entries(tools)) test(provider+': usage on this computer equals its log lines times the official price',{ skip:root.missing },async t => {
  // Logs grow while this runs. The app reads first, so the second calculator knows every call it shows.
  const { entries, hits } = await read(), logged = new Map()
  for (const path of readdirSync(root.path,{ recursive:true }).filter(p => name.test(p))) for (const [id,used] of byHand(readFileSync(join(root.path,path),'utf8'))) logged.set(id,used)
  let priced = 0, left = 0
  for (const { call, turn } of entries.flatMap(callsOf)) {
    if (!idOf(call)) continue
    const used = weigh(call,turn,provider)?.reduce((a,b) => a+b)*1e6, expected = logged.get(idOf(call))
    assert.notEqual(expected,undefined,'a call that is not in the logs')
    if (expected === null) { assert.ok(Number.isNaN(used),'a model without an official price has usage'); left++; continue }
    assert.ok(Math.abs(used-expected) <= 1e-9*expected,`${idOf(call)}: ${used} here, ${expected} by hand`)
    priced++
  }
  t.diagnostic(`${priced} calls priced, ${left} without a price`)

  // The proof on the pages names windows of my own logs. Where those logs are, every row must come out again.
  const { windows } = limitWindows(entries,provider,[],hits)
  const same = (a,b,step) => Math.abs(a-b) <= step
  const rows = FULL[provider].flatMap(([,list]) => list), full = windows.filter(w => w.moved>=90)
  const own = rows.filter(([,moved,,used]) => full.some(w => w.moved===moved && same(w.used,used,1)))
  if (!own.length) return t.diagnostic('the windows of the proof are not on this computer')
  for (const [date,moved,tokens,used] of rows) assert.ok(full.some(w => w.moved===moved && same(w.used,used,provider==='Codex' ? 0.6 : 0.06) && same(w.tokens/1e6,tokens,0.06)),
    `${date}: no window with ${moved}%, ${tokens} million tokens and ${used}. Found: ${full.map(w => [w.moved,(w.tokens/1e6).toFixed(2),w.used.toFixed(2)].join(' ')).join(' | ')}`)
  t.diagnostic(`${rows.length} windows of the proof found again`)
})
