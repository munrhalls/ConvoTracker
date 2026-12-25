import { load } from './how-parts.mjs'
import { BAR_STYLE, page } from './how-it-works.mjs'
import { COLORS, NAMES } from './costs-page.mjs'
import { KIND_KEYS } from './costs.mjs'

// The Research page. Every figure is worked out here from research.json: numbers only, because the logs
// of the experiment are private. tests/pages/research.test.mjs works them out a second time.
const add = list => list.reduce((a,b) => a+b,0), mean = list => add(list)/list.length
const usd = (n,digits = 3) => '$'+n.toFixed(digits)

export function results(data = load('research.json')) {
  const rows = data.rows.map(r => ({ ...r, mean:mean(r.samples) })), row = key => rows.find(r => r.key===key)
  // How much of the limit one dollar of each kind uses. Three rows give three equations: together the parts of each row are 1%.
  // New input is almost nothing in these rows, so it goes with output.
  const kinds = r => [r.parts.output+r.parts.fresh,r.parts.write,r.parts.carried], weights = solve(data.solvedFrom.map(key => kinds(row(key))),[1,1,1])
  const predicted = r => { const parts = kinds(r); return add(parts)/add(parts.map((n,i) => n*weights[i])) }
  const test = (name,r,measured) => ({ name, predicted:predicted(r), measured, off:100*Math.abs(predicted(r)/measured-1) })
  return { ...data, rows, weights, low:Math.min(...rows.map(r => r.mean)), high:Math.max(...rows.map(r => r.mean)), samples:add(rows.map(r => r.samples.length)),
    tests:[...rows.filter(r => !data.solvedFrom.includes(r.key)).map(r => test(r.name,r,r.mean)),test('Text, an earlier pilot',data.pilot,data.pilot.measured)] }
}
// Three equations with three unknowns, by Cramer's rule.
function solve(m,b) {
  const det = ([[a,b,c],[d,e,f],[g,h,i]]) => a*(e*i-f*h)-b*(d*i-f*g)+c*(d*h-e*g), all = det(m)
  return [0,1,2].map(k => det(m.map((line,i) => line.map((n,j) => j===k ? b[i] : n)))/all)
}

const STYLE = `body{margin:0;background:#fafafa}.ev{overflow:visible;max-height:none}.ev a:focus-visible{outline:3px solid #000;outline-offset:2px}
.ev h1{max-width:900px}.ev .answer{margin:0 auto 34px;text-align:center}.ev .answer b{display:block;font-size:64px;font-weight:300;line-height:1.15}.ev .answer span{font-size:18px}
.hundred{display:grid;grid-template-columns:repeat(50,minmax(0,1fr));gap:3px;margin:6px 0 10px}.hundred i{height:22px;background:#e4e4e4}.hundred i.on{background:#000}
.flow{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:44px;margin:0 0 22px;padding:0;list-style:none}.flow li{position:relative;border:1px solid #000;border-radius:12px;background:#fafafa;padding:14px 18px}.flow li+li::before{content:"→";position:absolute;left:-34px;top:50%;font-size:24px;transform:translateY(-50%)}.flow b{display:block;font-size:19px;font-weight:500}
.samples{display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:12px}.samples div{text-align:center;font-size:15px}.samples span{display:flex;gap:4px;margin-bottom:6px}.samples i{flex:1;height:34px;background:#8c8c8c}
.ev .box>:is(.rows6,.flow,.sumline):nth-child(2){margin-top:16px}.rows6{display:grid;grid-template-columns:170px minmax(0,1fr) 80px;gap:10px 16px;align-items:center;margin:6px 0 14px}.rows6 div{display:flex;height:34px}.rows6 div i{display:block}.rows6 strong{font-size:22px;font-weight:300;text-align:right}
.legend{display:flex;flex-wrap:wrap;gap:6px 26px;margin:0 0 18px;font-size:15px}.legend i{display:inline-block;width:13px;height:13px;margin-right:7px;vertical-align:-1px}
.pairs{display:grid;grid-template-columns:200px 90px minmax(0,1fr) 80px;gap:6px 14px;align-items:center;margin:0 0 6px}.pairs span{font-size:15px;color:#5c5c5c}.pairs b{font-weight:500;grid-row:span 2}.pairs i{display:block;height:20px;background:#000}.pairs i.guess{background:repeating-linear-gradient(135deg,#000 0 2px,#fff 2px 6px);box-shadow:inset 0 0 0 1px #000}.pairs em{font-style:normal;text-align:right}
.miss{display:grid;grid-template-columns:330px minmax(0,1fr) 70px;gap:10px 16px;align-items:center}.miss i{display:block;height:34px;background:#8c8c8c}.miss i.new{background:#000}.miss strong{font-size:26px;font-weight:300;text-align:right}
.rises{display:grid;grid-template-columns:repeat(auto-fill,minmax(18px,1fr));gap:4px;margin:4px 0 14px}.rises i{height:18px;background:#e0e0e0}.rises i.on{background:#000}
.cover{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:14px}.cover>div{border:1px solid #d0d0d0;border-radius:12px;padding:14px 18px;background:#fafafa}.cover h3{margin:0 0 8px;font-size:16px;font-weight:500}.cover span{display:flex;gap:4px;height:26px;margin-bottom:8px}.cover i{flex:1;border:1px dotted #8c8c8c}.cover i.on{background:#000;border:1px solid #000}.cover p{margin:0;font-size:15px}
.sumline{display:flex;align-items:center;justify-content:center;gap:18px;margin:4px 0 20px;font-size:24px;font-weight:300}.sumline b{border:1px solid #000;border-radius:12px;padding:12px 26px;font-weight:300}.sumline b:last-child{background:#000;color:#fff}
.ev .facts{display:flex;flex-wrap:wrap;justify-content:center;gap:8px;margin:0 auto 30px;padding:0;list-style:none}.ev .facts li{padding:5px 14px;border:1px solid #d0d0d0;border-radius:99px;background:#fff;font-size:15px}
@media (forced-colors:active){.ev i{forced-color-adjust:none}}`

const step = (n,title,body,last) => `<section class="step${last ? ' last' : ''}"><div class="no">${n}</div><div class="box"><h2>${title}</h2>${body}</div></section>`
const so = text => `<p class="so">${text}</p>`
const repeat = (n,on) => Array.from({ length:n },(_,i) => `<i${on(i) ? ' class="on"' : ''}></i>`).join('')

export function research(data) {
  const r = results(data), m = r.measured, past = r.pastLogs, by = key => r.rows.find(x => x.key===key), wide = n => (100*n/r.high).toFixed(1)+'%'
  const used = r.samples*r.percentPerSample
  return page({ title:'research', current:'Research', head:'<meta name="description" content="What does 1% of a Claude Code limit cost in dollars? 18 measured samples, and why the answer is not one price."><link rel="stylesheet" href="/evidence.css">', style:BAR_STYLE+STYLE, body:`<main class="ev">
<h1>I tried to calculate your limit. Here is what happened.</h1>
<p class="lead">Claude Code shows a percentage of a limit. How it is worked out is not published. So I measured it.</p>
<p class="answer"><b>1% cost ${usd(r.low,2)} to ${usd(r.high,2)}</b><span>at list price, depending on the kind of work. There was no single price.</span></p>
<ul class="facts" aria-label="Conditions">${[m.plan,m.model,m.use+' use',`${m.date}, ${m.from} to ${m.to}`,'holiday rate until '+m.rateUntil,'one account'].map(x => `<li>${x}</li>`).join('')}</ul>
${step(1,'The question',`<p>What does 1% of the 5-hour limit cost in dollars? If the answer were one price, dollars would give the percentage for any conversation.</p>
<div class="hundred" role="img" aria-label="A limit as 100 parts, one of them marked">${repeat(100,i => !i)}</div><p class="limit">The whole limit is 100 of these. What does the black one cost?</p>`)}
${so('To answer that, one kind of work at a time has to use up a known part of the limit.')}
${step(2,'The method',`<ol class="flow"><li><b>1. Start at a new percent</b>Send tiny requests until the meter moves up by 1.</li><li><b>2. Use ${r.percentPerSample}%</b>Do one kind of work until the meter has moved up by ${r.percentPerSample}.</li><li><b>3. Save the log</b>Count its tokens, and multiply them by the list price.</li></ol>
<div class="samples">${r.rows.map(x => `<div><span>${'<i></i>'.repeat(x.samples.length)}</span>${x.name}</div>`).join('')}</div>
<p class="limit">${r.rows.length} kinds of work × ${r.rows[0].samples.length} samples = ${r.samples} samples. Together they used ${used}% of a 5-hour limit. The meter shows whole percents only, so each sample can start a little late. That can make the amounts up to about ${m.tooLow}% too low.</p>`)}
${so('Each sample gives one number: what 1% cost.')}
${step(3,'The result: no single price',`<div class="rows6">${r.rows.map(x => `<span>${x.name}</span><div>${KIND_KEYS.map(key => `<i style="width:${(100*x.parts[key]/r.high).toFixed(2)}%;background:${COLORS[key]}"></i>`).join('')}</div><strong>${usd(x.mean)}</strong>`).join('')}</div>
<p class="legend">${KIND_KEYS.map(key => `<span><i style="background:${COLORS[key]}"></i>${NAMES[key]}</span>`).join('')}</p>
<table><tr><th>Work</th>${[1,2,3].map(n => `<th>Sample ${n}</th>`).join('')}<th>1% cost</th></tr>${r.rows.map(x => `<tr><td>${x.name}</td>${x.samples.map(n => `<td>${usd(n)}</td>`).join('')}<td><b>${usd(x.mean)}</b></td></tr>`).join('')}</table>
<p class="limit">Samples of the same work agree with each other. Different kinds of tokens do not: 1% bought ${(by('cache-read').mean/by('text-low').mean).toFixed(1)} times as many dollars of cache read as of text.</p>`)}
${so('Maybe each kind of token simply has its own weight.')}
${step(4,'It looked solved',`<p>I worked out one weight each for output, cache write and cache read, from three of the rows. Then I let them predict the work they had not seen.</p>
<div class="pairs">${r.tests.map(t => `<b>${t.name}</b><span>predicted</span><i class="guess" style="width:${wide(t.predicted)}"></i><em>${usd(t.predicted)}</em><span>measured</span><i style="width:${wide(t.measured)}"></i><em>${usd(t.measured)}</em>`).join('')}</div>
<table><tr><th>Work</th><th>Predicted</th><th>Measured</th><th>Off by</th></tr>${r.tests.map(t => `<tr><td>${t.name}</td><td>${usd(t.predicted)}</td><td>${usd(t.measured)}</td><td><b>${t.off.toFixed(1)}%</b></td></tr>`).join('')}</table>`)}
${so('Close. So I tried the weights on everyday logs.')}
${step(5,'Real logs disagreed',`<p>I took ${past.stretches} stretches of my own earlier logs in which the meter rose by 8 or more. How far off is the predicted rise, typically?</p>
<div class="miss">${[['List prices',past.list,''],['The new weights',past.weights,'new'],['List prices, <code>claude -p</code> counted double',past.listDouble,''],['The new weights, <code>claude -p</code> counted double',past.weightsDouble,'new']].map(([name,n,kind]) => `<span>${name}</span><i class="${kind}" style="width:${(100*n/Math.max(past.list,past.weights)).toFixed(1)}%"></i><strong>${n}%</strong>`).join('')}</div>
<p class="limit">The new weights were no better than list prices. Counting scripted runs (<code>claude -p</code>) double helped much more. That doubling is <a data-ctl="external" href="https://zenn.dev/tksfjt1024/articles/25c0ab111c277c?locale=en" target="_blank" rel="noreferrer">a figure published by one author</a>. I did not measure it. These logs cover two days and are mostly Opus, while the weights come from Sonnet.</p>`)}
${so('And for one conversation, there is a bigger doubt.')}
${step(6,'Who used it?',`<p>The meter belongs to the whole account. It says that something used the limit, not which conversation. So I matched each rise of the meter with the calls in the logs, in two ways: from the last reading before the rise, and from the first reading at the old value.</p>
<div class="rises" role="img" aria-label="${r.meter.sure} of ${r.meter.rises} rises are marked">${repeat(r.meter.rises,i => i<r.meter.sure)}</div>
<p><b>${r.meter.sure} of ${r.meter.rises}</b> rises pointed to the same single conversation both ways.</p>`)}
${so('More measuring could narrow this down. What would it take?')}
${step(7,'The price of going on',`<p>One evening gave one model, in one kind of use, on one limit, at one rate. Everything dotted would need its own measurement.</p>
<div class="cover"><div><h3>Models in my logs</h3><span>${repeat(r.logs.models,i => !i)}</span><p>1 of ${r.logs.models} measured</p></div><div><h3>Kind of use</h3><span>${repeat(2,i => !i)}</span><p>Interactive measured, scripted not</p></div><div><h3>Limits</h3><span>${repeat(2,i => !i)}</span><p>5-hour measured, weekly not</p></div><div><h3>Time</h3><span>${repeat(12,i => !i)}</span><p>One evening. Rates can change at any time</p></div></div>
<p class="limit">In one stretch of my earlier logs, 1% cost ${usd(r.lowestSeen,2)} or less. That is below every amount measured here.</p>`)}
${so('A percentage for your conversation would be a guess that looks like a fact.')}
${step(8,'So: dollars',`<div class="sumline"><b>tokens</b>×<b>list price</b>=<b>dollars</b></div>
<div class="three"><div><h3>Exact arithmetic</h3><p>The tokens are in your log. The prices are public.</p></div><div><h3>Checkable by anyone</h3><p>Open a conversation in the app and see the tokens and the price behind every amount.</p></div><div><h3>One rule for everything</h3><p>Every conversation, turn and AI call is counted the same way, so they can be compared.</p></div></div>
<p class="limit">Dollars show what cost the most at list price. They are not your bill and not your limit. <a data-ctl="internal" href="/how-it-works/claude#why">Why dollars stand in for usage</a></p>`,true)}
<p class="limit" style="text-align:center;margin-bottom:30px!important">The numbers above are published. The logs behind them are private, because they hold my own work.</p></main>` })
}
