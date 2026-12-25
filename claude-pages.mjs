import { readFileSync } from 'node:fs'
import { howPage } from './how-it-works.mjs'
import { advanced, evidencePage, limitStep, OWN } from './evidence-tests.mjs'
import { count, share } from './how-parts.mjs'
import { READ } from './estimate.mjs'

// The Claude Code versions of How it works and How do you know? Every number about
// the example is worked out here from claude-example.json: token counts only, no
// text or IDs. The look comes from the Codex design files.
const example = JSON.parse(readFileSync(new URL('claude-example.json', import.meta.url), 'utf8'))
const num = n => n.toLocaleString('en-US')
const total = list => list.reduce((a,b) => a+b, 0)
const add = calls => [0,1,2,3].map(i => total(calls.map(c => c.usage[i])))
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

const link = (id,name) => `<a data-ctl="internal" href="#f-${id}">${name}</a>`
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
    [pick('ai-title','The title the app shows','{aiTitle}'),'<div class="src">The file’s name is the conversation ID</div>'],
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
      land('the AI call’s token parts',[['usage','cache_read_input_tokens','Cache read','read','#d0d0d0'],['usage','cache_creation_input_tokens','Cache write','write','#4d4d4d'],['usage','input_tokens','New input: only what the cache did not handle','input','#8c8c8c'],['usage','output_tokens','Output','output','#000'],['output_tokens_details','thinking_tokens','Thinking, part of Output','thinking','#333']])])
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
<p class="from" style="margin:10px 20px 14px">The percentage of your limit is not in this file.</p></aside>`

export const howItWorksClaude = () => howPage({ data:example, provider:'Claude Code', at:{ T:TURN, C:CALL },
  raw:`<div class="head"><h2>The real conversation data file, called “trace”</h2><p class="intro">Claude Code log, ${example.lines} lines, grouped into three chunks. Underlined: the main fields the app reads. Long records are shortened.</p></div>${SOURCE}${ASIDE}`,
  fields:`From the log, record assistant → message.usage. ${['Cache read','Cache write','New input','Output'].map((name,k) => name+' = '+FIELDS[k]).join('. ')}. Thinking = ${link('thinking','thinking_tokens')}.`,
  after:'It covers the calls that answered prompts. Claude Code also makes background calls without leaving token counts: <a data-ctl="internal" href="/evidence/claude">see what is missing</a>.',
  cards:f => { const few = f.turns.at(-1), many = f.turns[TURN]
    return [['Cheap: still in the cache',`1/${f.price.fresh/f.price.carried}`,`A token read from the cache costs ${f.price.fresh/f.price.carried} times less than new input.`,'From Anthropic’s price list, for this model.'],
      ['Dear: no longer in the cache',`${f.price.write/f.price.carried}×`,`After a break of more than an hour, the whole context is stored again. Storing costs ${f.price.write/f.price.carried} times as much as reading. That did not happen in this example.`,'From Anthropic’s price list. One hour is Claude Code’s default on a subscription. Subagents, and use beyond your plan’s limit, get 5 minutes.'],
      ['Grows with every AI call',(many.usage.carried/few.usage.carried).toFixed(1)+'×',`Turn ${f.turns.length} had ${count(few.calls.length,'AI call')} and read ${num(few.usage.carried)} tokens from the cache. Turn ${TURN+1} had ${many.calls.length} calls on a context of similar size and read ${num(many.usage.carried)}.`,'Worked out from the log.']] } })

const two = (wrong,found) => `<div class="two"><div class="bad"><h3>If this were wrong</h3><p>${wrong}</p></div><div class="good"><h3>What you find</h3><p>${found}</p></div></div>`
const step = (n,title,body,last='') => `<section class="step ${last}"><div class="no">${n}</div><div class="box"><h2>${title}</h2>${body}</div></section>`
const so = text => `<p class="so">${text}</p>`
const seg = (kind,n,label=num(n),style='') => `<i class="${kind}" style="flex:${n};${style}">${label}</i>`
const row = (name,segments,small='') => `<span>${name}${small ? `<small>${small}</small>` : ''}</span><div class="bar">${segments}</div>`
const outside = (url,name) => `<a data-ctl="external" href="${url}" target="_blank" rel="noreferrer">${name}</a>`

export function evidenceClaude() {
  const f = facts(), T = TURN+1
  const [a,b,c] = f.turns[TURN].calls.map(x => x.usage)
  const [fresh,write,read,output] = a, cost = total(a), n = f.calls.length
  const missing = total(f.gap), helper = Object.entries(example.counter).filter(([model]) => model !== example.model).map(([,u]) => total(u))
  const names = [['Cache read',2],['Cache write',1],['New input',0],['Output',3]]
  const end = b[2]+b[1]+c[1], shown = f.weighted[2]/total(f.weighted)
  return evidencePage('Claude Code',`<h1>How do you know the numbers are right?</h1>
<p class="lead">Follow one real Claude Code conversation. Each step stands on the one before it. At each step ask: if this were wrong, what would you see? Further down, “Advanced” shows how the app itself is tested.</p>
${step(1,'Where do the numbers come from?',`<p>From Claude Code itself. Each time Claude answers you, Claude Code saves a note in a file on your computer. The note says how many tokens were used. A token is a small piece of text, such as a short word. The app takes every token count from these notes. It never guesses one.</p>
<div class="slip"><b>One real note: AI call ${CALL+1} of turn ${T}</b><table>
<tr><td>Read before and remembered (cache read)</td><td>${num(read)}</td></tr><tr><td>Newly stored for later (cache write)</td><td>${num(write)}</td></tr><tr><td>Other new input</td><td>${num(fresh)}</td></tr><tr><td>Output: everything Claude wrote</td><td>${num(output)}</td></tr><tr class="in"><td>of that, thinking</td><td>${num(f.turns[TURN].calls[CALL].thinking)}</td></tr></table></div>
${two(`One answer can fill several lines in the file, and each line repeats the same note. An app that adds up every line would say ${num(f.perLine)} instead of ${num(f.total)}.`,`${example.messageLines} lines, but only ${n} different answer IDs. The app counts each ID once: ${n} AI calls.`)}`)}
${so('So you know these are the right notes. Next: is a note read correctly?')}
${step(2,'Do the parts add up for one AI call?',`<p>Claude Code writes four parts and no total. The app adds the four parts. That is right only if they do not overlap.</p>
<div class="bars">${row('The app’s parts',seg('cached',read,`Cache read<br>${num(read)}`)+seg('write',write,`Cache write<br>${num(write)}`,'min-width:96px')+seg('new',fresh,`New input<br>${num(fresh)}`,'min-width:84px')+seg('out',output,`Output<br>${num(output)}`,'min-width:74px'))}</div>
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
<div class="bars">${row('Cache write, 1 hour',seg('write',200,'2 times as much'))}${row('New input',seg('new',100,'1')+'<i class="none" style="flex:100"></i>')}${row('Cache read',seg('cached',5,'')+'<i class="none" style="flex:195;place-items:center start;padding-left:12px">0.05, or 20 times less</i>')}</div>
${two(`Anthropic’s price list would show other numbers. Prices can change, so look for yourself: ${outside('https://platform.claude.com/docs/en/about-claude/pricing','Claude pricing')}`,`These are the prices for Claude Sonnet 5.5, read on ${READ}. Re-reading is ${share(f.all[2],f.total)} of the tokens but about ${Math.round(100*shown)}% of the dollars at list price. So a token count alone says little about cost.`)}`)}
${so('So tokens do not all count the same. Next: can dollars tell how much of your limit was used?')}
${limitStep('claude')}
${step(7,'What can you not prove?',`<p>The app can only be as complete as the notes Claude Code leaves.</p>
<div class="three"><div><h3>Background calls</h3><p>Step 3 shows they exist and use tokens. The app’s totals do not include them. Each conversation’s page shows them separately, as “Background use”. Smaller helper models can also run: here one used ${num(total(helper))} tokens that only the counter shows.</p></div>
<div><h3>Claude Code’s own counting</h3><p>You can check that its records agree with each other. The words are not counted again.</p></div>
<div><h3>The exact formula of your limit</h3><p>Anthropic does not publish it. Step 6 shows that dollars do not give it either.</p></div></div>`,'last')}
${OWN}
${advanced('claude')}`)
}
