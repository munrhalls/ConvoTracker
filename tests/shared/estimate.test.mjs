import { test } from 'node:test'
import assert from 'node:assert/strict'
import { transcript } from '../../claude.mjs'
import { parseCodex } from '../../codex.mjs'
import { breakdown, compact, view } from '../../costs.mjs'
import { page } from '../../costs-page.mjs'
import { PRICES, callsOf, rate, weigh } from '../../estimate.mjs'
import { CLAUDE, OPENAI, claudeUsage, codexUsage } from '../usage-by-hand.mjs'
import { claude as readClaude, codex as readCodex, fixture } from '../helpers.mjs'

const T0 = Date.UTC(2026,11,1), H = 3600000
const near = (a,b) => assert.ok(Math.abs(a-b)<1e-9*Math.max(1,Math.abs(b)),a+' '+b)
const usage = (carried,write,fresh,output) => ({ carried, write, fresh, output, reasoning:0, total:carried+write+fresh+output })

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
  near(callsOf(entry).flatMap(({ call, turn }) => weigh(call,turn,'Codex')).reduce((a,b) => a+b)*1e6,30780*10+(38370-30780)*200+1013*1000)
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
  assert.equal(PRICES.Codex.length,Object.keys(OPENAI).length)
  // Opus 4.5 to 4.8 share a row, and so do Sonnet 4.5 and 4.6.
  assert.equal(PRICES['Claude Code'].length,Object.keys(CLAUDE).length-4)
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

test('a model without a price is left out and named',() => {
  const u = usage(1000,0,200,34), known = usage(0,0,0,40000), turn = (model,use,i) => ({ start:T0+i, end:T0+i+1, prompt:'p', model, calls:[{ time:T0+i, tools:[], usage:use }] })
  const list = compact([{ provider:'Codex', id:'a', title:'t', start:T0, end:T0+2, turns:[turn('gpt-6.3-astra',known,0),turn('codex-<new>',u,1)] }])
  const { total, items } = view(list,{ level:'calls', zero:true })
  near(total.cost,40000*40/1e6)
  assert.deepEqual([total.unpriced,items.map(i => i.cost)],[1234,[1.6,undefined]])
  const html = page({ entries:list, folders:{} },'#costliest/calls/all',T0+H)
  assert.match(html,/\+ 1\.2k tokens without a known price/)
  assert.match(html,/no price/)
  assert.doesNotMatch(html,/NaN|undefined|codex-<new>/)
  // By model, it has a line of its own.
  assert.deepEqual(breakdown(list,'model').map(g => [g.key,g.cost]),[['gpt-6.3-astra',1.6],['codex-<new>',undefined]])
})
