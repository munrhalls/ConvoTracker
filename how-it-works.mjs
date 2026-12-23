import { readFile } from 'node:fs/promises'
import { topbar } from './topbar.mjs'
import { explain } from './estimate.mjs'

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

const SCREENS = [['Day','/'],['Summaries','/#summaries'],['How it works','/how-it-works'],['About','/#about']]
export const bar = (current, back = '') => topbar(`${back}<nav aria-label="Screens">${SCREENS.map(([name, href]) =>
  `<a href="${href}"${name === current ? ` aria-current="${back ? 'true' : 'page'}"` : ''}${name === 'Day' && back ? ' data-day' : ''}>${name}</a>`).join('')}</nav>`)
export const BAR_STYLE = `
#tabs span a{margin:0;font:inherit;color:inherit;text-decoration:none}
#tabs span{position:relative}#tabs span:has(a):hover{background:#f0f0f0;color:#000}
#tabs span a::after{content:"";position:absolute;inset:-1.5px;border-radius:10px 10px 0 0}
#tabs span a:focus-visible{outline:0}#tabs span a:focus-visible::after{outline:3px solid #000;outline-offset:-3px}
#tabs>a{margin-left:auto;align-self:center;font-size:14px;font-weight:600;color:#000;text-underline-offset:3px}
.raw{margin:40px 0 60px}.raw summary{width:max-content;max-width:calc(100% - 40px);box-sizing:border-box;margin:0 auto;padding:12px 24px;border:2px solid #000;border-radius:10px;background:#fff;font-size:20px;font-weight:600;cursor:pointer}
.raw summary:hover{background:#f0f0f0}.raw summary:focus-visible{outline:3px solid #000;outline-offset:3px}.raw[open] summary{margin-bottom:36px}
@media (max-width:1199.98px){main.wide{display:none!important}}
@media (min-width:1200px){main.narrow{display:none!important}}
@media (forced-colors:active){:is(.leg,.pl,.stk) i{forced-color-adjust:none}}`

const read = name => Promise.all(WIDTHS.map(([width]) =>
  readFile(new URL(`design/${name}/${width}/${name}.html`, import.meta.url), 'utf8')))
const media = files => files.map((file, i) => `@media ${WIDTHS[i][1]}{${part(file, STYLE)}}`).join('\n')
export const styles = async name => media(await read(name))

// The files keep the drawing order: raw log, anatomy, growth. The page puts the answer
// first and folds the raw log, which few readers need.
const HEAD = '<div class="head">'
export function answerFirst(main) {
  const [before, raw, anatomy, growth, ...rest] = main.split(HEAD)
  if (before.trim() || !growth || rest.length) throw new Error('How it works needs three parts')
  const part = (html, n) => HEAD + html.replace(/<h2>\d\. /, '<h2>' + n)
  return part(anatomy, '1. ') + part(growth, '2. ') + `
<details class="raw"><summary>See the raw log, and which fields the app reads</summary><div class="rawlog">${part(raw.replace(/<svg class="brace"[\s\S]*?<\/svg>/, ''), '')}</div></details>`
}

// AI call 12 of turn 4 in the example above.
const EXAMPLE = { carried:30780, write:0, fresh:7590, output:1013 }

export async function howItWorks() {
  const files = await read('how-it-works')
  const css = media(files)
  // Both layouts are in the page, so the narrow one needs its own link targets.
  const narrow = answerFirst(part(files[0], /<main>([\s\S]*)<\/main>/)).replace(/(id="|href="#)f-/g, '$1n-f-')
  const wide = answerFirst(part(files[1], /<main>([\s\S]*)<\/main>/))
  const head = part(files[1], /<\/style>([\s\S]*?)<main>/)
    .replace('<span>Claude Code</span>', '<span><a href="/how-it-works/claude">Claude Code</a></span>')
    .replace('</nav>', '<a href="/#evidence">How do you know?</a></nav>')
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>TokenCostLens · how it works</title>
<style>${css}${BAR_STYLE}</style><link rel="icon" href="/icon.svg" type="image/svg+xml"><link rel="stylesheet" href="/topbar.css"><script type="module" src="/how-wedges.mjs"></script><script type="module" src="/estimate.mjs"></script></head><body>
${bar('How it works')}${head}<main class="narrow">${narrow}</main><main class="wide">${wide}</main>${explain('Codex','gpt-6.3-astra',EXAMPLE)}</body></html>`
}
