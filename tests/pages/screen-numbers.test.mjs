import { test } from 'node:test'
import assert from 'node:assert/strict'
import { check as verify } from '../helpers.mjs'
import { conversation, read } from '../../conversation.mjs'
import { entriesFor } from '../../usage.mjs'
import { mount } from './stub.mjs'

// The last step to the reader: the numbers a screen prints, each beside its own label.
// All counts differ, so a number under the wrong label cannot pass.
const at = (hour,minute=0) => +new Date(2026,11,1,hour,minute)
const text = page => page.replace(/<[^>]+>/g,' ').replace(/\s+/g,' ')
const says = (page,...list) => { for (const part of list) assert.ok(text(page).includes(part),part+' | '+text(page).slice(0,1500)) }
const widths = (page,from) => [...page.split(from)[1].split('</span>')[0].matchAll(/width:([\d.]+)%/g)].map(m => Math.round(m[1]))

for (const [provider,short] of [['Claude Code','Claude'],['Codex','Codex']]) test(provider+': every screen prints the counts under the right label',async t => {
  let line = 0
  const call = (time,fresh,carried,write,output) => { line++
    const usage = provider==='Codex' ? { input_tokens:fresh+carried+write, cached_input_tokens:carried, cache_write_input_tokens:write, output_tokens:output, reasoning_output_tokens:0, total_tokens:fresh+carried+write+output }
      : { input_tokens:fresh, cache_read_input_tokens:carried, cache_creation_input_tokens:write, output_tokens:output, output_tokens_details:{ thinking_tokens:0 } }
    return { id:'c'+line, time, tools:[], thinkingTokens:0, usage:{ fresh, carried, write, output, reasoning:0, total:fresh+carried+write+output }, evidence:{ line, lines:[line], responseId:'c'+line, usage } } }
  const turn = (time,...calls) => ({ start:time, end:time+1000, prompt:'ask', readings:[], calls:calls.map(c => call(time,...c)) })
  // Turn 1 has calls of 180 and 320 tokens, turn 2 one of 400. Together 60 new, 610 cached, 120 stored, 110 out.
  const background = provider==='Codex' ? undefined : { status:'known', counted:1250, listed:900, earlier:0, helper:50, total:350, usage:{ fresh:20, carried:280, write:20, output:30 } }
  const [entry] = entriesFor({ id:'a', provider, project:'shop', title:'one', background },[turn(at(9),[10,100,50,20],[30,200,40,50]),turn(at(9,5),[20,310,30,40])])
  const more = [1,2,3].map(n => entriesFor({ id:'m'+n, provider, title:'m'+n },[turn(at(12+n),[n,2*n,3*n,4*n])])[0])
  // Each name is new: the stand-in page loads the app once per name.
  const screen = (name,hash,check,entries = [entry]) => t.test(provider+' '+name,async t => check(await mount(t,{ entries, accuracy:verify(entries,[]) },{ hash })))

  await screen('Day','#day/2026-12-01',({ click }) => {
    const page = click('expand',0)
    says(page,'900 tokens used','Cached context – 610 Cache write – 120 New input – 60 Output – 110','New input 7% Cache write 13% Cached context 68% Output 12%','0 tool calls 500 first turn','0 tool calls 400 −100')
    assert.deepEqual([widths(page,'title="500"><span class="m">'),widths(page,'title="400"><span class="m">')],[[8,18,60,14],[4,6,62,8]])
    if (background) says(page,'+ 350 background tokens')
  })
  // The price in dollars per million, by hand: Opus 5.6 new 4, cached 0.2, stored 8, output 20. GPT-6.3 Astra 8, 0.4, 8, 40.
  // In units of new input, both tools: new 1, cached 0.05, output 5, stored 2 for Claude Code and 1 for Codex.
  // "one": 60 + 30.5 + 120 × 2 + 550 = 880.5. m1: 1 + 0.1 + 6 + 20 = 27.1, m2 twice and m3 three times that. Codex: 760.5 and 24.1.
  const model = provider==='Codex' ? 'gpt-6.3-astra' : 'claude-opus-5-6', named = list => list.map(e => ({ ...e, turns:e.turns.map(t => ({ ...t, model })) }))
  await screen('Day list','#day/2026-12-01',({ page }) => {
    const list = page().match(/<section class="day-list">[\s\S]*?<\/section>/)[0]
    says(list,'2 turns 84% 900','1 turn 8% 30','1 turn 5% 20','1 turn 3% 10')
  },named([entry,...more]))
  await screen('Turn',`#turn/a/${entry.start}/1`,({ page }) => {
    says(page(),'100 context carried in','from the cache 300 60%','written to cache 90 18%','not cached 40 8%','the answer 70 14%','Total 500','1 — 180','2 — 320','T1 500','T2 400')
    const heights = [...page().matchAll(/class="bar" style="height:([\d.]+)px/g)].map(m => Math.round(m[1]))
    assert.deepEqual(heights,[110,88])
  })
  // The same units, of "one" alone: cached 30.5, stored 240 or 120, new 60, output 550, of 880.5 or 760.5.
  const kinds = provider==='Codex' ? [4,16,8,72] : [3,27,7,62]
  await screen('Summaries',`#summaries/${at(0)}-${at(23)}`,({ page }) => {
    says(page(),'1 conversations started 5 m 1 s conversation time 900 tokens used 0 AI tool calls 2 conversation turns','2 turns 100% 900',
      `Kind of token Usage Tokens Cached context ${kinds[0]}% 610 Cache write ${kinds[1]}% 120 New input ${kinds[2]}% 60 Output ${kinds[3]}% 110`)
  },named([entry]))
  await screen('Summaries list',`#summaries/${at(0)}-${at(23)}`,({ page }) => says(page(),'2 turns 84% 900','1 turn 8% 30','1 turn 5% 20','1 turn 3% 10'),named([entry,...more]))
  const now = Date.now()-60000, today = structuredClone(entry)
  for (const item of [today,...today.turns]) { item.start = now; item.end = now+1000 }
  await screen('About','#about',({ page }) => says(page(),'900 tokens','610 68%','120 13%','60 7%','110 12%',short+' 900 · 100%'),[today])
  await screen('Check these numbers','#day/2026-12-01',({ click, dialog }) => {
    click('inspect',0)
    says(dialog.innerHTML,'100 cached context + 50 cache write + 10 new input + 20 output = 180','200 cached context + 40 cache write + 30 new input + 50 output = 320','610 cached context + 120 cache write + 60 new input + 110 output = 900')
  })
  await t.test(provider+' Conversation',() => {
    const [e] = named([entry]), page = conversation(e,read('?turn=1&call=2&scope=conversation',e))
    // Dollars per million as above. Turn 1: 40 new, 300 cached, 90 stored, 70 out. Turn 2: 20, 310, 30, 40.
    const cost = provider==='Codex' ? { all:'$0.0061', one:'$0.0040', two:'$0.0021', parts:['$0.0001','$0.0003','$0.0002','$0.0020'] } : { all:'$0.0035', one:'$0.0023', two:'$0.0012', parts:['<$0.0001','$0.0003','$0.0001','$0.0010'] }
    says(page.replaceAll('&lt;','<').replaceAll('<$','‹$').replace(/<[^>]+>/g,' ').replaceAll('‹$','<$'),'Turn 1 '+cost.one,'Turn 2 '+cost.two,'Conversation '+cost.all)
    says(page,'Cache read 610 $','Output 110 $','New input 60 $')
    if (background) says(page,'+ 350 tokens in the whole session','It is 28.0% of all tokens in this session. 80.0% of it','whole session 1,250','which this app shows 900','= Background use 350','answered you 300','used as helpers 50')
  })
})
