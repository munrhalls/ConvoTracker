import { BAR_STYLE, bar, styles } from './how-it-works.mjs'

const PAGE = `#conversation{box-sizing:border-box;width:auto;max-width:1240px;margin:0 auto;padding:26px 30px 70px;font-size:16px;line-height:1.45}
#conversation h1{margin:0 0 4px;font-size:32px;line-height:1.2;text-align:center}#conversation .meta{margin:0;text-align:center;font-size:16px;color:#5c5c5c}
#conversation h2{margin:46px 0 14px;font-size:30px;line-height:1.2;text-align:center}
#conversation .costs{margin:12px 0 0;text-align:center;font-size:72px;font-weight:300;line-height:1.1}.label{margin:4px 0 0;text-align:center;font-size:15px;color:#5c5c5c}.label a{color:inherit}
.order{display:flex;width:max-content;margin:22px auto 16px;padding:3px;border:1px solid #d0d0d0;border-radius:99px;background:#fff}
.order a{padding:6px 16px;border-radius:99px;color:#000;text-decoration:none}.order a:hover{background:#f0f0f0}.order a.on{background:#000;color:#fff}
#conversation :focus-visible{outline:3px solid #000;outline-offset:2px}
#conversation .lvl{grid-template-columns:150px minmax(0,1fr);gap:14px}#conversation .name{padding:8px;font-size:18px;line-height:1.3}#conversation .name small{margin-top:4px;font-size:24px;font-weight:300;line-height:1.2}
#conversation .bar_h{height:104px!important}#conversation .seg{box-sizing:border-box;padding:0 2px;font-size:19px;line-height:1.35;font-weight:300;color:#000;text-decoration:none;white-space:nowrap}
#conversation .seg b{font-size:15px;font-weight:500}#conversation .seg small{font-size:14px;color:#5c5c5c}#conversation .wedge{height:56px}
#conversation .seg.lit{outline:4px double #fff;outline-offset:-7px}
.ask{display:flex;gap:10px;margin:0 0 12px;font-size:17px}.ask b{flex:none;font-weight:500}.ask q{flex:1;min-width:0;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;quotes:none}.ask a{flex:none;color:#000}
.sums{width:100%;border-collapse:collapse;background:#fff;border:1px solid #d0d0d0;border-radius:12px;border-spacing:0;font-size:18px}.sums :is(th,td){padding:11px 18px;text-align:right;border-top:1px solid #ececec}
.sums thead th{border:0;font-weight:400;font-size:15px;color:#5c5c5c}.sums :is(th,td):first-child{text-align:left}.sums td i{display:inline-block;width:14px;height:14px;margin-right:10px}.sums small{margin-left:8px;font-size:14px;color:#5c5c5c}
.sums b{font-weight:500}.sums tfoot td{border-top:1px solid #000;font-size:22px;font-weight:300}.sums tr.lit td{background:#f0f0f0}
.every{display:block;width:100%;box-sizing:border-box;padding:14px;border:1px solid #d0d0d0;border-radius:12px;background:#fff}.every .hit{fill:transparent}.every a:hover .hit{fill:#ececec}.every .faded rect:not(.hit){opacity:.35}
#conversation .leg{display:flex;justify-content:center;gap:26px;margin:0 0 12px;font-size:16px}#conversation .leg i{display:inline-block;width:14px;height:14px;margin-right:8px;vertical-align:-1px}
#checked{margin-top:40px}@media (forced-colors:active){.sums i,.every rect,.seg.kind,.order a.on{forced-color-adjust:none}}`

const TURN = `
.pager{display:flex;align-items:center;justify-content:center;gap:18px}#conversation .pager h1{margin:0}.pager{margin-bottom:8px}.pager .nav{text-decoration:none;color:#000}
#conversation .of{quotes:none;color:#000}#conversation .kinds{display:flex;width:100%;max-width:900px;margin:26px auto 0;height:96px!important}#conversation .kinds small{color:inherit}
#conversation .part{margin:34px 0 0}#conversation .part h2{margin:0 0 10px;text-align:left;font-size:26px}
.said{display:block;margin:0;text-align:left;box-sizing:border-box;padding:16px 20px;border:1px solid #d0d0d0;border-radius:12px;background:#fff;font-size:17px;white-space:pre-wrap;overflow-wrap:anywhere;quotes:none}
.said.fold{max-height:170px;overflow:hidden}.said.fold.open{max-height:none}.said + .all{margin:8px 0 0 20px;padding:4px 0;font-weight:400;font-size:15px}
.part .rows{border:1px solid #d0d0d0;border-radius:12px;background:#fff;padding:6px 12px}.part .rows a{color:#000;text-decoration:none}
.did{display:block;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;font-size:17px}.what .did b{display:inline;font-size:17px;font-weight:500}.did q{quotes:none;color:#5c5c5c}.did i{font-style:normal}
.part>.more{box-sizing:border-box;display:block;height:auto;margin:10px 0 0;padding:10px;border:1px solid #d0d0d0;border-radius:99px;font-weight:400;text-align:center;color:#000;text-decoration:none;background:#fff;width:auto;font-size:16px}`
const PROOF = `
.cta{padding:9px 20px;border:0;border-radius:99px;background:#000;color:#fff;font:inherit;font-size:16px;cursor:pointer}.cta:hover{background:#333}
#proof{box-sizing:border-box;width:min(1040px,calc(100vw - 60px));max-height:calc(100vh - 60px);padding:0 26px 26px;border:1px solid #000;border-radius:12px;background:#fafafa;color:#000;font-size:16px;line-height:1.5}#proof::backdrop{background:rgba(0,0,0,.55)}
#proof header{position:sticky;top:0;z-index:1;display:flex;align-items:center;justify-content:space-between;margin:0 -26px;padding:16px 26px;background:#fafafa;border-bottom:1px solid #d0d0d0}#proof h2{margin:0;font-size:28px;text-align:left}#proof header button{padding:8px 20px;border:0;border-radius:99px;background:#000;color:#fff;font:inherit;cursor:pointer}
#proof h3{margin:16px 0 6px;font-size:16px;font-weight:500}#proof .checked{margin:18px 0 6px;font-size:16px}#proof summary{cursor:pointer;padding:9px 0;font-size:17px}#proof .of-turn,#proof .record{border-top:1px solid #d0d0d0}#proof .record .record,#proof .of-turn .record{margin-left:22px}
#proof pre{margin:0 0 14px;padding:12px 16px;border:1px solid #d0d0d0;border-radius:12px;background:#fff;font-size:13px;line-height:1.45;white-space:pre-wrap;overflow-wrap:anywhere}#proof code{overflow-wrap:anywhere}#proof .adds{margin:4px 0 12px}#proof .adds code{font-size:13px;color:#5c5c5c}
#proof :focus-visible{outline:3px solid #000;outline-offset:2px}#proof table:not(.sums){border-collapse:collapse;width:100%}#proof table:not(.sums) :is(td,th){padding:6px 10px 6px 0;border-top:1px solid #d0d0d0;text-align:left;vertical-align:top}#proof .checked small{display:block;color:#5c5c5c}`

// A separate document with the design's own styles, one block per window width.
// conversation.mjs fills it, or turn.mjs for the page of one turn.
export async function conversationShell(turn) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>TokenCostLens · ${turn ? 'turn' : 'conversation'}</title>
${turn ? '<link rel="stylesheet" href="/costs.css">' : ''}<style>${await styles('conversation-detail')}${BAR_STYLE}
body{width:auto}h1,.meta{overflow-wrap:anywhere}
${PAGE}${PROOF}${turn ? TURN : ''}
a.seg{box-sizing:border-box;font-family:inherit;color:#000;cursor:pointer}a.seg.grp{color:#5c5c5c}
a.seg:hover{background:#f0f0f0}a.seg.call:hover{background:#f0f0f0}a.seg.grp:hover{background:#dedede}
a.seg.sel:hover{background:#ececec}a.seg.pick:hover{background:#e0e0e0}
a.seg:focus-visible{outline:3px solid #000;outline-offset:-6px}
.more,.all{border:0;background:none;font-family:inherit;cursor:pointer}.more{display:block;width:100%}
.all{padding:0;font-size:inherit;font-weight:600;text-decoration:underline;color:#000}
.turn:focus{outline:0}
.ask{display:flex;gap:.4em;margin:0 0 12px;font-size:17px;line-height:1.4}.ask span{overflow:hidden;white-space:nowrap;text-overflow:ellipsis;min-width:0}.ask>:is(b,a){flex:none;white-space:nowrap}.ask a{margin-left:auto;padding-left:12px;font-weight:600;color:#000}
.tl .ask{margin:4px 0 0;padding:0 18px;font-size:15px;color:#5c5c5c}
.turn .pl.main{grid-template-columns:26px minmax(0,1fr) max-content max-content;column-gap:10px}.turn .pl.main b{font-size:30px}
#check{border:1.5px solid #9a9a9a;border-radius:10px;padding:12px 18px;margin:16px 0 8px;font-size:16px;line-height:1.5}#check.bad{border:3px solid #000;background:#fff}
#check p{margin:0 0 6px}#check>p>b:first-child{font-size:18px}#check summary{cursor:pointer;font-weight:600;text-decoration:underline}#check details[open] summary{margin-bottom:8px}#check summary:focus-visible{outline:3px solid #000;outline-offset:2px}
#check table{border-collapse:collapse;width:100%;margin:8px 0 12px;font-variant-numeric:tabular-nums}#check :is(td,th){padding:6px 10px 6px 0;border-top:1px solid #d0d0d0;text-align:left;vertical-align:top}#check td:not(:first-child){white-space:nowrap}#check small{display:block;font-size:15px;color:#5c5c5c}
#background{background:#fff;border:2px solid #000;border-radius:14px;padding:20px 26px;margin:28px 0;font-size:16px;line-height:1.5;scroll-margin-top:12px}
#background h2{margin:0 0 10px;text-align:left;font-size:28px}#background p{margin:0 0 10px}#background h3{margin:0 0 4px;font-size:17px}
#background .bgn{font-size:19px;margin-bottom:16px}#background .bgn>b:first-child{font-size:28px}
.bgs{display:grid;grid-template-columns:repeat(3,1fr);gap:14px}.bgs>div{background:#fafafa;border:1.5px solid #9a9a9a;border-radius:10px;padding:12px 16px}
#background table{border-collapse:collapse;margin:16px 0;width:min(680px,100%);font-variant-numeric:tabular-nums}#background td{padding:6px 10px;border-top:1px solid #d0d0d0}#background td+td{text-align:right}
#background .key{border:0;background:none;margin:0;padding:0}#background .key td{font-weight:700;border-top:2px solid #000}#background .in{padding-left:34px;color:#5c5c5c}#background .bgf{margin:0;font-size:15px;color:#5c5c5c}#background a{color:#000}
@media (min-width:1280px) and (max-width:1399.98px){.intro.wide{font-size:18px}}
</style><link rel="icon" href="/icon.svg" type="image/svg+xml"><link rel="stylesheet" href="/topbar.css"><script type="module" src="/${turn ? 'turn' : 'conversation'}.mjs"></script></head><body>
${bar('Costs',`<a class="back" data-ctl="nav" href="/">‹ ${turn ? 'Conversation' : 'Costs'}</a>`)}<main id="conversation">${turn ? '<div id="turn" hidden></div>' : ''}<p class="lead" role="status">Reading your logs…</p><noscript>This page needs JavaScript. Turn it on and reload.</noscript></main><dialog id="proof" aria-labelledby="proof-title"></dialog></body></html>`
}
