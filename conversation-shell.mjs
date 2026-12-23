import { BAR_STYLE, bar, styles } from './how-it-works.mjs'

// A separate document with the design's own styles, one block per window width.
// conversation.mjs fills it from /entries.
export async function conversationShell() {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>TokenCostLens · conversation</title>
<style>${await styles('conversation-detail')}${BAR_STYLE}
body{width:auto}h1,.meta{overflow-wrap:anywhere}
button.seg{box-sizing:border-box;font-family:inherit;color:#000;cursor:pointer}button.seg.grp{color:#5c5c5c}
button.seg:hover{background:#f0f0f0}button.seg.call:hover{background:#f0f0f0}button.seg.grp:hover{background:#dedede}
button.seg.sel:hover{background:#ececec}button.seg.pick:hover{background:#e0e0e0}
button.seg:focus-visible{outline:3px solid #000;outline-offset:-6px}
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
</style><link rel="icon" href="/icon.svg" type="image/svg+xml"><link rel="stylesheet" href="/topbar.css"><script type="module" src="/conversation.mjs"></script></head><body>
${bar('Day','<a class="back" data-day href="/">‹ Day</a>')}<main><p class="lead" role="status">Reading your local logs…</p><noscript>This page needs JavaScript. Turn it on and reload.</noscript></main></body></html>`
}
