import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { breakdown, BREAKDOWNS, compact, dollars, LEVELS, money, moneyParts, period, price, SEVERAL, share, step, view } from '../../costs.mjs'
import { page } from '../../costs-page.mjs'
import { terms, weigh } from '../../estimate.mjs'
import { entriesFor } from '../../usage.mjs'

const at = (day,hour = 9,minute = 0) => +new Date(2026,11,day,hour,minute)
const usage = u => ({ carried:0, write:0, fresh:0, output:0, reasoning:0, ...u, total:Object.values(u).reduce((a,b) => a+b,0) })
const call = (time,u,more) => ({ time, tools:[], usage:usage(u), ...more })
const turn = (start,calls,more) => ({ start, end:start+1000, prompt:'p'+start, readings:[], model:'claude-opus-5-6', calls, ...more })
const talk = (id,turns,more) => entriesFor({ id, provider:'Claude Code', project:'shop', title:id, ...more },turns)
const near = (a,b) => assert.ok(Math.abs(a-b)<1e-9,`${a} is not ${b}`)

test('dollars by hand, for each kind of token',() => {
  const opus = u => dollars({ usage:usage(u) },{ model:'claude-opus-5-6' },'Claude Code')
  // Opus 5.6 per million: cached 0.2, stored for an hour 8, new input 4, output 20.
  opus({ carried:1e6, write:1e5, fresh:1e4, output:1e5 }).forEach((n,i) => near(n,[0.2,0.8,0.04,2][i]))
  // GPT-6.3 Astra in dollars per million: cached 0.4, new input 8, output 40.
  dollars({ usage:usage({ carried:1e6, fresh:1e4, output:1e5 }) },{ model:'gpt-6.3-astra' },'Codex').forEach((n,i) => near(n,[0.4,0,0.08,4][i]))
  near(dollars({ usage:usage({ write:1e5 }), evidence:{ usage:{ cache_creation:{ ephemeral_5m_input_tokens:4e4 } } } },{ model:'claude-opus-5-6' },'Claude Code')[1],0.04*5+0.06*8)
  near(dollars({ usage:usage({ output:1e5 }), evidence:{ usage:{ speed:'fast' } } },{ model:'claude-opus-5-6' },'Claude Code')[3],4)
  near(dollars({ usage:usage({ carried:2e5 }) },{ model:'claude-haiku-5-5' },'Claude Code')[0],0.2*0.05)
  assert.equal(dollars({ usage:usage({ output:5 }) },{ model:'unknown' },'Codex'),undefined)
})

test('the terms of a call add up to its cost, with the price that was used',() => {
  for (const [model,provider,evidence] of [['claude-opus-5-6','Claude Code'],['claude-haiku-5-5','Claude Code'],['gpt-6.3-astra','Codex'],
    ['claude-opus-5-6','Claude Code',{ usage:{ speed:'fast', cache_creation:{ ephemeral_5m_input_tokens:300 } } }]]) {
    const c = { usage:usage({ carried:120000, write:provider==='Codex' ? 0 : 1000, fresh:50, output:700 }), evidence }, list = terms(c,{ model },provider)
    const sums = ['carried','write','fresh','output'].map(kind => list.filter(t => t.kind===kind).reduce((n,t) => n+t.dollars,0))
    dollars(c,{ model },provider).forEach((n,i) => near(n,sums[i]))
    for (const t of list) near(t.dollars,t.tokens*t.price/1e6)
  }
  assert.equal(terms({ usage:usage({ output:1 }) },{ model:'x' },'Codex'),undefined)
})

// Turn 1 has fewer tokens and costs more. Turn 2 has the most tokens.
const list = compact([
  ...talk('big',[turn(at(1),[call(at(1),{ output:50000 }),call(at(1)+500,{ output:1000 })]),turn(at(1,9,5),[call(at(1,9,5),{ carried:2e6 })])]),
  ...talk('small',[turn(at(2),[call(at(2),{ output:100 },{ tools:[{ name:'Bash' }] })])]),
  ...talk('none',[turn(at(3),[])]),
  ...talk('codex',[turn(at(3,12),[call(at(3,12),{ output:9000 })],{ model:'gpt-6.3-astra' })],{ provider:'Codex' }),
  ...talk('review',[turn(at(3,13),[call(at(3,13),{ output:9999 })],{ model:'no-such-model' })],{ provider:'Codex' }),
  ...[1,2,3].flatMap(n => talk('run'+n,[turn(at(4,n),[call(at(4,n),{ output:1000*n })])],{ scripted:true }))
])
const keys = v => v.items.map(i => i.type==='scripted' ? 'runs' : i.e ? i.e.id+(i.index===undefined ? '' : '.'+i.index)+(i.n===undefined ? '' : '.'+i.n) : i.key)

test('three orders of conversations',() => {
  assert.deepEqual(keys(view(list)),['big','codex','runs','small','none','review'])
  assert.deepEqual(keys(view(list,{ order:'cheapest' })),['none','small','runs','codex','big','review'])
  assert.deepEqual(keys(view(list,{ order:'chronological' })),['runs','review','codex','none','small','big'])
  const [big,codex,runs] = view(list).items
  near(big.cost,51000*20/1e6+0.4)
  near(codex.cost,0.36)
  near(runs.cost,6000*20/1e6)
  assert.equal(runs.count,3)
  assert.deepEqual(keys(view(list,{ scripted:'shop' })),['run3','run2','run1'])
})

test('the costliest turn is not the one with the most tokens',() => {
  const turns = view(list,{ level:'turns' }).items
  assert.deepEqual(keys({ items:turns.slice(0,2) }),['big.0','big.1'])
  assert.ok(turns[0].tokens<turns[1].tokens)
  assert.deepEqual(keys(view(list,{ level:'calls' })).slice(0,3),['big.0.0','big.1.0','codex.0.0'])
})

test('a kind of token ranks turns by what that kind cost',() => {
  assert.deepEqual(keys(view(list,{ level:'kinds' })),['output','carried','write','fresh'])
  const read = view(list,{ level:'kinds', kind:'carried' }).items
  assert.equal(keys({ items:read })[0],'big.1')
  near(read[0].cost,0.4)
  near(view(list,{ level:'kinds', kind:'output' }).items[0].cost,1.02)
})

test('rows, folded rows and rows without a price add up to the total, and orders hold the same rows',() => {
  const all = view(list).total
  assert.equal(all.unpriced,9999)
  for (const level of LEVELS) {
    const by = Object.fromEntries(['costliest','cheapest','chronological'].map(order => [order,view(list,{ level, order })]))
    for (const v of Object.values(by)) near(v.items.reduce((n,i) => n+(i.cost ?? 0),0)+v.folded.filter(f => !f.open).reduce((n,f) => n+f.cost,0),all.cost)
    const open = view(list,{ level, order:'cheapest', zero:true, runs:true }), priced = v => keys({ items:v.items.filter(i => i.cost!==undefined) })
    assert.deepEqual(priced(open),priced(by.costliest).reverse())
    assert.deepEqual(keys(by.chronological).toSorted(),keys(by.costliest).toSorted())
  }
})

test('$0 rows fold only when they would fill the start of Cheapest',() => {
  const zeros = n => compact([...Array.from({ length:n },(_,i) => talk('z'+i,[turn(at(5,i),[])])).flat(),...talk('paid',[turn(at(6),[call(at(6),{ output:5 })])])])
  assert.deepEqual([view(zeros(5),{ order:'cheapest' }).items.length,view(zeros(5),{ order:'cheapest' }).folded],[6,[]])
  const many = view(zeros(6),{ order:'cheapest' })
  assert.deepEqual([keys(many),many.folded],[['paid'],[{ name:'zero', count:6, open:false, cost:0 }]])
  assert.equal(view(zeros(6),{ order:'cheapest', zero:true }).items.length,7)
  // Only $0 rows: nothing is hidden behind an empty list.
  assert.equal(view(zeros(9).slice(0,9),{ order:'cheapest' }).items.length,9)
})

test('one tool, and a period that cuts a conversation',() => {
  assert.deepEqual(keys(view(list,{ provider:'Codex' })),['codex','review'])
  const p = period('2026-12-01',at(9))
  assert.deepEqual(keys(view(list,p)),['big'])
  const late = view(compact(talk('night',[turn(at(1,23,59),[call(at(1,23,59),{ output:1000 })]),turn(at(2,0,5),[call(at(2,0,5),{ output:3000 })])])),period('2026-12-02',at(9))).items[0]
  assert.equal(late.turns,1)
  near(late.cost,0.06)
})

test('dollars in words',() => {
  assert.deepEqual([undefined,0,1234.5,4.1,0.01,0.0099,0.00996,0.0021,0.000008,0.00000123].map(money),['no price','$0','$1,234.50','$4.10','$0.01','$0.0099','$0.01','$0.0021','$0.0000080','$0.0000012'])
  assert.deepEqual(moneyParts([1/3,1/3,1/3]),['$0.34','$0.33','$0.33'])
  assert.deepEqual(moneyParts([4.0,0.001,0,0.5]),['$4.00','<$0.01','$0','$0.50'])
  // The parts on screen add up to the total on screen, whatever the amounts.
  let seed = 7
  const random = () => (seed = seed*16807%2147483647)/2147483647
  for (let i = 0; i<3000; i++) {
    const parts = [0,0,0,0].map(() => random()<.2 ? 0 : random()**6*10**(4*random()-3)), total = parts.reduce((a,b) => a+b)
    if (!total) continue
    const sum = moneyParts(parts).filter(s => s[0]!=='<').reduce((n,s) => n+Number(s.replace(/[$,]/g,'')),0), shown = Number(money(total).replace(/[$,]/g,''))
    assert.ok(Math.abs(sum-shown)<1e-9*Math.max(1,shown),`${parts} show ${moneyParts(parts)}, not ${money(total)}`)
  }
  assert.deepEqual([share(1,1000),share(999.5,1000),share(1,2),share(0,5)],['<1%','>99%','50%','0%'])
})

test('periods, and the same length before and after',() => {
  const now = at(25,17), days = name => { const p = period(name,now); return [new Date(p.from).toDateString(),new Date(p.to-1).toDateString()] }
  assert.deepEqual(days('7-days'),['Sat Dec 19 2026','Fri Dec 25 2026'])
  assert.deepEqual(days('30-days'),['Thu Nov 26 2026','Fri Dec 25 2026'])
  assert.deepEqual(days('last-month'),['Sun Nov 01 2026','Mon Nov 30 2026'])
  assert.deepEqual(days('2026-12-03..2026-12-04'),['Thu Dec 03 2026','Fri Dec 04 2026'])
  for (const wrong of ['2026-12-05..2026-12-04','2026-02-30','x','']) assert.equal(period(wrong,now),undefined)
  assert.deepEqual([step('today',-1,now),step('today',1,now),step('7-days',-1,now),step('this-month',-1,now),step('2026-11-01..2026-11-30',-1,now),step('2026-11-01..2026-11-30',1,now),step('all',-1,now)],
    ['2026-12-24',undefined,'2026-12-12..2026-12-18','2026-11-01..2026-11-30','2026-10-01..2026-10-31','2026-12-01..2026-12-25',undefined])
  assert.equal(step('2026-12-12..2026-12-18',1,now),'2026-12-19..2026-12-25')
})

test('the screen says what the view says, under the right name, and each row leads to its own item',() => {
  const now = at(4,20), show = hash => page({ entries:list, folders:{} },hash,now).replaceAll('&lt;','<').replaceAll('&amp;','&')
  const shown = (html,key) => html.match(new RegExp(`data-n="${key}">([^<]*)<`))?.[1]
  // By hand: output 51,000 + 100 + 6,000 at 20, and 9,000 at 40. Read from the cache: 2,000,000 at 0.2. Together 1.502 + 0.4.
  const ring = show('#costliest/conversations/7-days')
  assert.deepEqual(['carried','write','fresh','output'].map(key => shown(ring,'total/'+key)),['$0.40','$0','$0','$1.50'])
  assert.match(ring,/<strong[^>]*>\$1\.90</)
  assert.match(ring,/\+ 10k tokens without a known price/)
  for (const [level,want] of [['conversations',`/conversations/big/${at(1)}`],['turns',`/conversations/big/${at(1)}?turn=1`],['calls',`/conversations/big/${at(1)}?turn=1&call=1`]])
    assert.equal(show(`#costliest/${level}/7-days`).match(/data-ctl="row" href="([^"]*)"/)[1],want)
  assert.ok(show('#costliest/kinds/7-days?kind=carried').includes(`href="/conversations/big/${at(1)}?turn=2&kind=carried"`))
})

test('a period takes the turn at its start and not the one at its end',() => {
  const midnight = compact(talk('late',[turn(at(5,0),[call(at(5,0),{ output:1000 })])])), count = name => { const { from, to } = period(name,at(6,12)); return view(midnight,{ level:'turns', from, to }).items.length }
  assert.deepEqual(['2026-12-04','2026-12-05','2026-12-06'].map(count),[0,1,0])
})

// Clocks change twice a year: a day then has 23 or 25 hours. CI sets no time zone, so this one is asked for by name.
test('days keep their own turns when the clock changes, and work past midnight is split between two days',() => {
  const script = `import { compact, period, step, view } from ${JSON.stringify(new URL('../../costs.mjs',import.meta.url).href)}
    const found = []
    for (const [month,date] of [[0,2],[2,29],[9,25]]) {
      const from = +new Date(2026,month,date), to = +new Date(2026,month,date+1), name = '2026-'+String(month+1).padStart(2,'0')+'-'+String(date).padStart(2,'0')
      const turns = [from-1,from,to-1,to].map((start,i) => ({ start, end:start+7200000, prompt:'p', model:'gpt-6.3-astra', calls:[{ time:start, tools:[], usage:{ carried:0, write:0, fresh:0, output:[7,11,13,17][i], reasoning:0, total:[7,11,13,17][i] } }] }))
      const p = period(name,to+9e9), { total, items } = view(compact([{ provider:'Codex', id:'night', title:'t', start:from-1, end:to, turns }]),{ from:p.from, to:p.to })
      found.push([(p.to-p.from)/3600000,total.tokens,items[0].turns])
    }
    console.log(JSON.stringify(found))`
  const run = spawnSync(process.execPath,['--input-type=module','-e',script],{ env:{ ...process.env, TZ:'Europe/Warsaw' }, encoding:'utf8' })
  assert.equal(run.stderr,'')
  assert.deepEqual(JSON.parse(run.stdout),[[24,24,2],[23,24,2],[25,24,2]])
})

// Every AI call belongs to exactly one group of each breakdown.
const did = (time,output,more) => call(time,{ output,...more?.usage },{ tools:(more?.tools ?? []).map(name => ({ name })), ...more?.effort && { effort:more.effort }, ...more?.model && { model:more.model } })
const mixed = compact([
  ...talk('a',[turn(at(1),[did(at(1),50000,{ tools:['Read'] }),did(at(1)+1,1000,{ tools:['Grep','Read'] }),did(at(1)+2,2000,{ tools:['Read','Grep','Read'] }),did(at(1)+3,3000)])]),
  ...talk('b',[turn(at(2),[did(at(2),700,{ tools:['Bash'], model:'claude-haiku-5-5' }),did(at(2)+1,800,{ tools:['Bash'], model:'no-such-model' })])],{ scripted:true, project:'site' }),
  ...talk('c',[turn(at(3),[did(at(3),900,{ effort:'high' })])],{ subagent:true })
])

test('groups of every breakdown add up to the total, in dollars and in AI calls',() => {
  const all = view(mixed,{ zero:true, runs:true }).total
  for (const by of BREAKDOWNS) for (const order of ['costliest','cheapest','chronological']) {
    const groups = breakdown(mixed,by,{ order })
    near(groups.reduce((n,g) => n+(g.cost ?? 0),0),all.cost)
    assert.equal(groups.reduce((n,g) => n+g.count,0),7,by)
    assert.equal(new Set(groups.map(g => g.key)).size,groups.length)
    // The rows of a group are its own calls, and together they cost what the group says.
    for (const g of groups) {
      const inside = view(mixed,{ level:'calls', by, group:g.key, zero:true, runs:true })
      assert.equal(inside.items.length,g.count,by+' '+g.key)
      near(inside.total.cost ?? 0,g.cost ?? 0)
    }
    const costs = groups.map(g => g.cost).filter(n => n!==undefined)
    if (order!=='chronological') assert.deepEqual(costs,costs.toSorted((a,b) => order==='costliest' ? b-a : a-b))
    else assert.deepEqual(groups.map(g => g.time),groups.map(g => g.time).toSorted((a,b) => b-a))
  }
})

test('groups by hand: what each call did, was made by, and belongs to',() => {
  const of = by => Object.fromEntries(breakdown(mixed,by).map(g => [g.key,g.count]))
  assert.deepEqual(of('tool'),{ Read:1, [SEVERAL]:2, '':2, Bash:2 })
  // The same two tools in another order, or one of them twice, are one group.
  assert.deepEqual(Object.values(of('several')),[2])
  assert.deepEqual(of('model'),{ 'claude-opus-5-6':5, 'claude-haiku-5-5':1, 'no-such-model':1 })
  assert.deepEqual(Object.values(of('project')).toSorted(),[2,5])
  assert.deepEqual([of('typed'),of('agent'),of('effort')],[{ typed:5, scripted:2 },{ main:6, subagent:1 },{ 'Claude Code/':6, 'Claude Code/high':1 }])
})
