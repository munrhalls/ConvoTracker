import { KIND_KEYS } from './costs.mjs'
import { allCosts, checkPanel, count, html, n, num, priceTable } from './conversation.mjs'

// “Check these numbers”: each AI call beside the record in the log that it was read from.
const line = call => { const lines = call.evidence?.lines ?? [call.evidence?.line].filter(Boolean); return lines.length ? `log line${lines.length===1 ? '' : 's'} ${lines.map(num).join(', ')}` : 'no line in the log' }
const FIELD = { 'Claude Code':['cache_read_input_tokens','cache_creation_input_tokens','input_tokens','output_tokens'], Codex:['cached_input_tokens','cache_write_input_tokens','input_tokens − the two above','output_tokens'] }

function record(entry,t,c) {
  const usage = c.call.usage
  return `<details class="record"><summary data-ctl="details">AI call ${c.n+1} · ${line(c.call)} · ${n(`cost@${t.index}@${c.n}`,allCosts(entry).show(c))}</summary>
<p class="adds">${KIND_KEYS.map((key,i) => `${num(usage[key])} <code>${FIELD[entry.provider][i]}</code>`).join(' + ')} = <b>${num(usage.total)} tokens</b></p>
${priceTable(entry,[c],`${t.index}@${c.n}`,'AI call '+(c.n+1))}
<h3>The same call in the log, unchanged</h3><pre>${html(JSON.stringify(c.call.evidence?.usage,null,2) ?? 'Not in this log')}</pre></details>`
}

// `only` is the turn to show. Without it, every turn, with `open` unfolded. `page` is what checkPage()
// found on the page below, so that both say the same.
export function proof(entry,check,{ only, open, page } = {}) {
  const { turns } = allCosts(entry), list = only===undefined ? turns : [turns[only]]
  return `<header><h2 id="proof-title">Check these numbers</h2><form method="dialog"><button data-ctl="checkclose">Close</button></form></header>
<div class="proof">${checkPanel(entry,check,page,true).replace('id="check"','class="checked"').replace(/ class="(ok|bad|part)"/,'')}
<p>Open an AI call. Its tokens, their price and the record in the log are side by side. The log is <code>${html(entry.id)}.jsonl</code>.</p>
${list.map(t => { const calls = t.calls.map(c => record(entry,t,c)).join('') || '<p>The log has no AI calls for this turn.</p>'
    return only===undefined ? `<details class="of-turn"${t.index===open ? ' open' : ''}><summary data-ctl="details">Turn ${t.index+1} · ${count(t.calls.length,'AI call')} · ${n('cost@'+t.index,allCosts(entry).show(t))}</summary>${calls}</details>` : calls }).join('')}</div>`
}

// One dialog for the page. Escape and Close shut it, and the browser gives the focus back.
export function openProof(content) {
  const dialog = document.getElementById('proof')
  dialog.innerHTML = content
  dialog.showModal()
  dialog.scrollTop = 0
}
