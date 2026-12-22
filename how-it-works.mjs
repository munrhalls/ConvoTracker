import { readFile } from 'node:fs/promises'

// The How it works page is built from its design files, so there is one copy of
// its text and numbers. It is a separate document: the app's global styles would
// change it. 1200, 1280 and 1400 share their markup; 960 orders part 1 differently.
const WIDTHS = [
  ['960', '(max-width:1199.98px)'],
  ['1200', '(min-width:1200px) and (max-width:1279.98px)'],
  ['1280', '(min-width:1280px) and (max-width:1399.98px)'],
  ['1400', '(min-width:1400px)']
]
const part = (source, pattern) => source.match(pattern)[1]
const STYLE = /<style>([\s\S]*?)<\/style>/

const BAR = `<header class="appbar"><b>How it works</b><nav aria-label="Screens"><a href="/">Day</a><a href="/#summary">Summaries</a><a href="/how-it-works" aria-current="page">How it works</a><a href="/#about">About</a></nav></header>`
const BAR_STYLE = `
.appbar{box-sizing:border-box;height:56px;display:flex;align-items:center;padding:0 24px;border-bottom:1px solid #e6e6e1;background:#fff;color:#1a1a1a;font:14px/1.35 system-ui,-apple-system,"Segoe UI",sans-serif}
.appbar b{font-size:18px;font-weight:650}
.appbar nav{margin-left:auto;display:flex;border:1px solid #e6e6e1;border-radius:7px;overflow:hidden}
.appbar a{padding:6px 16px;font-size:13px;color:#5c5f66;text-decoration:none}
.appbar a[aria-current]{background:#1a1a1a;color:#fff}
.appbar a:focus-visible{outline-offset:-3px}
#tabs a{margin-left:auto;align-self:center;font-size:14px;font-weight:600;color:#185f50;text-underline-offset:3px}
@media (max-width:1199.98px){main.wide{display:none!important}}
@media (min-width:1200px){main.narrow{display:none!important}}`

export async function howItWorks() {
  const files = await Promise.all(WIDTHS.map(([width]) =>
    readFile(new URL(`design/how-it-works/${width}/how-it-works.html`, import.meta.url), 'utf8')))
  const css = files.map((file, i) => `@media ${WIDTHS[i][1]}{${part(file, STYLE)}}`).join('\n')
  // Both layouts are in the page, so the narrow one needs its own link targets.
  const narrow = part(files[0], /<main>([\s\S]*)<\/main>/).replace(/(id="|href="#)f-/g, '$1n-f-')
  const wide = part(files[1], /<main>([\s\S]*)<\/main>/)
  const head = part(files[1], /<\/style>([\s\S]*?)<main>/)
    .replace('</nav>', '<a href="/#evidence">How do we know?</a></nav>')
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>ConvoTracker · how it works</title>
<style>${css}${BAR_STYLE}</style><script type="module" src="/how-wedges.mjs"></script></head><body>
${BAR}${head}<main class="narrow">${narrow}</main><main class="wide">${wide}</main></body></html>`
}
