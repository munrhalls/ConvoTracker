// Makes the 48 second film docs/film.mp4 from the real screens with made-up logs.
//   FFMPEG=<path of ffmpeg> node docs/film.mjs            the film
//   FFMPEG=<path of ffmpeg> node docs/film.mjs 2,15.8,40  single frames at these seconds, to look at
// Needs Playwright in node_modules, like the browser tests.
import { execFileSync, spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'

const root = fileURLToPath(new URL('..',import.meta.url)), work = mkdtempSync(join(tmpdir(),'film-')), S = work, FPS = 30, END = 48
const only = process.argv[2]?.split(',').map(Number), b64 = file => readFileSync(file).toString('base64'), at = {}
const names = ['costs','conversation','turn','steps','before','dialog'], home = 'http://127.0.0.1:4443/'

// 1. The six screens, by really clicking through the app.
execFileSync(process.execPath,[root+'docs/made-logs.mjs',work+'/made'])
const app = spawn(process.execPath,[root+'server.mjs','4443'],{ env:{ ...process.env, CLAUDE_CONFIG_DIR:work+'/made/claude', CODEX_HOME:work+'/made/codex', TOKENCOSTLENS_DATA:work+'/data' }, stdio:['ignore','pipe','inherit'] })
await once(app.stdout,'data')
const browser = await chromium.launch()
try {
const g = await (await browser.newContext({ viewport:{ width:1280, height:620 }, deviceScaleFactor:1.5 })).newPage()
await g.clock.setFixedTime(new Date(2026,11,25,20))
const shot=async n=>{await g.mouse.move(0,0);await g.waitForTimeout(350);await g.screenshot({path:`${S}/film-${n}.png`})},spot=async(n,s)=>{const l=g.locator(s).first();await l.scrollIntoViewIfNeeded();const x=await l.boundingBox();at[n]=[Math.round((x.x+Math.min(x.width/2,160))*1.5),Math.round((x.y+x.height/2)*1.5)];return l}
await g.goto(home);await g.waitForSelector('.rows');await g.evaluate(()=>document.fonts.ready.then(()=>{}))
let l=await spot('row','a[data-ctl=row]');await shot('costs');await l.click();await g.waitForSelector('#check');
l=await spot('open','a[data-ctl=turnpage],main a:has-text("Open this turn")');await shot('conversation');await l.click();await g.waitForSelector('button[data-ctl=check]');await g.evaluate(()=>scrollTo(0,0));await shot('turn')
await g.evaluate(()=>scrollTo(0,document.querySelector('main .rows').getBoundingClientRect().top+scrollY-150));await shot('steps')
l=await spot('check','button[data-ctl=check]');await shot('before');await l.click();await g.waitForSelector('dialog[open]');await g.locator('dialog .record summary').first().click();await shot('dialog')

// 2. One page that can draw the film at any second.
const html=`<style>@font-face{font-family:Jost;src:url(data:font/woff2;base64,${b64(root+'design/topbar/jost.woff2')}) format('woff2');font-weight:300 500}
*{box-sizing:border-box;margin:0}body{width:1920px;height:1080px;background:#000;color:#fff;font:300 60px Jost;overflow:hidden}body>*{position:absolute}
.s{left:0;top:0;width:1920px;height:930px}#cap{left:0;right:0;bottom:0;height:150px;display:flex;align-items:center;justify-content:center;font-size:62px;letter-spacing:.01em;background:#000}#made{right:28px;bottom:16px;font-size:24px;color:#8c8c8c}
#term{left:0;top:0;width:1920px;height:930px;padding:250px 190px;font:42px/1.6 monospace;color:#d0d0d0;white-space:pre-wrap}#term b{font-weight:400;color:#fff}
.mid{inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;gap:34px;background:#000}.mid img{width:230px}.mid h1{font-size:118px;font-weight:300;line-height:1.15}.mid p{font-size:52px}.mid small{font-size:32px;color:#b4b4b4}
#ring{width:90px;height:90px;border-radius:50%;border:5px solid #000;margin:-45px}#cur{width:54px;height:54px}</style>
<div id="term"></div>${names.map(n=>`<img class="s" id="${n}" src="data:image/png;base64,${b64(work+'/film-'+n+'.png')}">`).join('')}<div id="ring"></div>
<svg id="cur" viewBox="0 0 24 24"><path d="M4 2l15 11-7 1 4 7-3 1.500-4-7-5 5z" fill="#000" stroke="#fff" stroke-width="1.500"/></svg><div id="cap"></div><div id="made">made-up logs</div>
<div class="mid" id="open"><img src="data:image/svg+xml;base64,${b64(root+'design/topbar/logo.svg')}"><h1>Where did my usage go?</h1></div>
<div class="mid" id="end"><img src="data:image/svg+xml;base64,${b64(root+'design/topbar/logo.svg')}"><h1>Your logs never leave<br>your computer.</h1><p>tokencostlens.com</p><small>Free, for Claude Code and Codex. Estimated cost at list price. Not your bill, not your limit.</small></div>`
const setup=at=>{const $=id=>document.getElementById(id),clamp=x=>Math.max(0,Math.min(1,x)),ease=x=>(x=clamp(x),x*x*(3-2*x)),fade=(t,a,b,d=.35)=>Math.min(a<=0?1:clamp((t-a)/d),clamp((b-t)/d))
const cmd='curl -fsSL https://tokencostlens.com/run.sh | sh',caps=[[4.5,11.3,'Paste one command.'],[11.5,16.6,'The costliest conversation is on top.'],[16.8,24,'Click it: what made it cost that.'],[24.2,33.2,'The costliest turn, step by step.'],[33.4,43,'Tokens × price = dollars. Every number can be checked.']]
const on={costs:[11.3,16.6],conversation:[16.4,24],turn:[23.8,29.2],steps:[28.8,33.6],before:[33.2,36],dialog:[35.8,43.2]}
// Where the pointer goes: from, to, start, end, click.
const moves=[[[1500,860],at.row,13.2,15.4,16.1],[at.row,at.open,20.4,22.6,23.5],[at.open,[1500,800],24.6,26,99],[[1500,800],at.check,33.6,35.1,35.6]]
window.frame=t=>{for(const [n,[a,b]] of Object.entries(on)){const i=['costs','conversation','turn','steps','before','dialog'].indexOf(n);$(n).style.opacity=clamp((t-a)/.35)*(t<b+.35?1:0);$(n).style.zIndex=i+1}
const typed=cmd.slice(0,Math.floor(clamp((t-5.1)/2.300)*cmd.length)),blink=t%1<.6&&t<8?'▌':'';$('term').innerHTML='<b>$ '+typed+blink+'</b>'+(t>8.300?'\n\n  Stop:    Ctrl+C\n  Remove:  rm -rf ~/.tokencostlens\n':'')+(t>8.800?'\nTokenCostLens  <b>http://127.0.0.1:4317</b>':'')
const c=caps.find(([a,b])=>t>=a&&t<b+.2);$('cap').textContent=c?.[2]??'';$('cap').style.opacity=c?fade(t,c[0],c[1]+.2,.25):0;$('cap').style.zIndex=20;$('made').style.zIndex=21;$('made').style.opacity=t>11.5&&t<43.200?1:0
let m=moves.filter(m=>t>=m[2]-2).at(-1)??moves[0],k=ease((t-m[2])/(m[3]-m[2])),x=m[0][0]+(m[1][0]-m[0][0])*k,y=m[0][1]+(m[1][1]-m[0][1])*k,p=(t-m[4])/.45
Object.assign($('cur').style,{left:x-8+'px',top:y-4+'px',zIndex:12,opacity:t>12.400&&t<36.500&&!(t>27&&t<33.300)?1:0});Object.assign($('ring').style,{left:x+'px',top:y+'px',zIndex:11,opacity:p>0&&p<1?1-p:0,transform:`scale(${.4+p})`})
$('open').style.zIndex=30;$('open').style.opacity=fade(t,0,4.600,.5);$('end').style.zIndex=30;$('end').style.opacity=clamp((t-43)/.5)}}

const open = async () => {
  const page = await (await browser.newContext({ viewport:{ width:1920, height:1080 } })).newPage()
  await page.setContent(html)
  await page.evaluate(setup,at)
  await page.evaluate(() => Promise.all([document.fonts.load('300 60px Jost'),...[...document.images].map(i => i.decode())]).then(() => {}))
  return page
}
// 3. The frames, in six parts at the same time.
if (only) {
  const page = await open()
  for (const t of only) { await page.evaluate(t => frame(t),t); await page.screenshot({ path:`docs/film-${t}.png` }) }
} else {
  mkdirSync(work+'/frames')
  const total = END*FPS, parts = 6
  await Promise.all([...Array(parts).keys()].map(async part => {
    const page = await open()
    for (let i = Math.floor(total*part/parts); i<Math.floor(total*(part+1)/parts); i++) {
      await page.evaluate(t => frame(t),i/FPS)
      await page.screenshot({ path:`${work}/frames/${String(i).padStart(5,'0')}.jpg`, type:'jpeg', quality:95 })
    }
  }))
  execFileSync(process.env.FFMPEG ?? 'ffmpeg',['-y','-loglevel','error','-framerate',String(FPS),'-i',work+'/frames/%05d.jpg','-c:v','libx264','-preset','medium','-crf','19','-pix_fmt','yuv420p','-movflags','+faststart',root+'docs/film.mp4'])
}
} finally { await browser.close(); app.kill(); rmSync(work,{ recursive:true }) }
