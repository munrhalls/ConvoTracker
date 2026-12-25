import { check as verify } from '../helpers.mjs'
import { entriesFor } from '../../usage.mjs'
import { compact } from '../../costs.mjs'
import { checkResult } from '../../summary.mjs'

// Made-up logs for the browser tests, and the address of every screen that shows them.
export const at = (day,hour,minute = 0) => +new Date(2026,11,day,hour,minute)
const evidence = (carried,line,responseId) => ({ line, lines:[line], responseId, usage:{ input_tokens:0, cached_input_tokens:carried, cache_write_input_tokens:500, output_tokens:100, reasoning_output_tokens:20, total_tokens:carried+1000,
  cache_read_input_tokens:carried, cache_creation_input_tokens:500, output_tokens_details:{ thinking_tokens:20 } } })
const made = (id,provider,day,count) => entriesFor({ id, provider, project:'shop', title:id+' with a title too long to fit in one row of the page'.repeat(2) },
  Array.from({ length:count },(_,i) => ({ start:at(day,9,i*3), end:at(day,9,i*3+1), prompt:'A long prompt line.\n'.repeat(20), result:'A result line.\n'.repeat(60), model:provider==='Codex' ? 'gpt-6.3-astra' : 'claude-opus-5-6', effort:'high', readings:[],
    calls:Array.from({ length:3 },(_,j) => ({ id:id+i+'-'+j, thinkingTokens:20, evidence:evidence(9000*(i+1),10*i+j+1,id+i+'-'+j), time:at(day,9,i*3)+j*9000, thinking:true, tools:j<2 ? [{ name:'Bash', argument:'ls /a/long/path/'.repeat(9) }] : [],
      usage:{ carried:9000*(i+1), write:500, fresh:400, output:100, reasoning:20, total:9000*(i+1)+1000 } })) })))
const entries = [...made('beta','Codex',16,22),...made('alpha','Claude Code',15,4)]
// A longer list, all in November, so the other screens stay small.
for (let i = 0; i<35; i++) entries.push(...made('gamma'+i,i%2 ? 'Codex' : 'Claude Code',-i%20,1))
for (const { provider, turns } of entries) for (const { calls } of turns) for (const { usage, evidence } of calls) evidence.usage.input_tokens = provider==='Codex' ? usage.total-usage.output : usage.fresh
// One wrong number: the app shows 100 new output tokens where the log says 60.
entries[1].turns[0].calls[0].evidence.usage.output_tokens = 60
const accuracy = verify(entries,[])
// What the server answers for these logs instead of the logs of this computer.
export function answer(path) {
  if (path==='/entries') return snapshot
  if (path==='/costs.json') return JSON.stringify({ entries:compact(entries), folders:{ claude:'~/.claude/projects', codex:'~/.codex/sessions' } })
  const [,id,start] = path.match(/^\/conversations\/([^/]+)\/(\d+)\.json$/) ?? [], index = entries.findIndex(e => e.id===id && String(e.start)===start), entry = entries[index]
  if (!entry) return
  const result = accuracy.find(r => r.provider===entry.provider && r.id===entry.id)
  return JSON.stringify({ entry, check:checkResult(result,index), logged:result.turns.filter(t => t.entryIndex===index).map(t => t.log) })
}
export const snapshot = JSON.stringify({ entries, readFindings:[], coverage:{}, claudeReadings:[], accuracy, notes:{}, claudeSetup:{ state:'off', script:'/x/claude-quota.mjs' } })

export const own = '127.0.0.1:4317', day = '/app#day/2026-12-16'
export const range = `/app#summaries/${at(1,8)}-${at(17,8)}`
export const many = `/app#summaries/${at(-25,0)}-${at(1,0)}`
export const conversation = `/conversations/beta/${at(16,9)}`, wrong = `/conversations/alpha/${at(15,9)}`
export const screens = ['/','/#cheapest/kinds/all',day,`/app#turn/beta/${at(16,9)}/3`,range,many,'/app#summaries','/app#summaries/this-month?claude',`/app#summaries/${at(-60,0)}-${at(-59,0)}?codex`,'/app#about','/app#evidence','/app#evidence/claude','/how-it-works','/how-it-works/claude',conversation,wrong]
