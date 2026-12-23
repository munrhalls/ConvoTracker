import { verify } from '../../accuracy.mjs'
import { entriesFor } from '../../usage.mjs'

// Made-up logs for the browser tests, and the address of every screen that shows them.
export const at = (day,hour,minute = 0) => +new Date(2026,11,day,hour,minute)
const made = (id,provider,day,count) => entriesFor({ id, provider, project:'shop', title:id+' with a title too long to fit in one row of the page'.repeat(2) },
  Array.from({ length:count },(_,i) => ({ start:at(day,9,i*3), end:at(day,9,i*3+1), prompt:'A long prompt line.\n'.repeat(20), result:'A result line.\n'.repeat(60), model:'model', effort:'high', readings:[],
    calls:Array.from({ length:3 },(_,j) => ({ time:at(day,9,i*3)+j*9000, thinking:true, tools:j<2 ? [{ name:'Bash', argument:'ls /a/long/path/'.repeat(9) }] : [],
      usage:{ carried:9000*(i+1), write:500, fresh:400, output:100, reasoning:20, total:9000*(i+1)+1000 } })) })))
const entries = [...made('beta','Codex',16,22),...made('alpha','Claude Code',15,4)]
export const snapshot = JSON.stringify({ entries, readFindings:[], coverage:{}, claudeReadings:[], accuracy:verify(entries,[]), notes:{}, claudeSetup:{ state:'off', script:'/x/claude-quota.mjs' } })

export const own = '127.0.0.1:4317', day = '/#day/2026-12-16'
export const range = `/#summaries/${at(1,8)}-${at(17,8)}`
export const conversation = `/conversations/beta/${at(16,9)}`
export const screens = [day,`/#turn/beta/${at(16,9)}/3`,range,'/#summaries','/#about','/#evidence','/#evidence/claude','/how-it-works','/how-it-works/claude',conversation]
