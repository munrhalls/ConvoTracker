// node design/Fixes/src/build.mjs  (with the app running on 4317)
// Renders the real app with invented data, applies each fix on top, saves one
// PNG and one static HTML per screen, then one review sheet for the canvas.
import { writeFileSync } from 'node:fs'
import { fileURLToPath, pathToFileURL } from 'node:url'
import puppeteer from '/home/jan/work/global/annotate/node_modules/puppeteer-core/lib/puppeteer/puppeteer-core.js'
import { snapshot } from './data.mjs'
import { fixes } from './fixes.mjs'

const out = fileURLToPath(new URL('../', import.meta.url))
const APP = 'http://127.0.0.1:4317'
const data = snapshot()
const body = JSON.stringify(data)

const browser = await puppeteer.launch({ executablePath:'/usr/bin/google-chrome', headless:true, args:['--hide-scrollbars'] })
const page = await browser.newPage()
await page.setBypassCSP(true)
await page.setRequestInterception(true)
// The app's own /entries never reaches this browser.
page.on('request', r => {
  const path = new URL(r.url()).pathname
  if (path === '/entries') return r.respond({ contentType:'application/json', body })
  if (r.method() !== 'GET') return r.abort()
  r.continue()
})
const pause = () => new Promise(f => setTimeout(f, 350))
const tools = {
  data,
  async open(path = '/', height = 900, width = 1280) {
    await page.setViewport({ width, height, deviceScaleFactor:2 })
    await page.goto('about:blank')
    await page.goto(APP+path, { waitUntil:'networkidle0' })
    await pause()
  },
  async click(selector) { await page.click(selector); await pause() },
  run: (fn, ...args) => page.evaluate(fn, ...args)
}

// Problem 7 and 10 words, applied to every screen so the designs agree.
const WORDS = [
  ['cache read','Cached context'],['cached / read','Cached context'],['cached input','Cached context'],
  ['Carried context','Cached context'],['carried context','Cached context'],['Accumulated context (cached)','Cached context'],
  ['accumulated context','cached context'],['cache write','Cache write'],['New context','Cache write'],['Fresh input','New input'],['input','New input'],
  ['output','Output'],['Calculation Accuracy Test','Check these numbers'],['Derived cost anatomy','Where the tokens went'],
  ['Peak weekly quota used','Highest weekly limit used']
]
const rename = () => page.evaluate(words => {
  // Problem 9: the faint secondary grey.
  document.head.insertAdjacentHTML('beforeend','<style>:root{--g2:#5c5f66}</style>')
  for (const el of document.querySelectorAll('.cs small')) if (el.textContent === 'cached input') el.textContent = 're-read from the cache'
  const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
  for (let n = walk.nextNode(); n; n = walk.nextNode()) {
    if (n.parentElement.closest('pre,code,[data-keep]')) continue
    for (const [from,to] of words) {
      // Short words only as a whole legend label, longer phrases anywhere.
      if (['input','output','cache write'].includes(from)) n.data = n.data.replace(new RegExp('^'+from+'(?= \\d|$| <)'), to)
      else n.data = n.data.replaceAll(from, to)
    }
  }
}, WORDS)

const snapshotHtml = () => page.evaluate(() => {
  const css = [...document.styleSheets].filter(s => !s.media.mediaText.includes('not all'))
    .map(s => [...s.cssRules].map(r => r.cssText).join('\n')).join('\n')
  const body = document.body.cloneNode(true)
  for (const el of body.querySelectorAll('script,dialog:not([open])')) el.remove()
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${document.title}</title><style>\n${css}\n</style></head>${body.outerHTML}</html>`
})

const frames = []
for (const fix of fixes) {
  const shots = []
  for (const screen of fix.screens) {
    await screen.draw(tools)
    await rename()
    await pause()
    const file = `${fix.id}${screen.name ? '-'+screen.name : ''}`
    const box = screen.clip ? await page.evaluate(screen.clip) : null
    await page.screenshot({ path:out+file+'.png', ...(box && { clip:box, captureBeyondViewport:true }) })
    writeFileSync(out+file+'.html', await snapshotHtml())
    shots.push({ file:file+'.png', caption:screen.caption })
  }
  frames.push({ ...fix, shots })
  console.log('drawn', fix.id)
}

const sheet = `<!doctype html><meta charset="utf-8"><style>
body{margin:0;padding:24px;background:#e9e9e4;font:16px/1.45 system-ui,sans-serif;color:#1a1a1a;width:2640px;box-sizing:border-box}
.col{width:1280px;display:inline-block;vertical-align:top}.col+.col{margin-left:32px}
section{background:#fff;border:2px solid #1a1a1a;border-radius:12px;margin-bottom:32px;overflow:hidden}
header{padding:16px 24px;border-bottom:2px solid #1a1a1a}h2{margin:0 0 6px;font-size:28px}p{margin:2px 0}
img{display:block;max-width:100%;margin:0 auto}figure{margin:0;border-top:1px solid #ccc;padding:12px}figcaption{font-weight:650;margin-bottom:8px}
</style>` + [frames.filter((_,i)=>i%2===0), frames.filter((_,i)=>i%2===1)].map(col => `<div class="col">${col.map(f => `<section>
<header><h2>${f.title}</h2><p><b>Problem:</b> ${f.problem}</p><p><b>Cause checked:</b> ${f.cause}</p><p><b>Fix:</b> ${f.fix}</p></header>
${f.shots.map(s => `<figure>${s.caption ? `<figcaption>${s.caption}</figcaption>` : ''}<img src="${s.file}" style="width:${s.width ?? 'auto'}" data-half></figure>`).join('')}</section>`).join('')}</div>`).join('')
writeFileSync(out+'review.html', sheet)
page.removeAllListeners("request"); await page.setRequestInterception(false)
await page.setViewport({ width:2640, height:900, deviceScaleFactor:2 })
await page.goto(pathToFileURL(out+'review.html').href, { waitUntil:'load' })
// Screens are 2x: show each at its CSS size.
await page.evaluate(() => { for (const img of document.images) img.style.width = Math.min(img.naturalWidth/2, 1252)+'px' })
await pause()
await page.screenshot({ path:out+'review.png', fullPage:true })
console.log('sheet height', await page.evaluate(() => document.body.scrollHeight))
await browser.close()
