import { BAR_STYLE, bar, styles } from './how-it-works.mjs'

// A separate document with the design's own styles, one block per window width.
// conversation.mjs fills it from /entries.
export async function conversationShell() {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>ConvoTracker · conversation</title>
<style>${await styles('conversation-detail')}${BAR_STYLE}
body{width:auto}h1,.meta{overflow-wrap:anywhere}
.appbar a.back{padding:5px 12px;font-size:14px;color:#1a1a1a}
button.seg{box-sizing:border-box;font-family:inherit;color:#1a1a1a;cursor:pointer}button.seg.grp{color:#5c5f66}
button.seg:hover{background:#eef4f1}button.seg.call:hover{background:#ebe3cb}button.seg.grp:hover{background:#dededb}
button.seg.sel:hover{background:#d9ebe4}button.seg.pick:hover{background:#f6ddd2}
button.seg:focus-visible{outline:3px solid #2f6db5;outline-offset:-6px}
.more,.all{border:0;background:none;font-family:inherit;cursor:pointer}.more{display:block;width:100%}
.all{padding:0;font-size:inherit;font-weight:600;text-decoration:underline;color:#185f50}
.turn:focus{outline:0}
@media (min-width:1280px) and (max-width:1399.98px){.intro.wide{font-size:18px}}
</style><script type="module" src="/conversation.mjs"></script></head><body>
${bar('Conversation','Day','<a class="back" data-day href="/">‹ Day</a>')}<main><p class="lead" role="status">Reading your local logs…</p></main></body></html>`
}
