import { BAR_STYLE, bar, styles } from './how-it-works.mjs'

// A separate document with the design's own styles, one block per window width.
// conversation.mjs fills it from /entries.
export async function conversationShell() {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>TokenCostLens · conversation</title>
<style>${await styles('conversation-detail')}${BAR_STYLE}
body{width:auto}h1,.meta{overflow-wrap:anywhere}
button.seg{box-sizing:border-box;font-family:inherit;color:#1a1a1a;cursor:pointer}button.seg.grp{color:#5c5f66}
button.seg:hover{background:#eef4f1}button.seg.call:hover{background:#ebe3cb}button.seg.grp:hover{background:#dededb}
button.seg.sel:hover{background:#d9ebe4}button.seg.pick:hover{background:#f6ddd2}
button.seg:focus-visible{outline:3px solid #2f6db5;outline-offset:-6px}
.more,.all{border:0;background:none;font-family:inherit;cursor:pointer}.more{display:block;width:100%}
.all{padding:0;font-size:inherit;font-weight:600;text-decoration:underline;color:#185f50}
.turn:focus{outline:0}
#background{background:#fff;border:2px solid #1a1a1a;border-radius:14px;padding:20px 26px;margin:28px 0;font-size:16px;line-height:1.5;scroll-margin-top:12px}
#background h2{margin:0 0 10px;text-align:left;font-size:28px}#background p{margin:0 0 10px}#background h3{margin:0 0 4px;font-size:17px}
#background .bgn{font-size:19px;margin-bottom:16px}#background .bgn>b:first-child{font-size:28px}
.bgs{display:grid;grid-template-columns:repeat(3,1fr);gap:14px}.bgs>div{background:#fafaf8;border:1.5px solid #9a9a9a;border-radius:10px;padding:12px 16px}
#background table{border-collapse:collapse;margin:16px 0;width:min(680px,100%);font-variant-numeric:tabular-nums}#background td{padding:6px 10px;border-top:1px solid #c9ced6}#background td+td{text-align:right}
#background .key{border:0;background:none;margin:0;padding:0}#background .key td{font-weight:700;border-top:2px solid #1a1a1a}#background .in{padding-left:34px;color:#5c5f66}#background .bgf{margin:0;font-size:15px;color:#5c5f66}#background a{color:#185f50}
@media (min-width:1280px) and (max-width:1399.98px){.intro.wide{font-size:18px}}
</style><link rel="icon" href="/icon.svg" type="image/svg+xml"><link rel="stylesheet" href="/topbar.css"><script type="module" src="/conversation.mjs"></script></head><body>
${bar('Day','<a class="back" data-day href="/">‹ Day</a>')}<main><p class="lead" role="status">Reading your local logs…</p><noscript>This page needs JavaScript. Turn it on and reload.</noscript></main></body></html>`
}
