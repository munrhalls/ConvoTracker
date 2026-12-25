import { count, html, num } from './conversation.mjs'
import { dayName } from './costs.mjs'

// What the checks found on this computer, for the About page.
export function parts(d) {
  const all = key => d.logs.reduce((n,l) => n+l[key],0), logs = all('count')
  const list = (name,items) => items.length ? `<details class="more"><summary data-ctl="details">${name} (${num(items.length)})</summary><ul>${items.map(i => `<li>${i}</li>`).join('')}</ul></details>` : ''
  return {
    found:!logs ? '<p>No conversation logs were found on this computer yet.</p>' : `<p>Each time the logs are read, a second reader with its own code reads them too, and every AI call, turn, conversation and period is compared. In ${d.logs.map(l => `${count(l.count,l.name+' log')}`).join(' and ')}:</p>
<ul class="found"><li><b>${num(all('full'))}</b> match and add up</li>${all('some') ? `<li><b>${num(all('some'))}</b> no mistake found, but the log leaves out some detail</li>` : ''}<li><b>${num(all('failed'))}</b> failed a check</li></ul>`,
    background:d.background.tokens ? ` So far ${num(d.background.tokens)} tokens in ${count(d.background.sessions,'closed session')}.` : '',
    gone:d.gone ? ` ${count(d.gone,'AI call')} that this app saw before ${d.gone===1 ? 'was' : 'were'} in such logs.` : '',
    untracked:d.untracked ? ` ${count(d.untracked,'call')} in your logs ${d.untracked===1 ? 'has' : 'have'} no ID, so if they disappeared the app could not notice.` : '',
    problems:[!d.history && 'The app’s own list of calls it has seen could not be read or updated. A call that disappears from a log would go unnoticed.',
      d.missing.length && `${count(d.missing.length,'AI call')} that ${d.missing.length===1 ? 'was' : 'were'} in a log before ${d.missing.length===1 ? 'is' : 'are'} gone, although the log is still here. Its totals are lower by ${d.missing.length===1 ? 'that call' : 'those calls'}.`].filter(Boolean).map(text => `<div class="warn"><p>${text}</p></div>`).join(''),
    records:list('Conversations that failed a check',d.wrong.map(w => `<a data-ctl="internal" href="${html(w.href)}">${html(w.title)}</a> · ${dayName(w.start)} · ${w.why.map(html).join(' ')}`))
      +list('Logs with no conversation that could be shown',d.unread.map(u => `${html(u.name)}${u.id ? ` · <code>${html(u.id)}</code>` : ''} · ${u.why.map(html).join(' ')}`))
      +list('AI calls that are gone from a log',d.missing.map(m => `${html(m.provider)} · log <code>${html(m.trace)}</code> · call <code>${html(m.id)}</code>`))
  }
}

async function show() {
  const at = id => document.getElementById(id)
  try {
    const response = await fetch('/about.json')
    if (!response.ok) throw new Error()
    const data = await response.json()
    for (const [id,text] of Object.entries(parts(data))) at(id).innerHTML = text
    for (const name of ['claude','codex']) at(name).textContent = data.folders[name]
  } catch { at('found').innerHTML = '<p>Your logs could not be read. Start TokenCostLens again in the terminal, then reload this page.</p>' }
}
if (globalThis.document?.getElementById('about')) show()
