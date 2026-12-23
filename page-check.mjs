// The last step of the check: the numbers printed on the conversation page. It reads the page's
// own text and compares every number, each beside its label, with the counts from the log.
// `turns` holds, per turn, its calls as [cached context, cache write, new input, output, total, tool calls].
const TOTAL = 4, TOOLS = 5
const LABELS = ['Cached context','Cache write','New input','Output']
const num = n => n.toLocaleString('en-US')
const add = (calls,i=TOTAL) => calls.reduce((n,c) => n+c[i],0)
function share(part,whole) {
  const tenths = whole ? 1000*part/whole : 0
  if (part && tenths<0.5) return '<0.1%'
  if (part<whole && tenths>=999.5) return '>99.9%'
  return (tenths/10).toFixed(1)+'%'
}

// Prompts, titles, clock times, background use and the usage estimate are not part of this check.
export function pageText(html) {
  return html.replace(/<h1>[\s\S]*?<\/h1>|<p class="meta"><b>[\s\S]*?<\/b>|<span title="[^"]*">[\s\S]*?<\/span>|<svg[\s\S]*?<\/svg>|<section id="(?:background|check|estimate)"[\s\S]*?<\/section>/g,' ')
    .replace(/<[^>]+>/g,' ').replaceAll('&lt;','<').replaceAll('&gt;','>').replaceAll('&amp;','&').replace(/\s+/g,' ')
}

export function checkPage(html,turns) {
  const all = turns.flat(), total = add(all), wrong = []
  let text = pageText(html), compared = 0
  const some = (list,from,to) => list.slice(from-1,to ?? from)
  // `expected` gives, for each group of the pattern after `skip`, what the log says. `all` is how
  // many turns or AI calls the places must cover, so a number that lost its label is noticed too.
  function check(pattern,skip,expected,all) {
    let found = 0
    text = text.replace(pattern,(match,...rest) => {
      const groups = rest.slice(0,rest.findIndex(x => typeof x === 'number')), names = groups.slice(0,skip)
      let list
      try { list = expected(...names) } catch {
        wrong.push({ rule:'page', field:'number of a turn or AI call', actual:names.join('–'), expected:'one that is in the log' })
        list = []
      }
      list.forEach(([what,value],i) => {
        const shown = groups[skip+i]
        if (shown===undefined) return
        compared++
        if (shown!==value) wrong.push({ rule:'page', field:what, actual:shown, expected:value })
      })
      found += names.length===2 && names[1] ? names[1]-names[0]+1 : 1
      return ' | '
    })
    if (all===undefined ? !found : found!==all) wrong.push({ rule:'page', field:'numbers with a label', actual:found, expected:all ?? 1 })
  }
  const N = '([\\d,]+)', P = '([<>]?[\\d.]+%)', re = parts => new RegExp(parts,'g')

  check(re(`${N} AI tool calls? · ${N} turns? · ${N} AI calls? · ${N} tokens`),0,() =>
    [['AI tool calls',num(add(all,TOOLS))],['turns',num(turns.length)],['AI calls',num(all.length)],['tokens',num(total)]])
  if (!total) return { compared, wrong, text }

  // Growth: one block for each turn.
  const left = Number(text.match(/Show ([\d,]+) more turn/)?.[1].replaceAll(',','') ?? 0), blocks = turns.length-left
  check(re(`Conversation turn (\\d+) ${N} tokens · ${N} AI calls?`),1,n =>
    [[`turn ${n}: tokens`,num(add(turns[n-1]))],[`turn ${n}: AI calls`,num(turns[n-1].length)]],blocks)
  let row = 0
  check(re(LABELS.map(name => `${name} ${N} ${P} of turn`).join(' ')),0,() => {
    const calls = turns[row++]
    return LABELS.flatMap((name,i) => [[`turn ${row}: ${name}`,num(add(calls,i))],[`turn ${row}: share of ${name}`,share(add(calls,i),add(calls))]])
  },blocks)
  check(re(`After turn (\\d+): ${N} tokens so far, ${N} of them cached context \\(${P}\\)`),1,n => {
    const far = turns.slice(0,n).flat()
    return [[`after turn ${n}: tokens`,num(add(far))],[`after turn ${n}: cached context`,num(add(far,0))],[`after turn ${n}: share of cached context`,share(add(far,0),add(far))]]
  },blocks)
  check(re(`By the end, ${N} of ${N} tokens \\(${P}\\)`),0,() =>
    [['cached context at the end',num(add(all,0))],['tokens at the end',num(total)],['share of cached context at the end',share(add(all,0),total)]])
  if (all.at(-1)[TOTAL] > 2*all[0][TOTAL]) check(re(`the first used ${N} tokens, the last ${N}`),0,() =>
    [['tokens of the first AI call',num(all[0][TOTAL])],['tokens of the last AI call',num(all.at(-1)[TOTAL])]])

  // Anatomy: the conversation, the open turn and the open call.
  let open, call
  check(re(`Turn (\\d+) · ${P} of the tokens`),1,n => { open = turns[n-1]; return [[`turn ${n}: share`,share(add(open),total)]] })
  check(re(`Conversation ${N} tokens`),0,() => [['tokens of the conversation',num(total)]])
  check(re(`Turn (\\d+) ${N} tokens · ${N} AI calls?`),1,n =>
    [[`open turn ${n}: tokens`,num(add(turns[n-1]))],[`open turn ${n}: AI calls`,num(turns[n-1].length)]])
  check(re(`Turns? (\\d+)(?:–(\\d+))? ${N} ${P}`),2,(a,b) => {
    const calls = some(turns,a,b).flat()
    return [[`box of turn ${a}: tokens`,num(add(calls))],[`box of turn ${a}: share`,share(add(calls),total)]]
  },turns.length)
  if (open?.length) {
    check(re(`AI call (\\d+) ${N} tokens · ${P} of conversation`),1,n => { call = open[n-1]; return [[`open AI call ${n}: tokens`,num(call[TOTAL])],[`open AI call ${n}: share`,share(call[TOTAL],total)]] })
    check(re(`Calls? (\\d+)(?:–(\\d+))? ${N} ${P}`),2,(a,b) => {
      const calls = some(open,a,b)
      return [[`box of AI call ${a}: tokens`,num(add(calls))],[`box of AI call ${a}: share`,share(add(calls),add(open))]]
    },open.length)
    check(re(LABELS.map(name => `${name} ${N} · ${P}`).join(' ')),0,() =>
      LABELS.flatMap((name,i) => [[`open AI call: ${name}`,num(call[i])],[`open AI call: share of ${name}`,share(call[i],call[TOTAL])]]))
  }
  return { compared, wrong, text }
}
