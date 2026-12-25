// Writes made-up Claude Code and Codex logs to a new folder, to redraw docs/screenshot.png
// without real conversations. Every name, prompt and number is invented.
// Usage: node docs/made-logs.mjs <new folder>
// Open them in a second copy of the app. The app remembers every call it has seen, so your
// own copy would later report these calls as missing.
// The screenshot is the Costs screen on 25 December, 1280 px wide.
import { mkdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

if (!process.argv[2]) {
  console.error('Usage: node docs/made-logs.mjs <new folder>')
  process.exit(1)
}
const root = resolve(process.argv[2])
mkdirSync(root) // Fails when it exists, so it can never write into real logs.

// The same numbers on every run.
let seed = 7
const between = (low,high) => {
  seed = seed*48271 % 2147483647
  return low + Math.floor(seed/2147483647*(high-low))
}
const id = n => '00000000-0000-4000-8000-' + String(n).padStart(12,'0')
const lines = rows => rows.map(row => JSON.stringify(row)).join('\n') + '\n'
const save = (path,rows) => {
  mkdirSync(join(root,...path.slice(0,-1)),{ recursive:true })
  writeFileSync(join(root,...path),lines(rows))
}

// provider, day in December 2026, hour, project, calls in each turn, prompts, and what differs from Opus or Astra
const conversations = [
  ['claude',22,9,'bookshop',[6,11,9,14,8],['Add a wish list to the book page','Save the wish list for signed-in readers','The heart icon does not update after a click','Write tests for the wish list','Explain what changed, in five lines']],
  ['codex',22,11,'weather-app',[5,8,7],['Show the forecast for the next seven days','Cache the forecast for ten minutes','Why is the first load slow?']],
  ['claude',22,14,'recipe-site',[4,7],['Make the recipe page printable','Hide the comments in print']],
  ['codex',22,16,'bookshop',[3,5],['Review the checkout form for missing labels','Fix the two labels you found']],
  ['claude',21,10,'weather-app',[7,9,6],['Add a dark theme','Follow the system setting','Check the contrast of the chart']],
  ['codex',21,15,'recipe-site',[6,4],['Import recipes from a CSV file','Report the rows that fail']],
  ['claude',18,9,'bookshop',[8,12,10],['Search books by author','Rank exact matches first','Add paging to the results']],
  ['codex',17,13,'weather-app',[5,6],['Convert wind speed to km/h','Round it to whole numbers']],
  ['claude',16,10,'recipe-site',[5,8],['Scale ingredients by servings','Handle fractions such as 1/3 cup']],
  ['claude',24,10,'weather-app',[22,31,18,9],['Move the weather map to the new tile service','Fix the tiles that load twice when you zoom','Load only the tiles you can see','Write down how the map works now']],
  ['codex',24,13,'bookshop',[12,16,4],['Speed up the search for long titles','Keep the results in order while typing','Remove the old search code'],{ model:'gpt-6.2-sol' }],
  ['claude',24,17,'recipe-site',[3],['What does the import script do?'],{ model:'claude-haiku-5-5' }],
  ['claude',23,11,'recipe-site',[14,6],['Let readers rate a recipe','Show the average with one decimal'],{ model:'claude-sonnet-5-6' }],
  ['codex',23,16,'weather-app',[5],['Review the last commit'],{ model:'codex-review-preview' }],
  ...[8,9,10,11,12,13].map(hour => ['claude',24,hour,'bookshop',[2],['Sum up the open issues in one line'],{ model:'claude-haiku-5-5', scripted:true }]),
  ...[8,20].map(hour => ['codex',23,hour,'weather-app',[3],['Check the forecast service and report errors'],{ model:'gpt-6-luna', scripted:true }]),
  // A helper started from the first conversation of the 24th.
  ['claude',24,10,'weather-app',[4],['Find every place that loads a map tile'],{ model:'claude-haiku-5-5', subagentOf:10 }]
]

conversations.forEach(([tool,day,hour,project,turns,prompts,{ model = tool==='codex' ? 'gpt-6.3-astra' : 'claude-opus-5-6', scripted, subagentOf } = {}],n) => {
  let time = +new Date(2026,11,day,hour,between(2,25))
  const stamp = () => new Date(time).toISOString()
  const cwd = '/projects/' + project, trace = id(n+1), rows = []
  let context = 0, call = 0
  const thread = { input_tokens:0, cached_input_tokens:0, cache_write_input_tokens:0, output_tokens:0, reasoning_output_tokens:0, total_tokens:0 }
  const add = (sum,u) => { for (const field in sum) sum[field] += u[field] }
  if (tool === 'codex') rows.push({ type:'session_meta', timestamp:stamp(), payload:{ id:trace, cwd, originator:scripted ? 'codex_exec' : 'codex-tui' } })
  turns.forEach((count,t) => {
    const turn = trace + '-' + t, used = Object.fromEntries(Object.keys(thread).map(field => [field,0]))
    if (tool === 'codex') rows.push(
      { type:'event_msg', timestamp:stamp(), payload:{ type:'task_started', turn_id:turn } },
      { type:'turn_context', timestamp:stamp(), payload:{ model, effort:'high' } },
      { type:'event_msg', timestamp:stamp(), payload:{ type:'item_completed', item:{ type:'UserMessage', content:[{ type:'text', text:prompts[t] }] } } })
    else rows.push({ type:'user', timestamp:stamp(), cwd, entrypoint:scripted ? 'sdk-cli' : 'cli', promptSource:'typed', message:{ role:'user', content:prompts[t] } })
    for (let i = 0; i < count; i++) {
      time += between(6,40)*1000
      const last = i === count-1
      const added = call ? between(900,5200) : between(14000,21000), output = between(140,last ? 1500 : 900)
      const thinking = Math.floor(output*between(20,60)/100), answer = 'Done. The change is in place and the checks pass.'
      const [name,argument] = [['Read','src/page.js'],['Edit','src/page.js'],['Bash','npm test'],['Grep','wishlist']][between(0,4)]
      if (tool === 'codex') {
        const u = { input_tokens:context+added, cached_input_tokens:context, cache_write_input_tokens:0, output_tokens:output, reasoning_output_tokens:thinking, total_tokens:context+added+output }
        add(used,u)
        add(thread,u)
        if (!last) rows.push({ type:'response_item', timestamp:stamp(), payload:{ type:'function_call', name:'shell', arguments:JSON.stringify({ cmd:argument }) } })
        rows.push({ type:'token_usage_record', timestamp:stamp(), payload:{ turn_id:turn, response_id:turn+'-'+i, usage:u, turn_token_usage:{ ...used }, thread_token_usage:{ ...thread } } })
      } else {
        const fresh = between(2,9), write = added-fresh
        const u = { input_tokens:fresh, cache_creation_input_tokens:write, cache_read_input_tokens:context, output_tokens:output,
          output_tokens_details:{ thinking_tokens:thinking }, cache_creation:{ ephemeral_1h_input_tokens:write, ephemeral_5m_input_tokens:0 } }
        rows.push({ type:'assistant', timestamp:stamp(), cwd, uuid:turn+'-'+i, effort:model.includes('haiku') ? 'low' : 'high', message:{ id:'msg-'+turn+'-'+i, role:'assistant', model, usage:u,
          content:[{ type:'thinking', thinking:'' }, ...last ? [{ type:'text', text:answer }] : [{ type:'tool_use', name, input:{ command:argument } }, ...call%7===3 ? [{ type:'tool_use', name:'Glob', input:{ pattern:'src/**' } }] : []]] } })
      }
      context += added+output
      call++
      if (last && tool === 'codex') rows.push({ type:'event_msg', timestamp:stamp(), payload:{ type:'task_complete', turn_id:turn, last_agent_message:answer } })
    }
    time += between(60,420)*1000
  })
  if (tool === 'codex') save(['codex','sessions','2026','12',String(day),`rollout-${trace}.jsonl`],rows)
  else save(['claude','projects','-projects-'+project,...subagentOf ? [id(subagentOf),'subagents','agent-'+trace+'.jsonl'] : [trace+'.jsonl']],rows)
})
const set = process.platform === 'win32' ? (name,value) => `$env:${name}='${value}'` : (name,value) => `export ${name}='${value}'`
console.log(`Made-up logs are in ${root}
In a second copy of TokenCostLens, not the one you use, run:
${set('CLAUDE_CONFIG_DIR',join(root,'claude'))}
${set('CODEX_HOME',join(root,'codex'))}
node server.mjs 4318`)
