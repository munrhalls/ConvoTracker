import { readFileSync } from 'node:fs'
import { BAR_STYLE, answerFirst, bar, styles } from './how-it-works.mjs'
import { advanced, usageProof } from './evidence-tests.mjs'
import { explain } from './estimate.mjs'

// The Claude Code versions of How it works and How do you know? Every number about
// the example is worked out here from claude-example.json: token counts only, no
// text or IDs. The look comes from the Codex design files.
const example = JSON.parse(readFileSync(new URL('claude-example.json', import.meta.url), 'utf8'))
const num = n => n.toLocaleString('en-US')
const total = list => list.reduce((a,b) => a+b, 0)
const add = calls => [0,1,2,3].map(i => total(calls.map(c => c.usage[i])))
function share(part, whole) {
  const value = 100*part/whole
  return part && value<0.05 ? '&lt;0.1%' : value.toFixed(1)+'%'
}
const count = (n,name) => n+' '+name+(n===1 ? '' : 's')

// Prices relative to new input. Claude Sonnet 5.5, 1-hour cache, read 22 Dec 2026:
// platform.claude.com/docs/en/about-claude/pricing
const WEIGHT = [1,2,0.05,5]
// All local logs, 23 Dec 2026. Counts only.
export const LOCAL = { copies:10687, noCopy:11, requests:[294,358], onePrompt:[180,197], morePrompts:[4,144], reread:[8996,10347], seen:'88%' }
const TURN = 2, CALL = 0

export function facts(data = example) {
  const calls = data.turns.flat(), all = add(calls)
  const counter = data.counter[data.model]
  // Each call must re-read exactly what the one before it re-read and stored.
  calls.slice(1).forEach((c,i) => {
    const before = calls[i].usage
    if (c.usage[2] !== before[1]+before[2]) throw new Error('Re-reading does not follow at call '+(i+2))
  })
  if (data.requests !== calls.length) throw new Error('Request records and calls differ')
  if (total(calls.map(c => c.lines)) !== data.messageLines) throw new Error('Message lines and calls differ')
  const gap = counter.map((n,i) => n-all[i])
  const last = calls.at(-1).usage
  if (gap[2] !== last[1]+last[2]) throw new Error('The extra call did not re-read the final conversation')
  const weighted = all.map((n,i) => n*WEIGHT[i])
  return { calls, all, total:total(all), counter, gap, weighted, perLine:total(calls.map(c => c.lines*total(c.usage))),
    turns:data.turns.map(t => ({ calls:t, usage:add(t), total:total(add(t)) })) }
}

// Order of the parts everywhere: cached, write, new, output.
const PARTS = [[2,'Cached context','#d0d0d0','#d0d0d0','Cached context'],[1,'Cache write','#4d4d4d;color:#fff','#4d4d4d','Cache write'],
  [0,'New input','#8c8c8c','#8c8c8c','New input'],[3,'Output','#000;color:#fff','#000','Output']]
const link = (id,name) => `<a href="#f-${id}">${name}</a>`
const FIELDS = [link('read','cache_read_input_tokens'),link('write','cache_creation_input_tokens'),link('input','input_tokens'),link('output','output_tokens')]

// '{*type*, message:{id}}' becomes a record skeleton. *x* is a field the app reads.
const skeleton = text => text.replace(/(\*?)([\w-]+)\*?(\s*:)?/g, (_,read,name,nested) =>
  (read ? `<u>"${name}"</u>` : `"${name}"`) + (nested ? ': ' : ': …')).replaceAll('[]','[…]')
const rec = (name,[title,data,role],fields,off='') => `<section class="rec ${off}"><b>${name}</b><div><em><strong>${title}</strong><span>Data: ${data}</span><span>Anatomy: ${role}</span></em>${skeleton(fields)}</div></section>`
const pick = (name,text,fields) => `<section class="pk"><b>${name}</b><div><em>${text}</em>${skeleton(fields)}</div></section>`
const land = (title,rows) => `<div class="land"><h4>Lands in: ${title}</h4>${rows.map(([record,field,text,id,color]) =>
  `<div class="it"${id ? ` id="f-${id}"` : ''}><code><small>${record}</small>${field}</code><span class="ar">→</span><p>${color ? `<i style="background:${color}"></i>` : ''}${text}</p></div>`).join('')}</div>`
const chunk = (color,title,records,gives,picks,lands) => `<div class="group" style="--g:${color}"><div class="chunk" style="border-color:${color}"><h3 style="background:${color}">${title}</h3>${records.join('')}</div>
<div class="go">→</div><div class="right"><div class="trans" style="border-color:${color}"><h4 style="color:${color}">${gives}</h4>${picks.join('')}</div><div class="dn">↓</div><div class="col" style="--c:${color}">${lands.join('')}</div></div></div>`

const COMMON = 'userType, entrypoint, sessionId, version, gitBranch'
const USAGE = 'usage:{*input_tokens*, *cache_creation_input_tokens*, *cache_read_input_tokens*, *output_tokens*, output_tokens_details:{*thinking_tokens*}, server_tool_use:{web_search_requests, web_fetch_requests}, service_tier, cache_creation:{*ephemeral_1h_input_tokens*, *ephemeral_5m_input_tokens*}, inference_geo, *iterations*:[], speed}'
const SOURCE = [
  chunk('#000','Chunk A. The conversation',[
    rec('ai-title',['Conversation title','A short title Claude writes','Conversation. Names it; no token counts'],'{*type*, *aiTitle*, sessionId}')],
    'Chunk A tells you: Which conversation this is',
    [pick('ai-title','The title shown on the Day card','{aiTitle}'),'<div class="src">The file’s name is the conversation ID</div>'],
    [land('the conversation',[['file name','(no field)','Which conversation this is'],['ai-title','aiTitle','Its title'],['user, assistant','cwd','Its project folder name']])]),
  chunk('#4d4d4d','Chunk B. Each conversation turn',[
    rec('user · prompt',['Your prompt','Text, time and who sent it','Conversation turn. It starts here'],`{parentUuid, isSidechain, promptId, *type*, message:{role, *content*}, uuid, *timestamp*, *rowSource*, permissionMode, *promptSource*, *turnOrigin*, *cwd*, ${COMMON}}`),
    rec('user · tool_result',['What a tool returned','The result and its time','Conversation turn. Only the time is used; its cost is in the next call'],`{parentUuid, *type*, message:{role, content:[{*type*, tool_use_id, content, is_error}]}, uuid, *timestamp*, toolUseResult, *cwd*, ${COMMON}}`),
    rec('system · turn_duration',['A conversation turn ends','That it ended','Conversation turn. Closes it'],`{parentUuid, type, *subtype*, durationMs, messageCount, timestamp, uuid, ${COMMON}}`)],
    'Chunk B tells you: When each turn ran and what you asked',
    [pick('user · prompt','Your prompt: text, time and source','{timestamp, promptSource, message:{content}}'),pick('user · tool_result','A tool finished: its time','{timestamp}'),pick('system · turn_duration','The turn is over (only the record type is read)','{subtype}')],
    [land('your prompt and its time',[['user','content','What you asked, also a !command that Claude answered'],['user','promptSource','Keeps your prompts, skips automatic ones'],['user','timestamp','When the turn started']]),
      land('the turn’s end',[['assistant, tool_result','timestamp','The latest one is when the turn ended'],['turn_duration','subtype','What follows is a new turn'],['user, assistant','timestamp','15 minutes with nothing logged: the rest is a new conversation']])]),
  chunk('#757575','Chunk C. Each AI call',[
    rec('assistant',['One piece of Claude’s answer','Thinking, text or a tool request, with the call’s token counts','AI call and its parts. The source of token cost'],
      `{parentUuid, *type*, message:{*model*, *id*, type, role, *content*:[{*type*, thinking, signature, *text*, id, *name*, *input*}], stop_reason, ${USAGE}}, requestId, *uuid*, *timestamp*, *effort*, *perTurnEffort*, *cwd*, ${COMMON}}`)],
    'Chunk C tells you: What the AI did and how many tokens it cost',
    [pick('assistant','Which call, which model and what it did','{timestamp, effort, message:{id, model, content:[{type, text, name, input}]}}'),
      pick('assistant · message.usage','Tokens of one AI call. One call can fill several lines with the same ID and the same counts: counted once','{usage:{input_tokens, cache_creation_input_tokens, cache_read_input_tokens, output_tokens, output_tokens_details:{thinking_tokens}}}')],
    [land('which AI call',[['message','id','The call’s ID; repeated lines are counted once'],['assistant','timestamp','When the call was recorded'],['message','model','Which model ran it'],['assistant','effort','Which effort level it used']]),
      land('what the AI call did',[['content','type','That it was thinking, text or a tool call'],['content','name','Which tool it asked for'],['content','input','Command or path if any, first line'],['content','text','The answer, if the call asked for no tool']]),
      land('the AI call’s token parts',[['usage','cache_read_input_tokens','Cached context','read','#d0d0d0'],['usage','cache_creation_input_tokens','Cache write','write','#4d4d4d'],['usage','input_tokens','New input: only what the cache did not handle','input','#8c8c8c'],['usage','output_tokens','Output','output','#000'],['output_tokens_details','thinking_tokens','Thinking, part of Output','thinking','#333']])])
].join('')

const ASIDE = `<aside><h3>Also in the trace, not part of the cost anatomy</h3><div class="a2"><div>
${rec('cost-state',['Claude Code’s own counter','Tokens per model for the whole session','Not in any total. It is how I check the app and find background use'],'{*type*, sessionId, totalCostUSD, totalDuration, startTime, *modelUsage*:{model:{*inputTokens*, *outputTokens*, thinkingTokens, *cacheReadInputTokens*, *cacheCreationInputTokens*, costUSD}}}')}
${rec('api-request',['A note of each request sent','Model and settings','Not read. It has no token counts'],'{type, sessionId, id, timestamp, version, querySource, params:{model, max_tokens, output_config:{effort}}}')}
</div><div>${[
  ['attachment',['Text added for Claude','Instructions, tools, skills, date','Not read. Its cost is in the input counts'],'{parentUuid, attachment:{type}, type, uuid, timestamp, rendered:[{content}]}'],
  ['api-request-shape, api-request-blob',['What was sent','System prompt, tools, messages','Not read. Its cost is in the input counts'],'{type, sessionId, shapeHash, shape:{system:[], tools:[]}}'],
  ['system · away_summary',['A recap written while you were away','Its text','Not read. The log has no token counts for it'],'{type, subtype, content, timestamp, uuid}'],
  ['mode, permission-mode, last-prompt and others',['Session bookkeeping','Settings and file history','Not read'],'{type, sessionId}']
].map(([name,text,fields]) => rec(name,text,fields,'off')).join('')}</div></div>
<p class="from" style="margin:10px 20px 14px">Plan quota is not in this file. The app can save it from Claude Code’s status line (see the README).</p></aside>`

const BRACE = '<svg class="brace" width="2440" height="190" viewBox="0 0 2440 190"><path d="M8 8C8 70 146 88 390 88H1070C1160 88 1214 112 1220 172C1226 112 1280 88 1370 88H2050C2294 88 2432 70 2432 8" fill="none" stroke="#000" stroke-width="10" stroke-linecap="round"/></svg>'
const wedge = (from,fill,line) => `<svg class="wedge" data-from="${from}" data-fill="${fill}" data-line="${line}"></svg>`
const level = (color,name,detail,segments,from) => `<div class="lvl"><div class="name" style="background:${color}">${name}<small>${detail}</small></div><div class="bar_h">${segments}</div><p class="from">${from}</p></div>`
const term = (name,n,kind='',style='') => `<div class="term ${kind}" style="${style}"><small>${name}</small><b>${num(n)}</b></div>`
const plus = '<span class="op">+</span>'
const sum = (terms,color,name,n,from) => `<div class="eq"><div class="terms">${terms.join(plus)}</div><span class="op">=</span><div class="res" style="background:${color}"><span>${name}</span><b>${num(n)}</b></div></div><p class="from">${from}</p>`

function anatomy(f) {
  const turn = f.turns[TURN], call = turn.calls[CALL], cost = total(call.usage), T = TURN+1, C = CALL+1
  return `<div class="sec" id="derived"><div class="side">Where the tokens went</div><div>
<div class="key"><b>From the trace (the log file):</b> the app reads the number as it is.<br><b>Worked out:</b> the app adds or divides trace numbers. Exact, not estimated.<br>Claude Code writes no total for a call, so every total and percentage is worked out.</div>
${level('#000','Conversation',num(f.total)+' tokens',f.turns.map((t,i) => `<div class="seg ${i===TURN ? 'sel' : ''}" style="flex:${t.total} 1 0;min-width:200px;"><b>Conversation turn ${i+1}</b><span>${num(t.total)} · ${share(t.total,f.total)}</span></div>`).join(''),'Turns: worked out by adding their AI calls.')}
${wedge('.seg.sel','#ececec','#4d4d4d')}
${level('#4d4d4d','Conversation turn '+T,`${num(turn.total)} tokens · ${count(turn.calls.length,'AI call')}`,turn.calls.map((c,i) => `<div class="seg call ${i===CALL ? 'pick' : ''}" style="flex:${total(c.usage)} 1 0;min-width:0px;"><b>AI call ${i+1}</b><span>${num(total(c.usage))}<br>${share(total(c.usage),f.total)}<br>${c.tools.length ? 'Tool call: '+c.tools.join(', ') : 'No tool call'}</span></div>`).join(''),'AI calls: worked out by adding the four parts below.')}
${wedge('.seg.pick','#e0e0e0','#757575')}
${level('#757575','AI call '+C,`${num(cost)} tokens · ${share(cost,f.total)} of conversation`,PARTS.map(([i,name,color]) => `<div class="seg" style="flex:${call.usage[i]} 1 0;min-width:${i===3 ? 330 : 250}px;background:${color}"><b>${name}</b><span>${num(call.usage[i])} · ${share(call.usage[i],cost)} of this call</span>${i===3 ? `<div class="reason">Thinking (part of output)<br>${num(call.thinking)} tokens</div>` : ''}</div>`).join(''),
  `All from the trace, record assistant → message.usage:<br>${PARTS.map(([,name],k) => name+' = '+FIELDS[k]).join(' · ')}<br>Thinking = ${link('thinking','thinking_tokens')}`)}
<p class="intro wide">Box widths follow tokens. Very small parts are widened so they can be read.</p>
<div class="calc"><h3>How the total is calculated</h3>
${sum(PARTS.map(([i,name,color]) => term(name,call.usage[i],'','background:'+color)),'#757575','AI call '+C,cost,'The four parts are from the trace and do not overlap. The total is worked out.')}
${sum(turn.calls.map((c,i) => term('AI call '+(i+1),total(c.usage),'call')),'#4d4d4d','Conversation turn '+T,turn.total,'Worked out from the AI calls.')}
<div class="terms all">${f.turns.map((t,i) => term('Turn '+(i+1),t.total,i===TURN ? 'sel' : '')).join(plus)}</div><div class="op down_eq">=</div>
<div class="total"><span>Total conversation cost</span><b>${num(f.total)} tokens</b></div><p class="from">Worked out from the turns. It covers the calls that answered your prompts. Claude Code also makes background calls without leaving token counts: <a href="/app#evidence/claude">see what is missing</a>.</p></div></div></div>`
}

const stack = (usage,scale) => `<div class="stk">${PARTS.map(([i,,,color]) => `<i style="width:${(100*usage[i]/scale).toFixed(3)}%;background:${color}"></i>`).join('')}</div>`
function growth(f) {
  const step = 1374/f.calls.length, peak = Math.max(...f.calls.map(c => total(c.usage)))
  let first = 0
  const spans = f.turns.map(t => { const from = first; first += t.calls.length; return [from,first] })
  const chart = now => spans.slice(0,now+1).map(([from,to],t) => f.calls.slice(from,to).map((c,k) => {
    let y = 296
    return PARTS.map(([i,,,color]) => {
      const height = 260*c.usage[i]/peak
      y -= height
      return `<rect x="${(23+(from+k)*step).toFixed(1)}" y="${y.toFixed(1)}" width="${(step*0.85).toFixed(1)}" height="${height.toFixed(1)}" fill="${color}" opacity="${t===now ? 1 : 0.4}"/>`
    }).join('')
  }).join('')).join('') + spans.map(([from,to],t) => { const a = 23+from*step, b = 23+to*step-step*0.15
    return `<path d="M${a.toFixed(1)} 302H${b.toFixed(1)}" stroke="#000" stroke-width="${t===now ? 5 : 1.5}"/><text x="${((a+b)/2).toFixed(1)}" y="324" text-anchor="middle" font-size="18" font-weight="${t===now ? 700 : 400}">T${t+1}</text>` }).join('')
  return f.turns.map((t,i) => {
    const far = add(f.turns.slice(0,i+1).flatMap(x => x.calls)), sofar = total(far)
    return `<div class="turn"><div class="tl"><h4>Conversation turn ${i+1}<span>${num(t.total)} tokens · ${count(t.calls.length,'AI call')}</span></h4><svg width="1420" height="330" viewBox="0 0 1420 330" aria-hidden="true">${chart(i)}</svg></div>
<div class="tr">${PARTS.map(([k,,,color,name],n) => `<div class="pl${n ? '' : ' main'}"><i style="background:${color}"></i><span>${name}</span><b>${num(t.usage[k])}</b><em>${share(t.usage[k],t.total)} of turn</em></div>`).join('')}</div>
<div class="cum"><p>After turn ${i+1}: <b>${num(sofar)}</b> tokens so far, <b class="big">${num(far[2])}</b> of them cached context (${share(far[2],sofar)})</p><div style="width:${(100*sofar/f.total).toFixed(3)}%">${stack(far,sofar)}</div></div></div>`
  }).join('')
}

function weigh(f) {
  const bar = (title,values,note='') => { const all = total(values)
    return `<div class="sh"><h5>${title}</h5>${stack(values,all)}<p>${PARTS.map(([i,,,color,name]) => `<span><i style="background:${color}"></i>${name} <b>${share(values[i],all)}</b></span>`).join('')}</p>${note}</div>` }
  const few = f.turns.at(-1), many = f.turns[TURN]
  return `<h3 class="q">When is cached context cheap, and when is it expensive?</h3><div class="three">
<div><h4>Cheap: it is still cached</h4><strong>1/20</strong><p>A cached token costs 20 times less than new input.</p><p class="from">From Anthropic’s price list, for this model.</p></div>
<div><h4>Expensive: the cache is gone</h4><strong>40×</strong><p>After a break of more than an hour, the whole context has to be stored again. Storing costs 40 times as much as re-reading. This did not happen here.</p><p class="from">Price list: storing for 1 hour costs 2× new input. One hour is Claude Code’s default on a subscription. Subagents, and use beyond your plan’s limit, get 5 minutes: storing then costs 1.25×.</p></div>
<div><h4>It grows with: size × AI calls</h4><strong>${(many.usage[2]/few.usage[2]).toFixed(1)}×</strong><p>Turn ${f.turns.length} had ${count(few.calls.length,'AI call')}: ${num(few.usage[2])} cached tokens. Turn ${TURN+1} had ${many.calls.length} calls on a context of similar size: ${num(many.usage[2])}.</p><p class="from">Worked out from ${link('read','cache_read_input_tokens')}.</p></div></div>
<div class="weigh">${bar('Counted in tokens (worked out from the trace)',f.all)}${bar('Tokens × price, from Anthropic’s price list',f.weighted,'<small>Claude Sonnet 5.5, compared with new input: cached ×0.05, cache write ×2 (kept for 1 hour), output ×5. This is what the app calls usage. <a href="#usage">Part 3</a> shows how well it fits a real limit.</small>')}</div>`
}

// The Codex design has a second markup for narrow windows. Here the same markup is
// stacked instead: source, what it gives, where it lands.
const NARROW = `@media (max-width:1199.98px){main,.rawlog{display:block}.group{display:flex;flex-direction:column;align-items:center;margin-bottom:60px}.group>*{width:min(780px,100%);box-sizing:border-box}
.chunk .rec{margin-left:280px}.go{transform:rotate(90deg);width:auto}.go,.dn{color:var(--g);font-size:56px;line-height:70px;text-align:center}
.chunk::before,.trans::before,.col::before{display:block;width:max-content;font:700 16px/22px Jost,system-ui,sans-serif;letter-spacing:.04em;text-transform:uppercase;border:2px solid #000;border-radius:8px;padding:2px 10px;margin:10px 14px;background:#fff;color:#000}
.chunk::before{content:'1 · Source of data'}.trans::before{content:'2 · Extracting the data needed';margin-left:-10px}.col::before{content:'3 · Where each item lands';margin:0 0 -12px}
aside{margin:20px auto}.brace{max-width:100%;height:auto}}
.chunk .rec{min-height:130px}.src{box-sizing:border-box;max-width:100%;padding:8px 16px;font-size:19px;text-align:center}
.sh p{flex-wrap:wrap}.term{overflow-wrap:anywhere}`

function exampleCall(f) {
  const [fresh,write,carried,output] = f.turns[TURN].calls[CALL].usage
  return { carried, write, fresh, output }
}

export async function howItWorksClaude() {
  const f = facts()
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>TokenCostLens · how it works · Claude Code</title>
<style>${await styles('how-it-works')}${BAR_STYLE}${NARROW}</style><link rel="icon" href="/icon.svg" type="image/svg+xml"><link rel="stylesheet" href="/topbar.css"><script type="module" src="/how-wedges.mjs"></script><script type="module" src="/estimate.mjs"></script></head><body>
${bar('How it works')}<nav id="tabs"><span><a href="/how-it-works">Codex</a></span><span class="on" aria-current="page">Claude Code</span><a href="/app#evidence/claude">How do you know?</a></nav>
<h1>Where the tokens of a Claude Code conversation go</h1><main>${answerFirst(`<div class="head"><h2>1. The real conversation data file, called “trace”</h2><p class="intro">Claude Code log, ${example.lines} lines, grouped into three chunks. Underlined: the main fields the app reads. Long records are shortened.</p></div>
${SOURCE}${ASIDE}${BRACE}<div class="head"><h2>2. Conversation anatomy</h2></div>${anatomy(f)}${BRACE}
<div class="head"><h2>3. Growth trends of cost</h2><p class="lead">Every AI call reads its context again: instructions and the conversation so far. By the end, <b>${num(f.all[2])} of ${num(f.total)} tokens (${share(f.all[2],f.total)})</b> are cached context.</p>
<div class="leg">${PARTS.map(([,,,color,name]) => `<span><i style="background:${color}"></i>${name}</span>`).join('')}</div><p class="from" style="text-align:center;margin:0 0 18px">Every token count in this part is worked out by adding up AI calls:<br>${FIELDS.join(' · ')}</p></div>
<div class="sec" id="growth"><div class="side">Growth trends of cost</div><div>${growth(f)}${weigh(f)}</div></div>`)}</main>${explain('Claude Code',example.model,exampleCall(f))}</body></html>`
}

const two = (wrong,found) => `<div class="two"><div class="bad"><h3>If this were wrong</h3><p>${wrong}</p></div><div class="good"><h3>What you find</h3><p>${found}</p></div></div>`
const step = (n,title,body,last='') => `<section class="step ${last}"><div class="no">${n}</div><div class="box"><h2>${title}</h2>${body}</div></section>`
const so = text => `<p class="so">${text}</p>`
const seg = (kind,n,label=num(n),style='') => `<i class="${kind}" style="flex:${n};${style}">${label}</i>`
const row = (name,segments,small='') => `<span>${name}${small ? `<small>${small}</small>` : ''}</span><div class="bar">${segments}</div>`
const outside = (url,name) => `<a href="${url}" target="_blank" rel="noreferrer">${name}</a>`

export function evidenceClaude() {
  const f = facts(), T = TURN+1
  const [a,b,c] = f.turns[TURN].calls.map(x => x.usage)
  const [fresh,write,read,output] = a, cost = total(a), n = f.calls.length
  const missing = total(f.gap), helper = Object.entries(example.counter).filter(([model]) => model !== example.model).map(([,u]) => total(u))
  const names = [['Re-read from the cache',2],['Stored in the cache',1],['New input',0],['Output',3]]
  const end = b[2]+b[1]+c[1], shown = f.weighted[2]/total(f.weighted)
  return `<main class="ev">
<h1>How do you know the numbers are right?</h1>
<p class="lead">Follow one real Claude Code conversation. Each step stands on the one before it. At each step ask: if this were wrong, what would you see? Further down, “Advanced” shows how the app itself is tested.</p>
${step(1,'Where do the numbers come from?',`<p>From Claude Code itself. Each time Claude answers you, Claude Code saves a note in a file on your computer. The note says how many tokens were used. A token is a small piece of text, such as a short word. The app takes every token count from these notes. It never guesses one. Only the split of output into work and answer is an estimate, and the app says so.</p>
<div class="slip"><b>One real note: AI call ${CALL+1} of turn ${T}</b><table>
<tr><td>Read before and remembered (cache read)</td><td>${num(read)}</td></tr><tr><td>Newly stored for later (cache write)</td><td>${num(write)}</td></tr><tr><td>Other new input</td><td>${num(fresh)}</td></tr><tr><td>Output: everything Claude wrote</td><td>${num(output)}</td></tr><tr class="in"><td>of that, thinking</td><td>${num(f.turns[TURN].calls[CALL].thinking)}</td></tr></table></div>
${two(`One answer can fill several lines in the file, and each line repeats the same note. An app that adds up every line would say ${num(f.perLine)} instead of ${num(f.total)}.`,`${example.messageLines} lines, but only ${n} different answer IDs. The app counts each ID once: ${n} AI calls.`)}`)}
${so('So you know these are the right notes. Next: is a note read correctly?')}
${step(2,'Do the parts add up for one AI call?',`<p>Claude Code writes four parts and no total. The app adds the four parts. That is right only if they do not overlap.</p>
<div class="bars">${row('The app’s parts',seg('cached',read,`Cached context<br>${num(read)}`)+seg('write',write,`Cache write<br>${num(write)}`,'min-width:96px')+seg('new',fresh,`New input<br>${num(fresh)}`,'min-width:84px')+seg('out',output,`Output<br>${num(output)}`,'min-width:74px'))}</div>
<p class="sum">${num(read)} + ${num(write)} + ${num(fresh)} + ${num(output)} = ${num(cost)}</p>
${two(`Say the remembered text were already inside “new input”. Then new input could not be smaller than ${num(read)}. The note says ${num(fresh)}.`,`The parts are separate. Each note also holds a second copy of the four numbers. In all my logs on 23 December 2026 the two copies agree for all ${num(LOCAL.copies)} answers that have both. ${LOCAL.noCopy} answers have no second copy. The app compares them each time you load it.`)}
<p class="limit">Anthropic gives the same rule: total input = cache read + cache write + input. ${outside('https://platform.claude.com/docs/en/build-with-claude/prompt-caching','Anthropic’s caching guide')}</p>`)}
${so('So each call is right. Next: are all the calls there?')}
${step(3,'Is anything missing or counted twice?',`<p>Claude Code keeps two other records that are not in the app’s totals. One lists the requests sent for your conversation. The other is its own token counter for the whole session. I compared this example with both.</p>
<table><tr><th>${num(n)} calls in the app, ${num(example.requests)} requests in the list</th><th>The app’s sum</th><th>Claude Code’s own counter</th><th>Not in the app</th></tr>
${names.map(([name,i]) => `<tr><td>${name}</td><td>${num(f.all[i])}</td><td>${num(f.counter[i])}</td><td>${num(f.gap[i])}</td></tr>`).join('')}
<tr class="key"><td>Total</td><td>${num(f.total)}</td><td>${num(total(f.counter))}</td><td>${num(missing)}</td></tr></table>
${two('A lost answer would make the request list longer than the app’s list. An answer counted twice would make the app’s list longer.',`Every answer to a prompt is there, once. But the counter is ${num(missing)} higher (${share(missing,total(f.counter))}). So <b>Claude Code made at least one more call and left no note of it.</b>`)}
<p class="limit"><b>What was that call?</b> The re-read part gives it away. The extra ${num(f.gap[2])} is exactly the size of the finished conversation. So something read the whole conversation once more after the last answer. This log also holds one automatic recap, written while the user was away. That is the likely reason, but the log does not say so. Claude Code can also suggest your next prompt this way. ${outside('https://code.claude.com/docs/en/costs#background-token-usage','Anthropic on background use')}</p>
<p class="note"><b>Is this common? Yes, when you send more than one prompt, so totals for Claude Code run low.</b> In my own logs on 23 December 2026 the app equals the counter in ${LOCAL.onePrompt[0]} of ${LOCAL.onePrompt[1]} sessions with one prompt, but in only ${LOCAL.morePrompts[0]} of ${LOCAL.morePrompts[1]} sessions with more. Over all of them the app shows ${LOCAL.seen} of the tokens in the counter, for the models that answered.</p>
<p class="limit"><b>Does the request list always fit?</b> No. In my own logs it has exactly one request per answer in ${LOCAL.requests[0]} of ${LOCAL.requests[1]} log files. In most of the others it is longer. A request that was stopped or sent again would explain that, but I did not trace each one. The app does not use this list.</p>`)}
${so('So the answers are all there, and you know what is not. Next: why is the total so big?')}
${step(4,'Is most of it really the same conversation, read again?',`<p>Yes. Claude does not keep the conversation in its head. Every call reads it again from the start. If that is true, each call should re-read exactly what the call before it re-read and stored.</p>
<div class="bars">${[a,b,c].map((u,i) => row(`Call ${i+1} re-read`,seg('cached',u[2])+seg('write',u[1],num(u[1]),'min-width:64px')+`<i class="none" style="flex:${end-u[2]-u[1]}"></i>`,'then stored new text')).join('')}</div>
<p class="limit">${num(a[2])} + ${num(a[1])} = ${num(b[2])}, which is what call 2 re-read. ${num(b[2])} + ${num(b[1])} = ${num(c[2])}, which is what call 3 re-read.</p>
${two('The re-read amount would not follow the call before it.',`It follows to the exact token in all ${n-1} calls that have a call before them. Added up, re-reading is ${share(f.all[2],f.total)} of the conversation.`)}
<p class="limit">This is a tidy example. In all my logs on 23 December 2026 it follows exactly in ${num(LOCAL.reread[0])} of ${num(LOCAL.reread[1])} calls. In the others the cache changed in between, for example through a background call or a long pause. I did not check each one.</p>`)}
${so('So the size is explained. Next: does re-reading cost as much as new text?')}
${step(5,'Is re-read text really cheaper?',`<p>Yes, by Anthropic’s own price list. This step cannot come from the file, so here is the source. Compared with new input, for this model:</p>
<div class="bars">${row('Stored for one hour',seg('write',200,'2 times as much'))}${row('New input',seg('new',100,'1')+'<i class="none" style="flex:100"></i>')}${row('Re-read',seg('cached',5,'')+'<i class="none" style="flex:195;place-items:center start;padding-left:12px">0.05, or 20 times less</i>')}</div>
${two(`Anthropic’s price list would show other numbers. Prices can change, so look for yourself: ${outside('https://platform.claude.com/docs/en/about-claude/pricing','Claude pricing')}`,`These are the prices for Claude Sonnet 5.5, read on 22 December 2026. Re-reading is ${share(f.all[2],f.total)} of the tokens but about ${Math.round(100*shown)}% of the cost at list prices. So a token count alone says little about usage.`)}`)}
${so('So tokens do not all count the same. Next: does your limit follow the price?')}
${usageProof('claude')}
${step(7,'What can you not prove?',`<p>The app can only be as complete as the notes Claude Code leaves.</p>
<div class="three"><div><h3>Background calls</h3><p>Step 3 shows they exist and use tokens. The app’s totals do not include them. Each conversation’s page shows them separately, as “Background use”. Smaller helper models can also run: here one used ${num(total(helper))} tokens that only the counter shows.</p></div>
<div><h3>Claude Code’s own counting</h3><p>You can check that its records agree with each other. The words are not counted again.</p></div>
<div><h3>The exact formula of your limit</h3><p>Anthropic does not publish it. Step 6 shows that price fits. Some other weights fit about as well, so trust big differences, not small ones.</p></div></div>`,'last')}
<section class="own"><h2>Now check your own conversation</h2><p>The app checks every conversation it finds. Open one, and the box at the top shows how many numbers were compared with the log and what was wrong. On Day, press “Check these numbers” to see each call next to the original note.</p><button type="button" data-action="checkOwn">Check my conversations</button></section>
${advanced('claude')}
</main>`
}
