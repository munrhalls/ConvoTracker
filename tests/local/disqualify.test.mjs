import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readClaude } from '../../claude.mjs'
import { readCodex } from '../../codex.mjs'
import { verify } from '../../accuracy.mjs'
import { conversation, read as opened } from '../../conversation.mjs'
import { checkPage } from '../../page-check.mjs'
import { folder } from './compare.mjs'

// Every conversation on this computer goes through its funnel, up to the text of its page.
for (const [provider,read,root] of [['Claude Code',readClaude,folder(process.env.CLAUDE_CONFIG_DIR,'.claude','projects')],['Codex',readCodex,folder(process.env.CODEX_HOME,'.codex','sessions')]])
  test(`every ${provider} conversation on this computer passes the check`,{ skip:root.missing },async t => {
    const findings = [], logs = [], entries = provider==='Codex' ? await read(findings,logs) : await read(findings,undefined,logs)
    const results = verify(entries,findings,logs), wrong = [], stages = {}
    for (const r of results) {
      // A damaged log line is a failed check, but not a wrong number.
      wrong.push(...r.issues.filter(i => i.grade==='Disqualified' && i.actual!==undefined).map(i => i.rule+' '+i.field))
      for (const counts of Object.values(r.compared)) for (const k in counts) stages[k] = (stages[k] ?? 0)+counts[k]
    }
    entries.forEach((entry,index) => {
      const turns = results.find(r => r.provider===provider && r.id===entry.id).turns.filter(x => x.entryIndex===index).map(x => x.log)
      const page = checkPage(conversation(entry,opened('',entry)),turns,entry)
      wrong.push(...page.wrong.map(i => 'page '+i.field))
      stages.page = (stages.page ?? 0)+page.compared
    })
    assert.deepEqual(wrong,[])
    t.diagnostic(`${entries.length} conversations: `+Object.entries(stages).map(([k,n]) => k+' '+n).join(', '))
  })
