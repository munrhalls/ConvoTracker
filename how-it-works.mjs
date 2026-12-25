import { readFile } from 'node:fs/promises'
import { topbar } from './topbar.mjs'
import { anatomy, example, growth, load, why } from './how-parts.mjs'

// How it works. The styles and the raw log come from the design files, one per window width. The example
// is worked out from recorded token counts. It is a separate document: the app's styles would change it.
const WIDTHS = [
  ['960', '(max-width:1199.98px)'],
  ['1200', '(min-width:1200px) and (max-width:1279.98px)'],
  ['1280', '(min-width:1280px) and (max-width:1399.98px)'],
  ['1400', '(min-width:1400px)']
]
const part = (source, pattern) => source.match(pattern)[1]
const STYLE = /<style>([\s\S]*?)<\/style>/

const SCREENS = [['Costs','/'],['How it works','/how-it-works'],['Research','/research'],['About','/about']]
export const bar = (current, back = '') => topbar(`${back}<nav aria-label="Screens">${SCREENS.map(([name, href]) =>
  `<a data-ctl="nav" href="${href}"${name === current ? ` aria-current="${back ? 'true' : 'page'}"` : ''}>${name}</a>`).join('')}</nav>`)
export const BAR_STYLE = `
#tabs span a{margin:0;font:inherit;color:inherit;text-decoration:none}
#tabs span{position:relative}#tabs span:has(a):hover{background:#f0f0f0;color:#000}
#tabs span a::after{content:"";position:absolute;inset:-1.5px;border-radius:99px}
#tabs span a:focus-visible{outline:0}#tabs span a:focus-visible::after{outline:3px solid #000;outline-offset:2px}
#tabs>a{margin-left:auto;align-self:center;font-size:16px;font-weight:500;color:#000;text-underline-offset:3px}
.raw{margin:40px 0 60px}.raw summary{width:max-content;max-width:calc(100% - 40px);box-sizing:border-box;margin:0 auto;padding:12px 24px;border:1px solid #000;border-radius:99px;background:#fff;font-size:18px;font-weight:400;cursor:pointer}
.raw summary:hover{background:#f0f0f0}.raw summary:focus-visible{outline:3px solid #000;outline-offset:3px}.raw[open] summary{margin-bottom:36px}
@media (forced-colors:active){:is(.leg,.pl,.stk) i{forced-color-adjust:none}}`

const read = name => Promise.all(WIDTHS.map(([width]) =>
  readFile(new URL(`design/${name}/${width}/${name}.html`, import.meta.url), 'utf8')))
const media = files => files.map((file, i) => `@media ${WIDTHS[i][1]}{${part(file, STYLE)}}`).join('\n')
export const styles = async name => media(await read(name))

// The two tools as tabs, with a link on the right.
export const tabs = (current,to,aside) => `<nav id="tabs" aria-label="Tool">${['Codex','Claude Code'].map((name,i) => name===current ? `<span class="on" aria-current="page">${name}</span>` : `<span><a data-ctl="provider" href="${to[i]}">${name}</a></span>`).join('')}${aside}</nav>`
export const page = ({ title, current, head = '', style, body }) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>TokenCostLens · ${title}</title>
${head}<style>${style}</style><link rel="icon" href="/icon.svg" type="image/svg+xml"><link rel="stylesheet" href="/topbar.css"></head><body style="font-family:Jost,system-ui,sans-serif">
${bar(current)}${body}</body></html>`

// Narrow windows stack the raw log: source, what it gives, where it lands.
const NARROW = `@media (max-width:1199.98px){main,.rawlog{display:block}.group{display:flex;flex-direction:column;align-items:center;margin-bottom:60px}.group>*{width:min(780px,100%);box-sizing:border-box}
.chunk .rec{margin-left:280px}.go{transform:rotate(90deg);width:auto}.go,.dn{color:var(--g);font-size:56px;line-height:70px;text-align:center}
.chunk::before,.trans::before,.col::before{display:block;width:max-content;font:700 16px/22px Jost,system-ui,sans-serif;letter-spacing:.04em;text-transform:uppercase;border:2px solid #000;border-radius:8px;padding:2px 10px;margin:10px 14px;background:#fff;color:#000}
.chunk::before{content:'1 · Source of data'}.trans::before{content:'2 · Extracting the data needed';margin-left:-10px}.col::before{content:'3 · Where each item lands';margin:0 0 -12px}
aside{margin:20px auto}.brace{max-width:100%;height:auto}}
.rawlog{margin:0 30px}@media (min-width:1400px){.rawlog{margin:0 -30px}}.chunk .rec{min-height:130px}.src{box-sizing:border-box;max-width:100%;padding:8px 16px;font-size:19px;text-align:center}
.sh p{flex-wrap:wrap}.from a[href^="/"]{font-family:inherit}.term{overflow-wrap:anywhere}`
// What the dollar examples add to the design.
const DOLLARS = `main{width:auto!important;max-width:1280px;margin:0 auto}main .head{margin-inline:30px}main .sec{margin-inline:30px}
.head .lead{max-width:900px;margin:0 auto 22px;font-size:19px;line-height:1.5}.name small{line-height:1.35}.reason{white-space:nowrap}
.seg span{line-height:1.35;white-space:nowrap}.seg{padding:0 2px}.seg.call b{font-weight:500}.term small+b+small{margin-top:2px;opacity:.85}
.calls{display:block;width:100%;height:auto;margin:0 0 30px;font-family:Jost,system-ui,sans-serif}
.est-page .go{font-weight:500;transform:none;font-size:18px;line-height:1.4;color:#000}
.ones{display:grid;gap:14px}.ones .one{display:grid;grid-template-columns:200px minmax(0,1fr) 90px;gap:18px;align-items:center;font-size:18px}.ones i{display:block;height:38px}.ones strong{font-size:32px;font-weight:300;text-align:right}
.est-four{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:14px;margin:26px 0}.est-four>div{border:1px solid #000;border-radius:12px;background:#fff;padding:14px 18px}.est-page#why .est-four h4{margin:0 0 4px;font-size:18px}.est-page#why .est-four p{margin:0}.est-four>:last-child{border:1px dotted #8c8c8c}
#why .est-q{margin:34px 0 14px;font-size:26px;font-weight:300;text-align:center}#why .lead{max-width:820px;margin:0 auto;font-size:18px;text-align:center}#why .est-mid{text-align:center;margin:10px 0}#why .raw{margin:36px 0 0}
@media (max-width:1199.98px){.est-four{grid-template-columns:repeat(2,minmax(0,1fr))}}
@media (forced-colors:active){.ones i,.calls rect{forced-color-adjust:none}}`
const BRACE = '<svg class="brace" width="2440" height="190" viewBox="0 0 2440 190" aria-hidden="true"><path d="M8 8C8 70 146 88 390 88H1070C1160 88 1214 112 1220 172C1226 112 1280 88 1370 88H2050C2294 88 2432 70 2432 8" fill="none" stroke="#000" stroke-width="10" stroke-linecap="round"/></svg>'

// First the answer, in two parts. Then the raw log, folded, which few readers need. Then what dollars cannot say.
export async function howPage({ data, provider, at, fields, after, cards, raw }) {
  const f = example(data,provider), grown = growth(f,cards(f))
  return page({ title:'how it works'+(provider==='Codex' ? '' : ' · '+provider), current:'How it works', head:'<script type="module" src="/how-wedges.mjs"></script>', style:await styles('how-it-works')+BAR_STYLE+NARROW+DOLLARS,
    body:`${tabs(provider,['/how-it-works','/how-it-works/claude'],`<a data-ctl="internal" href="/evidence${provider==='Codex' ? '' : '/claude'}">How do you know?</a>`)}
<h1>Where the dollars of a ${provider} conversation go</h1><main><div class="head"><h2>1. Conversation anatomy</h2></div>${anatomy(f,{ ...at, fields, after })}${BRACE}
<div class="head"><h2>2. Every AI call reads the conversation again</h2><p class="lead">${grown.lead}</p></div>${grown.body}
<details class="raw"><summary data-ctl="details">See the raw log, and which fields the app reads</summary><div class="rawlog">${raw}</div></details></main>${why(provider)}` })
}

const field = (id,name) => `<a data-ctl="internal" href="#f-${id}">${name}</a>`
const num = n => n.toLocaleString('en-US')
export async function howItWorks() {
  const design = await readFile(new URL('design/how-it-works/1280/how-it-works.html',import.meta.url),'utf8')
  return howPage({ data:load('codex-example.json'), provider:'Codex', at:{ T:3, C:11 }, raw:part(design,/<main>([\s\S]*)<\/main>/),
    fields:`From the log, record token_usage_record → usage. Cache read = ${field('cached','cached_input_tokens')}. New input = ${field('input','input_tokens')} − cached_input_tokens − ${field('write','cache_write_input_tokens')}. Output = ${field('output','output_tokens')}.`,
    after:'Codex logs 0 for cache write in every call of this example. Text that was stored is counted as new input.',
    cards:f => { const few = f.turns[2], many = f.turns[3]
      return [['Cheap: still in the cache',`1/${f.price.fresh/f.price.carried}`,`A token read from the cache costs ${f.price.fresh/f.price.carried} times less than new input.`,'From OpenAI’s rate card, for this model.'],
        ['Dear: no longer in the cache',`${f.price.fresh/f.price.carried}×`,'The same text then counts as new input. That did not happen between the turns of this example.','From OpenAI’s rate card, for this model.'],
        ['Grows with every AI call',(many.usage.carried/few.usage.carried).toFixed(1)+'×',`Turn 3 had 1 AI call and read ${num(few.usage.carried)} tokens from the cache. Turn 4 had ${many.calls.length} calls on a context of similar size and read ${num(many.usage.carried)}.`,'Worked out from the log.']] } })
}
