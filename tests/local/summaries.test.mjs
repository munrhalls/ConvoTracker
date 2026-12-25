import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { readClaude } from '../../claude.mjs'
import { readCodex } from '../../codex.mjs'
import { mount } from '../pages/stub.mjs'
import { claudeUsage, codexUsage } from '../usage-by-hand.mjs'
import { folder } from './compare.mjs'

// Every day with use, for both tools and for each: Day, the same day on Summaries, and the raw log lines agree.
// A failure names places in the list, never a title.
const claude = folder(process.env.CLAUDE_CONFIG_DIR,'.claude','projects'), codex = folder(process.env.CODEX_HOME,'.codex','sessions')
const percent = n => n>0 && n<1 ? '&lt;1%' : Math.round(n)+'%'
const midnight = (time,days = 0) => { const d = new Date(time); return +new Date(d.getFullYear(),d.getMonth(),d.getDate()+days) }

test('each day on Summaries equals Day and the raw log lines',{ skip:claude.missing && codex.missing },async t => {
  // The app reads first: a log can grow while this runs. The second reader's turns come from the same bytes.
  const logs = [], entries = [...codex.missing ? [] : await readCodex([],logs),...claude.missing ? [] : await readClaude([],undefined,logs)].sort((a,b) => b.start-a.start)
  const idOf = call => call.id ?? call.evidence?.responseId, dollars = new Map()
  for (const [root,name,byHand,unit] of [[claude,/\.jsonl$/,claudeUsage,1],[codex,/rollout-[^/\\]*\.jsonl$/,codexUsage,25]]) {
    if (!root.missing) for (const path of readdirSync(root.path,{ recursive:true }).filter(p => name.test(p)))
      for (const [id,used] of byHand(readFileSync(join(root.path,path),'utf8'))) if (!dollars.has(id)) dollars.set(id,used===null ? null : used/unit)
  }
  // Call -> conversation is the app's own, which tests/local/disqualify.test.mjs checks. Day, tokens and price are the log's.
  const owner = new Map(entries.flatMap((e,i) => e.turns.flatMap(turn => turn.calls.map(c => [idOf(c),i])))), days = new Map()
  for (const log of logs) for (const turn of log.turns) for (const call of turn.calls) {
    const place = owner.get(call.id), key = midnight(turn.start)
    // A copied log lists a call again. It counts in the session that made it.
    if (entries[place]?.id !== log.id) continue
    if (!days.has(key)) days.set(key,new Map())
    const row = days.get(key).get(place) ?? { used:0, tokens:0, open:false }
    row.used += dollars.get(call.id) ?? 0
    row.open ||= dollars.get(call.id) === null
    row.tokens += call.counts.reduce((a,b) => a+b)
    days.get(key).set(place,row)
  }
  assert.ok(days.size)

  const { open, click, page } = await mount(t,{ entries, accuracy:[] })
  const places = new Map(entries.map((e,i) => [`/conversations/${encodeURIComponent(e.id)}/${e.start}`,i]))
  const read = () => {
    for (let last; page().includes('data-action="moreRows"') && last!==page();) { last = page(); click('moreRows') }
    return page().split('<li').slice(1).map(row => {
      const [,id,href] = row.match(/^ id="card-(\d+)"|<a class="cv" href="([^"]+)"/)
      return [href ? places.get(href) : Number(id),row.match(/<b class="cv-u">([^<]*)</)[1],Number(row.match(/<span class="cv-t" title="([\d,]+)"/)[1].replaceAll(',',''))]
    })
  }
  let compared = 0
  for (const [from,rows] of days) for (const [tool,provider] of [['',''],['?claude','Claude Code'],['?codex','Codex']]) {
    const expected = [...rows].filter(([place]) => !provider || entries[place].provider===provider)
    if (!expected.length) continue
    const d = new Date(from), name = [d.getFullYear(),d.getMonth()+1,d.getDate()].map(n => String(n).padStart(2,'0')).join('-'), where = name+' '+(provider || 'both')
    open(`/app#day/${name}${tool}`)
    const day = read()
    open(`/app#summaries/${from}-${midnight(from,1)}${tool}`)
    const summary = read()
    assert.deepEqual(summary,day,where)
    // A turn without any AI call is on the page, but has no log line to compare.
    const shown = summary.filter(([place,,tokens]) => tokens || rows.has(place)), all = expected.reduce((n,[,r]) => n+r.used,0)
    assert.equal(shown.length,expected.length,where)
    let before
    for (const [place,share,tokens] of shown) {
      const row = rows.get(place), exact = 100*row.used/all
      assert.equal(tokens,row.tokens,where)
      // Sums in another order can differ in the last digits, and so can their rounding.
      const allowed = !row.used && row.open ? ['no price'] : all ? [1-1e-9,1+1e-9].map(n => percent(exact*n)) : ['–']
      assert.ok(allowed.includes(share),`${where}: ${share} here, ${allowed[0]} by hand`)
      if (before) assert.ok(before.used>=row.used*(1-1e-9) && (before.used-row.used>1e-9*before.used || before.tokens>=row.tokens),where+': wrong order')
      before = row
      compared++
    }
  }
  t.diagnostic(`${days.size} days, ${compared} rows compared`)
})
