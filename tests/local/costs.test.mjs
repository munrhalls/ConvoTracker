import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { readClaude } from '../../claude.mjs'
import { readCodex } from '../../codex.mjs'
import { claudeHome, codexHome, logFiles } from '../../local-files.mjs'
import { breakdown, BREAKDOWNS, compact, KIND_KEYS, LEVELS, money, ORDERS, view } from '../../costs.mjs'
import { page, write } from '../../costs-page.mjs'
import { conversation, read } from '../../conversation.mjs'
import { checkPage } from '../../page-check.mjs'
import { turnPage } from '../../turn.mjs'
import { claudeUsage, codexUsage } from '../usage-by-hand.mjs'
import { verify } from '../../accuracy.mjs'

// Every dollar of the Costs screen, for every log on this computer, against the second calculator.
// It reads the raw lines and shares no code with the app. Only totals are ever printed.
const files = async (root,provider,test) => (await logFiles(root,provider,[])).filter(f => test.test(f)).map(f => join(root,f))
const findings = [], logs = []
const claude = await readClaude(findings,undefined,logs), codex = await readCodex(findings,logs), entries = [...codex,...claude]
// Codex keeps the ID of a call with its log line.
const idOf = c => c.id ?? c.evidence?.responseId
const near = (a,b,what) => assert.ok(Math.abs(a-b)<=1e-9*Math.max(1,Math.abs(b)),`${what}: ${a} is not ${b}`)

test('dollars on this computer',{ skip:!entries.length && 'no logs here' },async t => {
  // Call ID -> dollars, by hand. The hand calculator gives millionths of a dollar, or of a credit.
  const hand = new Map(), used = new Set(entries.flatMap(e => e.turns.flatMap(turn => turn.calls.map(idOf))))
  for (const [list,sums,unit] of [[await files(join(claudeHome(),'projects'),'Claude Code',/\.jsonl$/),claudeUsage,1e6],[await files(join(codexHome(),'sessions'),'Codex',/rollout-[^\\/]*\.jsonl$/),codexUsage,25e6]])
    for (const file of list) for (const [id,n] of sums(await readFile(file,'utf8'))) if (used.has(id) && !hand.has(id)) hand.set(id,n===null ? undefined : n/unit)
  const lists = compact(entries), at = new Map(entries.map(e => [`${e.id}/${e.start}`,e]))
  assert.ok(hand.size>0.99*entries.flatMap(e => e.turns.flatMap(turn => turn.calls)).length,'nearly every call has a sum by hand')
  const byHand = calls => calls.reduce((sum,c) => sum+(hand.get(idOf(c)) ?? 0),0)

  await t.test('every row of every level and order',() => {
    let rows = 0
    for (const level of LEVELS) for (const order of ORDERS) {
      const { items, folded, total } = view(lists,{ level, order, zero:true, runs:true })
      near(items.reduce((n,i) => n+(i.cost ?? 0),0),total.cost,level+' '+order)
      assert.deepEqual(folded.filter(f => !f.open),[])
      for (const i of items) {
        const own = i.type==='kind' ? undefined : i.type==='scripted' ? entries.filter(e => e.scripted && (e.project ?? '')===i.project).flatMap(e => e.turns.flatMap(x => x.calls))
          : (e => i.type==='conversation' ? e.turns.flatMap(x => x.calls) : i.type==='turn' ? e.turns[i.index].calls : [e.turns[i.index].calls[i.n]])(at.get(`${i.e.id}/${i.e.start}`))
        if (own) { near(i.cost ?? 0,byHand(own),i.type); rows++ }
      }
      const priced = items.filter(i => i.cost!==undefined)
      for (let n = 1; n<priced.length; n++) assert.ok(order==='costliest' ? priced[n-1].cost>=priced[n].cost : order==='cheapest' ? priced[n-1].cost<=priced[n].cost : level==='kinds' || priced[n-1].time>=priced[n].time,`${level} ${order} row ${n}`)
    }
    near(view(lists).total.cost,byHand(entries.flatMap(e => e.turns.flatMap(x => x.calls))),'total')
    t.diagnostic(`${rows} rows, ${hand.size} calls`)
  })

  // The groups are made again here from what the readers found, and each is priced by hand.
  await t.test('every group of every breakdown',() => {
    const facts = { tool:({ c }) => { const names = [...new Set(c.tools.map(tool => tool.name))]; return names.length>1 ? '+' : names[0] ?? '' }, model:({ c, turn }) => c.model || turn.model || '', project:({ e }) => e.project || '', typed:({ e }) => e.scripted ? 'scripted' : 'typed', agent:({ e }) => e.subagent ? 'subagent' : 'main',
      effort:({ e, c, turn }) => e.provider+'/'+(c.effort || turn.effort || '') }
    assert.deepEqual(Object.keys(facts).toSorted(),BREAKDOWNS.toSorted())
    let groups = 0
    for (const by of BREAKDOWNS) {
      const mine = Map.groupBy(entries.flatMap(e => e.turns.flatMap(turn => turn.calls.map(c => ({ e, turn, c })))),facts[by]), shown = breakdown(lists,by)
      assert.equal(shown.length,mine.size,by)
      for (const g of shown) { const own = mine.get(g.key).map(x => x.c); assert.equal(g.count,own.length); near(g.cost ?? 0,byHand(own),by); groups++ }
      near(shown.reduce((n,g) => n+(g.cost ?? 0),0),view(lists).total.cost,by)
    }
    t.diagnostic(`${groups} groups`)
  })

  await t.test('the rows on screen say what the view says, and lead to that item',() => {
    for (const level of LEVELS) for (const kind of level==='kinds' ? [undefined,...KIND_KEYS] : [undefined]) for (const order of ORDERS) {
      const html = page({ entries:lists },write({ order, level, kind, period:'all', rows:200 })), { items } = view(lists,{ order, level, kind })
      const shown = [...html.slice(html.indexOf('class="rows"')).matchAll(/<li><a data-ctl="(?:row|kind|scripted)" href="([^"]*)"[^]*?<strong[^>]*data-n="([^"]*)">([^<]*)<\/strong>/g)].slice(0,200)
      assert.equal(shown.length,Math.min(200,items.length))
      shown.forEach(([,href,key,text],n) => {
        const i = items[n]
        assert.equal(key.replaceAll('&amp;','&').replaceAll('&#39;',"'"),i.type+':'+i.key)
        if (!kind && level!=='kinds') assert.equal(text,money(i.cost))
        if (i.e) assert.ok(href.startsWith(`/conversations/${encodeURIComponent(i.e.id)}/${i.e.start}`) && (i.index===undefined || href.includes(`turn=${i.index+1}`)) && (i.n===undefined || href.endsWith(`call=${i.n+1}`)),href)
      })
    }
  })

  await t.test('every conversation page on its costliest turn, and the page of that turn',() => {
    const results = new Map(verify(entries,findings,logs).map(r => [r.provider+r.id,r]))
    let compared = 0, pages = 0
    entries.forEach((entry,index) => {
      const result = results.get(entry.provider+entry.id), logged = result?.turns.filter(x => x.entryIndex===index).map(x => x.log)
      const s = read('',entry), html = conversation(entry,s,null)
      const costs = s.all.turns.map(x => x.cost ?? 0)
      if (s.all.cost) assert.equal(costs[s.turn],Math.max(...costs))
      if (!logged?.flat().length || logged.length!==entry.turns.length || result.issues.some(i => i.grade==='Disqualified')) return
      const check = checkPage(html,logged,entry)
      assert.deepEqual(check.wrong,[],'a page shows a wrong number')
      compared += check.compared
      const own = checkPage(turnPage(entry,s.turn,null,{ all:true }),logged,entry,{ turn:s.turn, all:true })
      assert.deepEqual(own.wrong,[],'a turn page shows a wrong number')
      compared += own.compared
      pages++
    })
    t.diagnostic(`${pages} pages, ${compared} numbers`)
  })
})
