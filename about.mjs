import { readFile } from 'node:fs/promises'
import { failedChecks, reason } from './checks.mjs'
import { BAR_STYLE, page } from './how-it-works.mjs'
import { READ, SOURCE } from './estimate.mjs'

const REPO = 'https://github.com/munrhalls/TokenCostLens'
const STYLE = `body{margin:0;background:#fafafa}#about{max-width:1220px;margin:0 auto;padding:30px 30px 70px;font:16px/1.5 Jost,system-ui,sans-serif;color:#000}#about a{color:#000;text-underline-offset:3px}
#about .privacy{max-width:820px;margin:0 auto;padding:22px 28px;box-sizing:border-box;border-radius:12px;background:#000;color:#fff;text-align:center}.privacy svg{display:block;width:100%;max-width:760px;height:auto;margin:0 auto 10px;forced-color-adjust:none}.privacy h2{margin:0;font-size:26px;line-height:1.35}
#about>h2{margin:52px 0 16px;font-size:34px;line-height:1.2;text-align:center}#about .lead{max-width:760px;margin:22px auto 0;font-size:18px;text-align:center}
.cards{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:16px}.cards>section,.stages>li{border:1px solid #000;border-radius:12px;background:#fff;padding:18px 22px;overflow-wrap:anywhere}
#about h3{margin:0 0 8px;font-size:20px;font-weight:400}#about .cards p,.stages p{margin:0 0 10px}.cards ul,.cards ol{margin:0 0 10px;padding-left:20px}.cards li{margin-bottom:6px}
#about .found{padding:0;list-style:none}.found b{display:inline-block;min-width:54px;font-size:30px;font-weight:300;line-height:1.2}
.stages{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:40px;margin:0;padding:0;list-style:none}.stages>li{position:relative}.stages>li+li::before{content:"→";position:absolute;left:-31px;top:50%;font-size:22px;transform:translateY(-50%)}
.stages code,.cards code,.words code{font-size:13px}.stages i{display:inline-block;width:12px;height:12px;margin-right:8px;vertical-align:-1px}.stages .kind{display:block}
.words{display:grid;grid-template-columns:max-content minmax(0,1fr);gap:6px 22px;max-width:900px;margin:30px auto 0}.words dt{font-weight:500}.words dd{margin:0}
#about .maker{max-width:760px;margin:52px auto 0;padding:22px 28px;border:1px solid #000;border-radius:12px;background:#fff;text-align:center}.maker b{display:block;font-size:26px;font-weight:300}.maker p{margin:6px 0 0}
#about .warn{max-width:1000px;margin:18px auto 0;padding:14px 20px;border:1px solid #c8564f;border-radius:12px;background:#fff}.warn p{margin:0}#about summary{cursor:pointer}#about .more{margin:24px auto 0;max-width:1000px}
#about :focus-visible{outline:3px solid #000;outline-offset:2px}#about .cta{display:inline-block;padding:9px 20px;border-radius:99px;background:#000;color:#fff;text-decoration:none}#about .cta:hover{background:#333}
@media (max-width:1100px){.stages{grid-template-columns:repeat(2,minmax(0,1fr))}.stages>li:nth-child(3)::before{content:none}}@media (forced-colors:active){.stages i{forced-color-adjust:none}}`

const out = (url,name) => `<a data-ctl="external" href="${url}" target="_blank" rel="noreferrer">${name}</a>`
const go = (url,name,cls = '') => `<a data-ctl="internal"${cls && ` class="${cls}"`} href="${url}">${name}</a>`

// The page needs no logs to be read. about-page.mjs adds what the checks found on this computer.
export async function about() {
  const drawing = await readFile(new URL('design/about/about-local.svg',import.meta.url),'utf8')
  const kind = (color,name,text) => `<span class="kind"><i style="background:${color}"></i><b>${name}</b> ${text}</span>`
  return page({ title:'about', current:'About', head:'<script type="module" src="/about-page.mjs"></script>', style:BAR_STYLE+STYLE, body:`<main id="about">
<section class="privacy">${drawing}<h2>TokenCostLens never sends your data off your computer. You can turn your internet off and it works the same.</h2></section>
<p class="lead">It reads the conversation files that Claude Code and Codex keep on this computer, and shows what each conversation, turn and AI call cost at list price.</p>
<div id="problems"></div>
<h2>Can you trust these numbers?</h2>
<div class="cards"><section><h3>What the checks found</h3><div id="found" aria-live="polite"><p>Reading your logs…</p></div></section>
<section><h3>Check it yourself</h3><ol><li>Open Costs and choose a conversation.</li><li>Press “Check these numbers”.</li><li>Open any AI call. The app’s numbers, the price and the original log record are side by side.</li></ol><p>${go('/','Open Costs','cta')}</p><p>Or follow one real example, step by step: ${go('/evidence/claude','Claude Code')} · ${go('/evidence','Codex')}</p></section>
<section><h3>What the dollars leave out</h3><ul><li><b>Background use.</b> Claude Code also calls the AI on its own and logs only a sum per session.<span id="background"></span></li><li><b>Other computers and other AI tools.</b></li><li><b>Calls never logged.</b> Nothing here can show them.<span id="untracked"></span></li><li><b>Deleted logs.</b> Claude Code deletes old ones by itself.<span id="gone"></span></li><li><b>Models without a published price.</b> Their tokens are named and get no dollars.</li></ul>
<p>Dollars are not your bill and not your limit. ${go('/research','I tried to calculate your limit')}.</p></section></div>
<h2>How the numbers are made</h2>
<ol class="stages"><li><h3>1. Read the logs</h3><p>Claude Code<br><code id="claude">~/.claude/projects</code></p><p>Codex<br><code id="codex">~/.codex/sessions</code></p><p>Log files are only read, never changed.</p></li>
<li><h3>2. Split each AI call</h3><p>${kind('#d0d0d0','Cache read','the conversation so far, read again')}${kind('#4d4d4d','Cache write','text stored to be read again')}${kind('#8c8c8c','New input','text sent and not stored')}${kind('#000','Output','what the AI wrote, thinking included')}</p><p>Each token is in one kind, never two.</p></li>
<li><h3>3. Multiply by the price</h3><p>Tokens × list price = dollars, for each kind.</p><p>Prices from ${Object.values(SOURCE).map(([url,name]) => out(url,name)).join(' and ')}, read ${READ}.</p></li>
<li><h3>4. Add them up</h3><p><b>AI call:</b> one request to the model.</p><p><b>Turn:</b> one prompt and every AI call it caused.</p><p><b>Conversation:</b> turns, until a pause of 15 minutes.</p></li></ol>
<dl class="words"><dt>Token</dt><dd>The unit AI models count text in. Often a short word, or part of one.</dd><dt>Tool</dt><dd>Something the AI asks to run, such as a search or a command. The cost shown is that of the whole AI call.</dd><dt>Scripted run</dt><dd>A conversation started by a program and not typed by you, for example with <code>claude -p</code>.</dd></dl>
<section class="maker"><b>Made by one person: Jan (Munrhalls)</b><p>The code is open: ${out(REPO,'TokenCostLens on GitHub')}</p></section>
<div id="records"></div></main>` })
}

// What the page says about the logs of this computer.
export function aboutData({ entries, accuracy, readFindings, coverage },folders) {
  // Claude Code deletes old logs by itself. A log that is gone is not a mistake: only its calls are counted here.
  const here = new Set(entries.map(e => e.provider+'/'+e.id)), lost = readFindings.filter(f => f.rule==='missing-observed-call'), kept = lost.filter(f => here.has(f.provider+'/'+f.trace))
  const left = accuracy.filter(r => r.turns.length || r.issues.some(i => i.rule!=='missing-observed-call'))
  const failed = r => [...r.issues,...r.turns.flatMap(t => t.issues)].some(i => i.grade==='Disqualified'), of = name => left.filter(r => r.provider===name)
  const results = new Map(accuracy.map(r => [r.provider+'/'+r.id,r])), claude = entries.filter(e => e.provider==='Claude Code')
  // Conversations split by a pause share one session, so its background use counts once.
  const known = [...new Map(claude.map(e => [e.id,e.background])).values()].filter(b => b?.status==='known')
  return { folders,
    logs:['Claude Code','Codex'].map(name => { const list = of(name), bad = list.filter(failed).length, full = list.filter(r => !failed(r) && r.arithmetic==='Verified').length; return { name, count:list.length, full, failed:bad, some:list.length-full-bad } }).filter(l => l.count),
    background:{ tokens:known.reduce((n,b) => n+b.total,0), sessions:known.length },
    wrong:entries.flatMap((e,i) => { const found = failedChecks(results.get(e.provider+'/'+e.id),i); return found.length ? [{ title:String(e.title ?? e.id).slice(0,120), start:e.start, href:`/conversations/${encodeURIComponent(e.id)}/${e.start}`, why:[...new Set(found.map(f => reason(f.rule)))] }] : [] }),
    // Records without a turn are in no list, so this is the only place that names them.
    unread:left.filter(r => !r.turns.length).map(r => ({ name:r.provider ?? 'Scan', id:r.id ?? '', why:[...new Set(r.issues.map(i => reason(i.rule)))] })),
    missing:kept.map(({ provider, trace, id }) => ({ provider, trace, id })), gone:lost.length-kept.length,
    history:!coverage?.unavailable, untracked:coverage?.untracked ?? 0 }
}
