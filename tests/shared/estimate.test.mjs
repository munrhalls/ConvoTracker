import { test } from 'node:test'
import assert from 'node:assert/strict'
import { transcript } from '../../claude.mjs'
import { parseCodex } from '../../codex.mjs'
import { FULL, callsOf, compare, explain, limitWindows, ownWindows, proof, rate, spread, usageSection, weigh, weighAll } from '../../estimate.mjs'
import { CLAUDE, OPENAI, claudeUsage, codexUsage } from '../usage-by-hand.mjs'
import { claude as readClaude, codex as readCodex, fixture } from '../helpers.mjs'

const T0 = Date.UTC(2026,11,1), H = 3600000
const near = (a,b) => assert.ok(Math.abs(a-b)<1e-9*Math.max(1,Math.abs(b)),a+' '+b)
const usage = (carried,write,fresh,output) => ({ carried, write, fresh, output, reasoning:0, total:carried+write+fresh+output })
const text = html => html.replace(/<[^>]+>/g,' ').replaceAll('&lt;','<').replaceAll('&gt;','>').replace(/\s+/g,' ')

// A log as Claude Code writes it, one line per record.
const claude = (...rows) => Buffer.from(rows.map(r => JSON.stringify(r)).join('\n')+'\n')
const answer = (id,model,time,u,extra = {}) => ({ type:'assistant', uuid:'u'+id, timestamp:new Date(time).toISOString(), message:{ id, model, role:'assistant', content:[],
  usage:{ input_tokens:u[0], cache_creation_input_tokens:u[1]+u[2], cache_read_input_tokens:u[3], output_tokens:u[4],
    cache_creation:{ ephemeral_5m_input_tokens:u[1], ephemeral_1h_input_tokens:u[2] }, output_tokens_details:{ thinking_tokens:0 }, ...extra } } })
const prompt = time => ({ type:'user', promptSource:'typed', uuid:'p'+time, timestamp:new Date(time).toISOString(), message:{ role:'user', content:'Hi' } })

test('priced use equals the log lines times the published price, by hand',() => {
  // new input, stored 5 minutes, stored 1 hour, re-read, output
  const { turns } = transcript(claude(prompt(T0),
    answer('a','claude-opus-5-6',T0+1000,[10,100,1000,20000,300]),
    answer('b','claude-sonnet-5-6',T0+2000,[10,0,1000,20000,300]),
    answer('c','claude-haiku-5-5',T0+3000,[10,0,1000,20000,300]),
    answer('d','claude-haiku-5-5',T0+4000,[10,0,1000,120000,300]),
    answer('e','claude-opus-5-6',T0+5000,[10,0,1000,20000,300],{ speed:'fast' })),'s')
  const priced = turns[0].calls.map(c => weigh(c,turns[0],'Claude Code').reduce((a,b) => a+b)*1e6)
  const byHand = [10*4+100*5+1000*8+20000*.2+300*20, 10*2+1000*4+20000*.1+300*10, 10*.1+1000*.2+20000*.01+300*.5, 5*(10*.1+1000*.2+120000*.01+300*.5), 2*(10*4+1000*8+20000*.2+300*20)]
  assert.equal(priced.length,5)
  priced.forEach((n,i) => near(n,byHand[i]))
  // Codex counts the re-read part inside the input.
  const line = (type,payload,s) => JSON.stringify({ timestamp:new Date(T0+s*1000).toISOString(), type, payload })
  const u = { input_tokens:38370, cached_input_tokens:30780, cache_write_input_tokens:0, output_tokens:1013, reasoning_output_tokens:42, total_tokens:39383 }
  const [entry] = parseCodex([line('session_meta',{ id:'x', cwd:'/w' },0),line('event_msg',{ type:'task_started', turn_id:'t' },1),line('turn_context',{ model:'gpt-6.3-astra' },2),
    line('token_usage_record',{ turn_id:'t', thread_id:'x', response_id:'r', usage:u, turn_token_usage:u, thread_token_usage:u },3)].join('\n'))
  near(weighAll(callsOf(entry),'Codex').parts.reduce((a,b) => a+b)*1e6,30780*10+(38370-30780)*200+1013*1000)
})

test('every price equals the official list, for every model and kind of token',() => {
  // One million tokens of one kind cost exactly the listed price. Haiku 5.5 has a second list for long prompts, tested by hand above.
  const cost = (provider,model,kind,five = 0) => weigh({ usage:{ ...usage(0,0,0,0), [kind]:1e6 }, evidence:{ usage:{ cache_creation:{ ephemeral_5m_input_tokens:five } } } },{ model },provider).reduce((a,b) => a+b)
  for (const [model,[fresh,five,hour,cached,output]] of Object.entries(CLAUDE)) {
    const times = model === 'claude-haiku-5-5' ? 5 : 1
    ;[['fresh',fresh*times],['write',hour*times],['write',five*times,1e6],['carried',cached*times],['output',output]].forEach(([kind,price,stored]) => near(cost('Claude Code',model,kind,stored),price))
  }
  // The app has credits. OpenAI's API list has dollars. A mistake in either list breaks the ratio of 25.
  for (const [model,[fresh,cached,output]] of Object.entries(OPENAI)) [['fresh',fresh],['write',fresh],['carried',cached],['output',output]].forEach(([kind,price]) => near(cost('Codex',model,kind),25*price))
  // No model has a price in the app that this test does not know.
  const count = provider => explain(provider,provider==='Codex' ? model : 'claude-opus-5-6',usage(1,1,1,1)).split('All prices the app uses')[1].split('<tr><td>').length-1
  assert.equal(count('Codex'),Object.keys(OPENAI).length)
  // Opus 4.5 to 4.8 share a row, and so do Sonnet 4.5 and 4.6.
  assert.equal(count('Claude Code'),Object.keys(CLAUDE).length-4)
})

test('a second calculator finds the same usage in the same log lines',() => {
  // The fixtures keep real counts but name no priced model, so each one is priced as every model in turn.
  const as = (name,to) => fixture(name).replace(/"model":"[^"]*"/g,`"model":"${to}"`)
    // The Codex fixtures have no model at all. Codex names it right after a turn starts.
    .replace(/^.*"task_started".*$/gm,line => line+'\n'+JSON.stringify({ timestamp:JSON.parse(line).timestamp, type:'turn_context', payload:{ model:to } }))
  for (const [provider,names,models,read,byHand,idOf] of [['Claude Code',['claude/stream','claude/fork'],CLAUDE,readClaude,claudeUsage,c => c.id],['Codex',['single','tools'],OPENAI,readCodex,codexUsage,c => c.evidence.responseId]]) {
    for (const name of names) for (const to of Object.keys(models)) {
      const log = as(name,to), { turns, entries } = read(log), expected = byHand(log)
      const found = callsOf({ turns:turns ?? entries.flatMap(e => e.turns) })
      assert.ok(found.length && expected.size===found.length,name)
      for (const { call, turn } of found) {
        assert.ok(expected.get(idOf(call))>0,name+' '+to)
        near(weigh(call,turn,provider).reduce((a,b) => a+b)*1e6,expected.get(idOf(call)))
      }
    }
  }
})

test('each model gets its own price, never that of a longer or shorter name',() => {
  const price = (provider,model) => rate(provider,model)?.[2]
  assert.deepEqual(['claude-opus-5-6','claude-opus-5','claude-opus-5-20260101','claude-opus-4-8','claude-opus-5-9','claude-fable-5-2','claude-fable-5'].map(m => price('Claude Code',m)),[4,5,5,5,undefined,8,10])
  assert.deepEqual(['gpt-6.3-astra','gpt-6-astra','gpt-6-luna','gpt-6.3-astra-law','codex-auto-review',undefined].map(m => price('Codex',m)),[200,250,2.5,undefined,undefined,undefined])
  assert.equal(price('Codex','claude-opus-5-6'),undefined)
})

const model = 'gpt-6.3-astra'
// One conversation per window. [points, usage]
const codex = (windows,kind = 'primary') => windows.map(([points,u],i) => {
  const start = T0+i*6*H, reading = (time,used) => ({ time, [kind]:{ used, reset:start+5*H } })
  return { id:'c'+i, provider:'Codex', start, end:start+H, title:'t', turns:[{ start, end:start+H, model, prompt:'x',
    calls:[{ time:start+H/2, tools:[], usage:u }], readings:[reading(start,2),reading(start+H,2+points)] }] }
})

test('windows with different tokens but the same price come out equal',() => {
  // 40 credits each: 40,000 output, 200,000 new input, 4,000,000 cached. Prices 1,000, 200 and 10.
  const mixes = [usage(0,0,0,40000),usage(0,0,200000,0),usage(4000000,0,0,0)].map(u => [20,u])
  for (const [kind,name] of [['primary','5-hour'],['secondary','weekly']]) {
    const found = limitWindows(codex(mixes,kind),'Codex')
    assert.equal(found.kind,name)
    found.windows.forEach(w => near(w.used,40))
    assert.deepEqual(found.windows.map(w => [w.moved,w.tokens]),[[20,40000],[20,200000],[20,4000000]])
    const page = text(ownWindows('Codex',found))
    // Tokens for 1%: 2,000, 10,000 and 200,000, so the median distance from 10,000 is 80%.
    assert.match(page,/20 points 2,000 2\.00 .*20 points 10,000 2\.00 .*20 points 200,000 2\.00 .*distance from the middle 80% 0%/)
  }
  // Under 5 points, whole percents say too little. Under 3 clear windows, there is nothing to compare.
  assert.equal(limitWindows(codex([[4,mixes[0][1]],[5,mixes[0][1]]]),'Codex').windows.length,1)
  assert.match(text(ownWindows('Codex',limitWindows(codex(mixes.slice(1)),'Codex'))),/Too early to compare\..*Your logs hold 2\./)
  // 19 points are too few to show, and use of the other tool is not in the window.
  assert.match(text(ownWindows('Codex',limitWindows(codex([mixes[0],mixes[1],[19,mixes[2][1]]]),'Codex'))),/Your logs hold 2\./)
  const other = codex(mixes).map(e => ({ ...e, provider:'Claude Code' }))
  assert.deepEqual(limitWindows([...codex(mixes),...other],'Codex'),limitWindows(codex(mixes),'Codex'))
  // Tokens of a model without a price still count as tokens, as in the published proof.
  const auto = codex(mixes.slice(0,1))
  auto[0].turns[0].calls.push({ time:T0+H/2, model:'codex-auto-review', tools:[], usage:usage(0,0,0,500) })
  assert.deepEqual(limitWindows(auto,'Codex').windows.map(w => [w.tokens,Math.round(w.used)]),[[40500,40]])
})

test('the published windows bear out what the pages say about them',() => {
  near(spread([2,4]),1/3)
  for (const [provider,most] of [['Codex',0.04],['Claude Code',0.12]]) for (const [when,list] of FULL[provider]) {
    const tokens = spread(list.map(([,moved,n]) => n/moved)), used = spread(list.map(([,moved,,n]) => n/moved))
    assert.ok(list.length>=3,when)
    assert.ok(used<=most+0.005,when+' '+used)
    assert.ok(used<tokens/2,`${when}: tokens × price is not clearly steadier than tokens`)
    assert.ok(text(proof(provider)).includes(`up to ±${Math.round(100*tokens)}% up to ±${Math.round(100*used)}%`),when)
  }
})

test('the example call on How it works multiplies out',() => {
  // By hand, in dollars: 475 stored for an hour × $4, and 700 written × $10, per million.
  const page = text(explain('Claude Code','claude-sonnet-5-5',usage(37810,475,4,700)))
  for (const part of ['37,810 × 0.1','475 × 4','4 × 2','700 × 10','0.0038','0.0019','0.0070','0.0127']) assert.ok(page.includes(part),part+' | '+page.slice(0,900))
})

test('Claude Code windows come from logged limit hits, the status line, or both',() => {
  const reset = T0+5*H, rejected = (time,at) => ({ ...answer('e'+time,'<synthetic>',time,[0,0,0,0,0]), quotaLimits:{ status:'rejected', rateLimitType:'five_hour', resetsAt:at/1000 } })
  const { turns, hits } = transcript(claude(prompt(T0+H),answer('a','claude-opus-5-6',T0+H+1,[0,0,0,0,1000]),rejected(T0+2*H,reset),rejected(T0+3*H,reset),
    { ...rejected(T0+4*H,reset), quotaLimits:{ status:'allowed', rateLimitType:'five_hour', resetsAt:reset/1000 } }),'s')
  assert.deepEqual(hits,[{ time:T0+2*H, reset },{ time:T0+3*H, reset }])
  const entry = { id:'s', provider:'Claude Code', start:T0+H, end:T0+2*H, turns }
  // The window began at 0%. It ends at the first hit.
  assert.deepEqual(limitWindows([entry],'Claude Code',[],hits).windows.map(w => [w.time,w.end,w.moved]),[[T0,T0+2*H,100]])
  const readings = [{ time:T0+H, primary:{ used:40, reset:reset+30000 } }]
  assert.deepEqual(limitWindows([entry],'Claude Code',readings,hits).windows.map(w => [w.time,w.moved]),[[T0+H,60]])
})

test('a model without a price is left out and named',() => {
  const [entry] = codex([[20,usage(0,0,0,40000)]])
  entry.turns.push({ ...entry.turns[0], model:'codex-<new>', calls:[{ time:T0+1, tools:[], usage:usage(1000,0,200,34) }] })
  const page = usageSection(entry,[entry])
  assert.match(text(page),/Left out: 1,234 tokens of codex-<new>\./)
  assert.doesNotMatch(page,/codex-<new>/)
  // Its tokens are not in the table either, or tokens and usage would describe different calls.
  assert.match(text(page),/Output 40,000 100% 100%/)
  entry.turns.shift()
  assert.doesNotMatch(usageSection(entry,[entry]),/about|NaN|undefined/)
})

test('a conversation is compared with its own day and tool only',() => {
  const day = new Date(2026,11,5).getTime()
  const entry = (id,provider,readings,...uses) => ({ id, provider, start:uses[0][0], end:uses.at(-1)[0]+1, title:id, turns:uses.map(([time,out],i) => ({ start:time, end:time+1, model, readings:i ? [] : readings, calls:[{ time, tools:[], usage:usage(0,0,0,out) }] })) })
  const seen = (time,used,reset = day+20*H) => ({ time, primary:{ used, reset } })
  const mine = (...readings) => entry('a','Codex',readings,[day+10*H,300])
  // Two conversations cross midnight: only their calls of this day count. The other tool names the same model, so only the tool keeps it out.
  const rest = [entry('b','Codex',[],[day+12*H,500]),entry('from yesterday','Codex',[],[day-1,5000],[day+1,100]),entry('into tomorrow','Codex',[],[day+24*H-1,100],[day+24*H,5000]),entry('other tool','Claude Code',[],[day+10*H,5000])]
  const page = (...readings) => { const own = mine(...readings); return text(usageSection(own,[own,...rest])) }
  const good = page(seen(day+10*H,12),seen(day+11*H,21))
  assert.match(good,/30% of all Codex usage logged on 5 Dec\./)
  assert.match(good,/12% → 21% Your 5-hour limit while this ran/)
  assert.doesNotMatch(good,/NaN|undefined/)
  // A new window, or a percentage that falls, does not measure this conversation.
  assert.match(page(seen(day+10*H,12),seen(day+11*H,21,day+25*H)),/No limit readings from the start/)
  assert.match(page(seen(day+10*H,21),seen(day+11*H,12)),/No limit readings from the start/)
  const u = usage(30780,0,7590,1013), table = compare(u,weigh({ usage:u },{ model },'Codex'))
  // By hand: 30,780 × 10 of 2,838,800.
  assert.match(text(table),/Cached context 30,780 78% 11%/)
})

test('part 3 of How it works draws the same numbers as its tables',() => {
  const page = text(explain('Codex',model,usage(30780,0,7590,1013)))
  // By hand: 0.3078 + 1.518 + 1.013 credits. The cards repeat the last row of the table.
  assert.match(page,/Cached context 0\.31 30,780 × 10 \+ New input 1\.52 .* = Usage of this call 2\.84 39,383 tokens/)
  assert.match(page,/Tokens × price ±4% .*Tokens alone ±27% /)
  assert.match(page,/Distance from the middle, per 1% up to ±27% up to ±4%/)
  assert.match(text(explain('Claude Code','claude-sonnet-5-5',usage(37810,475,4,700))),/Tokens × price ±9–12% .*Tokens alone ±33–38% /)
  // Bars start at zero, the largest is full, and the evidence page's table has none.
  const widths = [...proof('Codex',true).matchAll(/width:([\d.]+)%/g)].map(m => Number(m[1]))
  assert.equal(widths.length,8)
  assert.equal(Math.max(...widths),100)
  assert.doesNotMatch(proof('Codex'),/est-m|Tokens for 1%<\/th><th>Tokens × price for/)
})
