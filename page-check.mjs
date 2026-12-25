import { dollars, KIND_KEYS, money, moneyParts, price, priceRows } from './costs.mjs'

// The last step of the check: the numbers printed on the conversation page. Each one says what it
// stands for (data-n), and is calculated again here from the counts that the second reader found
// in the log. A dollar amount without a data-n is wrong too: nobody could check it.
// `logged` holds, per turn, its calls as [cache read, cache write, new input, output, total, tool calls].
const TOTAL = 4
const num = n => n.toLocaleString('en-US')
const add = list => list.reduce((a,b) => a+b,0)
const plain = text => text.replaceAll('&lt;','<').replaceAll('&gt;','>').replaceAll('&amp;','&')

// On the page of one turn, `turn` is its index, and `all` says that every AI call has its row.
export function checkPage(html,logged,entry,{ turn, all = true } = {}) {
  const wrong = [], seen = { turns:new Set(), calls:new Map() }
  let compared = 0
  const fail = (field,actual,expected) => wrong.push({ rule:'page', field, actual, expected })
  const turns = logged.map((calls,t) => calls.map((counts,c) => {
    const turn = entry.turns[t] ?? {}, own = turn.calls?.[c], usage = { ...Object.fromEntries(KIND_KEYS.map((key,i) => [key,counts[i]])), total:counts[TOTAL] }
    const call = { usage, model:own?.model, evidence:own?.evidence }
    return { call, turn, parts:dollars(call,turn,entry.provider), tokens:counts[TOTAL] }
  }))
  const every = price(turns.flat()), show = list => { const p = price(list); return every.cost ? money(p.cost ?? 0) : num(p.tokens)+' tokens' }
  const rest = html.replace(/<h1>[\s\S]*?<\/h1>|<q[ >][\s\S]*?<\/q>|<svg[\s\S]*?<\/svg>|<section id="(?:background|check)"[\s\S]*?<\/section>/g,' ').replace(/<span data-n="([^"]+)">([^<]*)<\/span>/g,(match,key,text) => {
    const [what,at,on,part,column] = key.split('@'), shown = plain(text)
    let expected
    try {
      const picked = at==='*' ? turns.map((_,i) => i) : at.split(',').map(Number), calls = on===undefined || on==='*' ? picked.flatMap(t => turns[t]) : on.split(',').map(c => turns[picked[0]][c])
      if (calls.some(c => !c)) throw new Error()
      if (at!=='*' && on===undefined) picked.forEach(t => seen.turns.add(t))
      if (on!==undefined && on!=='*' && !part) seen.calls.set(picked[0],new Set([...seen.calls.get(picked[0]) ?? [],...on.split(',')]))
      if (what==='row') {
        const { rows } = priceRows(calls,entry.provider), row = rows[part]
        expected = column==='tokens' ? num(row.tokens) : column==='price' ? '$'+row.price.toLocaleString('en-US',{ minimumFractionDigits:2, maximumFractionDigits:4 }) : moneyParts(rows.map(r => r.dollars))[part]
      } else if (what==='tok') expected = num(part ? add(calls.map(c => c.call.usage[part])) : add(calls.map(c => c.tokens)))
      else if (part) expected = moneyParts(price(calls).parts,price(calls).cost ?? 0)[KIND_KEYS.indexOf(part)]
      else expected = what==='sum' ? money(price(calls).cost) : show(calls)
    } catch { expected = 'a turn or AI call that is in the log' }
    compared++
    if (shown!==expected) fail(key,shown,expected)
    return ' '
  })
  if (turns.flat().length) {
    if (!compared) fail('numbers with a label',0,1)
    if (turn===undefined ? seen.turns.size!==turns.length : !seen.turns.has(turn)) fail('turns with a box',seen.turns.size,turn===undefined ? turns.length : 1)
    if (all) for (const [t,calls] of seen.calls) if (calls.size!==turns[t].length) fail(`AI calls of turn ${t+1} with a box`,calls.size,turns[t].length)
  }
  for (const [stray] of rest.matchAll(/\$[\d.,]*\d/g)) if (stray!=='$0' || turns.flat().length) fail('an amount that says nothing about its source',stray,'none')
  return { compared, wrong }
}
