import { readFile } from 'node:fs/promises'
import { topbar } from './topbar.mjs'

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
#tabs span{position:relative}#tabs span:has(a):hover{background:#eef4f1;color:#1a1a1a}
#tabs span a::after{content:"";position:absolute;inset:-1.5px;border-radius:10px 10px 0 0}
#tabs span a:focus-visible{outline:0}#tabs span a:focus-visible::after{outline:3px solid #2f6db5;outline-offset:-3px}
#tabs>a{margin-left:auto;align-self:center;font-size:14px;font-weight:600;color:#185f50;text-underline-offset:3px}
@media (max-width:1199.98px){main.wide{display:none!important}}
@media (min-width:1200px){main.narrow{display:none!important}}
@media (forced-colors:active){:is(.leg,.pl,.stk) i{forced-color-adjust:none}}`

const read = name => Promise.all(WIDTHS.map(([width]) =>
  readFile(new URL(`design/${name}/${width}/${name}.html`, import.meta.url), 'utf8')))
const media = files => files.map((file, i) => `@media ${WIDTHS[i][1]}{${part(file, STYLE)}}`).join('\n')
export const styles = async name => media(await read(name))

export async function howItWorks() {
  const files = await read('how-it-works')
  const css = media(files)
  // Both layouts are in the page, so the narrow one needs its own link targets.
  const narrow = part(files[0], /<main>([\s\S]*)<\/main>/).replace(/(id="|href="#)f-/g, '$1n-f-')
  const wide = part(files[1], /<main>([\s\S]*)<\/main>/)
  const head = part(files[1], /<\/style>([\s\S]*?)<main>/)
    .replace('<span>Claude</span>', '<span><a href="/how-it-works/claude">Claude</a></span>')
    .replace('</nav>', '<a href="/#evidence">How do you know?</a></nav>')
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>TokenCostLens · how it works</title>
<style>${css}${BAR_STYLE}</style><link rel="icon" href="/icon.svg" type="image/svg+xml"><link rel="stylesheet" href="/topbar.css"><script type="module" src="/how-wedges.mjs"></script></head><body>
${bar('How it works')}${head}<main class="narrow">${narrow}</main><main class="wide">${wide}</main></body></html>`
}
