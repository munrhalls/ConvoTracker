import { test } from 'node:test'
import assert from 'node:assert/strict'
import { transcript } from '../../claude.mjs'
import { parseCodex } from '../../codex.mjs'
import { callsOf, checkLimit, compare, limitWindows, progress, range, rate, share, usageSection, weigh, weighAll } from '../../estimate.mjs'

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

test('each model gets its own price, never that of a longer or shorter name',() => {
  const price = (provider,model) => rate(provider,model)?.[2]
  assert.deepEqual(['claude-opus-5-6','claude-opus-5','claude-opus-5-20260101','claude-opus-4-8','claude-opus-5-9','claude-fable-5-2','claude-fable-5'].map(m => price('Claude Code',m)),[4,5,5,5,undefined,8,10])
  assert.deepEqual(['gpt-6.3-astra','gpt-6-astra','gpt-6-luna','gpt-6.3-astra-law','codex-auto-review',undefined].map(m => price('Codex',m)),[200,250,2.5,undefined,undefined,undefined])
  assert.equal(price('Codex','claude-opus-5-6'),undefined)
})

let seed = 11
const random = () => (seed = seed*16807%2147483647)/2147483647
test('no weights between half and twice the price leave the range',() => {
  for (let i=0; i<200; i++) {
    const part = Array.from({ length:4 },() => random()**3), all = part.map(n => n+random()), s = share(part,all)
    assert.ok(0<=s.low && s.low<=s.value && s.value<=s.high && s.high<=1)
    let low = 1, high = 0
    for (let k=0; k<300; k++) {
      // Half of the tries sit at the ends, where the extremes are.
      const w = all.map(() => k%2 ? 0.5+1.5*random() : random()<.5 ? 0.5 : 2), of = list => list.reduce((n,x,j) => n+x*w[j],0), v = of(part)/of(all)
      low = Math.min(low,v); high = Math.max(high,v)
      assert.ok(v>=s.low-1e-12 && v<=s.high+1e-12)
    }
    // And the range is no wider than it has to be.
    near(low,s.low); near(high,s.high)
  }
  assert.deepEqual(share([0,0,0,0],[0,0,0,0]),{ value:0, low:0, high:0 })
  assert.equal(range(share([1,1,1,1],[1,1,1,1])),'100%')
})

// One conversation per window. `per` is what one point costs, `extra` is use that no log holds.
const model = 'gpt-6.3-astra'
function codex(windows) {
  return windows.map(({ points, per = 4, extra = 0, kind = 'primary' },i) => {
    const start = T0+i*6*H, reset = start+5*H, out = Math.round(points*per*1000)
    const reading = (time,used) => ({ time, [kind]:{ used, reset } })
    return { id:'c'+i, provider:'Codex', start, end:start+H, title:'t', turns:[{ start, end:start+H, model, prompt:'x',
      calls:[{ time:start+H/2, tools:[], usage:usage(0,0,0,out) }], readings:[reading(start,2),reading(start+H,2+points+extra)] }] }
  })
}

test('steady windows are forecast right, on the 5-hour or else the weekly limit',() => {
  for (const kind of ['primary','secondary']) {
    const result = checkLimit(codex([10,20,30,15,40].map(points => ({ points, kind }))),'Codex')
    assert.equal(result.kind,kind==='primary' ? '5-hour' : 'weekly')
    assert.deepEqual([result.windows,result.checks.length,result.close,result.state],[5,4,4,'fits'])
    result.checks.forEach((c,i) => near(c.forecast,[20,30,15,40][i]))
  }
  // Under 5 points, whole percents say too little.
  assert.equal(limitWindows(codex([{ points:4 },{ points:5 }]),'Codex').windows.length,1)
})

test('use outside the logs shows up as a miss',() => {
  const { checks, close } = checkLimit(codex([{ points:20 },{ points:20 },{ points:20, extra:10 },{ points:20 },{ points:20 }]),'Codex')
  assert.deepEqual(checks.map(c => c.close),[true,false,true,true])
  assert.equal(close,3)
  near(checks[1].forecast,20)
  assert.equal(checks[1].actual,30)
})

test('a forecast never uses the window it forecasts, nor a later one',() => {
  // One point costs 4, then 8, then 80: only what came before may count.
  const { checks } = checkLimit(codex([4,8,80].map(per => ({ points:20, per }))),'Codex')
  assert.equal(checks.length,2)
  near(checks[0].forecast,40)
  near(checks[1].forecast,20*80/6)
})

test('a changed limit is admitted, and few windows prove nothing',() => {
  const changed = checkLimit(codex([4,4,4,8,8,8].map(per => ({ points:20, per }))),'Codex')
  assert.equal(changed.state,'loose')
  assert.match(text(progress('Codex',changed)),/do not explain your limit steadily/)
  const few = checkLimit(codex([{ points:20 },{ points:20 },{ points:20 }]),'Codex')
  assert.equal(few.state,'few')
  assert.match(text(progress('Codex',few)),/Too early to say\. Only 2 checks so far/)
  assert.match(text(progress('Claude Code',checkLimit([],'Claude Code'))),/Not yet .*No check was possible yet/)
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
  const [entry] = codex([{ points:20 }])
  entry.turns.push({ ...entry.turns[0], model:'codex-<new>', calls:[{ time:T0+1, tools:[], usage:usage(1000,0,200,34) }] })
  const page = usageSection(entry,[entry],checkLimit([entry],'Codex'))
  assert.match(text(page),/Left out: 1,234 tokens of codex-<new>\./)
  assert.doesNotMatch(page,/codex-<new>/)
  entry.turns.shift()
  assert.doesNotMatch(usageSection(entry,[entry],checkLimit([entry],'Codex')),/about|NaN|undefined/)
})

test('a conversation is compared with its own day and tool only, and never without a range',() => {
  const day = new Date(2026,11,5).getTime(), entry = (id,provider,model,time,out,readings = []) => ({ id, provider, start:time, end:time+1, title:id, turns:[{ start:time, end:time+1, model, readings, calls:[{ time, tools:[], usage:usage(0,0,0,out) }] }] })
  const seen = (time,used) => ({ time, primary:{ used, reset:day+20*H } })
  const mine = entry('a','Codex',model,day+10*H,300,[seen(day+10*H,12),seen(day+11*H,21)])
  const all = [mine,entry('b','Codex',model,day+12*H,700),entry('before','Codex',model,day-1,5000),entry('after','Codex',model,day+24*H,5000),entry('other','Claude Code','claude-opus-5-6',day+10*H,5000)]
  const page = text(usageSection(mine,all,checkLimit(all,'Codex')))
  assert.match(page,/about 30% of all Codex use logged on 5 Dec\. Range: 30%/)
  assert.match(page,/12% → 21% Your 5-hour limit while this ran/)
  assert.doesNotMatch(page,/of your limit was used by|NaN|undefined/)
  // Every estimated share of a kind stands beside its range.
  const u = usage(30780,0,7590,1013), table = compare(u,weigh({ usage:u },{ model },'Codex'))
  assert.equal([...table.matchAll(/<b>about \d+%<\/b><\/td><td>\d+–\d+%/g)].length,3)
  assert.match(text(table),/Cached context 30,780 78% about 11% 3–33%/)
})
