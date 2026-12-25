import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { once } from 'node:events'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { encode } from '../helpers.mjs'

// A robot uses the Costs screen and the conversation page as a person does: the real app, made-up
// logs, a real browser. It presses every kind of control in every state that it can reach.
const engines = process.env.BROWSERS?.split(/[ ,]+/).filter(Boolean) ?? []
const playwright = engines.length ? await import('playwright') : undefined
const app = fileURLToPath(new URL('../../',import.meta.url)), NOW = new Date(2026,11,24,20)
// Every control has one of these names. A new one must be added here, so that it is pressed too.
const CONTROLS = ['nav','order','tool','step','period','range','level','kind','row','scripted','chip','zero','showscripted','more','turnbox','callbox','scope','openturn','external','details']

// Text that breaks careless pages: markup, no spaces, no name, no price, no tokens, thousands of dollars.
function awkward(root) {
  const folder = join(root,'claude','projects','-odd')
  mkdirSync(folder,{ recursive:true })
  const cases = [['<img src=x onerror=alert(1)>"\'&amp;','claude-opus-5-6',{ input_tokens:9e9, output_tokens:9e8 }],['W'.repeat(300),'claude-opus-5-6',{ input_tokens:0, output_tokens:0 }],['żółć 漢字 🙂','claude-<unknown>',{ input_tokens:5, output_tokens:5 }]]
  cases.forEach(([prompt,model,tokens],n) => {
    const time = minute => new Date(2026,11,22,18+n,minute).toISOString(), cwd = '/x/'+['a&b "c"','P'.repeat(120),''][n]
    writeFileSync(join(folder,`0000000${n}-0000-4000-8000-0000000000ff.jsonl`),encode([
      { type:'user', timestamp:time(0), cwd, promptId:'p', promptSource:'typed', turnOrigin:'human', message:{ content:prompt } },
      { type:'assistant', timestamp:time(1), cwd, uuid:'u', message:{ id:'odd'+n, model, content:[{ type:'text', text:'done' }], usage:{ cache_read_input_tokens:0, cache_creation_input_tokens:0, ...tokens } } },
      { type:'system', subtype:'turn_duration', timestamp:time(2) }]))
  })
}
async function start(t,root) {
  const probe = createServer().listen(0,'127.0.0.1')
  await once(probe,'listening')
  const { port } = probe.address()
  probe.close()
  await once(probe,'close')
  const child = spawn(process.execPath,[join(app,'server.mjs'),String(port)],{ env:{ ...process.env, CLAUDE_CONFIG_DIR:join(root,'claude'), CODEX_HOME:join(root,'codex') } })
  t.after(() => child.kill())
  await once(child.stdout,'data')
  return 'http://127.0.0.1:'+port
}

// What is wrong with the page as it is now. Runs in the browser.
const faults = known => {
  const found = [], main = document.querySelector('main'), seen = el => el.checkVisibility?.() ?? el.offsetWidth>0
  if (/NaN|undefined|Infinity|\[object/.test(main.innerText)) found.push('broken text: '+main.innerText.match(/.{0,30}(NaN|undefined|Infinity|\[object).{0,30}/)?.[0])
  if (document.querySelector('img[src=x]')) found.push('markup from a log became part of the page')
  if (document.documentElement.scrollWidth>innerWidth) found.push('the page is wider than the window')
  for (const el of document.querySelectorAll('a,button,input,select,textarea,summary,[role=button],[tabindex]')) if (!known.includes(el.closest('[data-ctl]')?.dataset.ctl) && !el.closest('#background')) found.push('a control without a name: '+el.outerHTML.slice(0,90))
  for (const el of main.querySelectorAll('a[data-ctl]')) if (/undefined|NaN|null/.test(el.getAttribute('href'))) found.push('a broken link: '+el.getAttribute('href'))
  // Text may end in … where it is meant to. Anywhere else it must fit its box.
  for (const el of main.querySelectorAll('*')) {
    if (el.closest('svg') || !seen(el) || ![...el.childNodes].some(n => n.nodeType===3 && n.data.trim())) continue
    const range = document.createRange()
    range.selectNodeContents(el)
    const text = range.getBoundingClientRect(), dots = el.closest('.what b,.what small,.ask q')
    if (dots) continue
    const box = el.closest('.seg,.name,.ring strong,.menu,.list,.made,td,th,section,main').getBoundingClientRect()
    if (text.left<box.left-1.5 || text.right>box.right+1.5) found.push(`cut text “${el.textContent.trim().slice(0,30)}” in ${el.closest('.seg,.name,.list,.made,td,th,section,main').className || 'the page'}`)
  }
  // The rows of the open turn, its boxes and the parts of the ring must add up to what is shown.
  const cents = el => Number(el?.textContent.replace(/[$,]/g,'')), all = document.querySelector('.ring strong'), parts = [...document.querySelectorAll('.made [data-n^="total/"]')].map(cents)
  if (all && !document.querySelector('.ring strong').textContent.includes('<') && parts.every(n => !Number.isNaN(n)) && Math.abs(parts.reduce((a,b) => a+b,0)-cents(all))>1e-6) found.push('the parts do not add up to '+all.textContent)
  return [...new Set(found)].slice(0,5)
}

for (const name of engines) test(name+': Costs and conversations',{ concurrency:4 },async t => {
  // The parts do not depend on each other, so they run side by side.
  const parts = [], part = (...args) => parts.push(t.test(...args))
  const folder = mkdtempSync(join(tmpdir(),'robot-')), root = join(folder,'logs')
  let browser
  t.after(async () => { await browser?.close(); rmSync(folder,{ recursive:true, maxRetries:3 }) })
  const made = spawnSync(process.execPath,[join(app,'docs/made-logs.mjs'),root],{ encoding:'utf8' })
  assert.equal(made.status,0,made.stderr)
  awkward(root)
  const url = await start(t,root), empty = mkdtempSync(join(tmpdir(),'robot-empty-'))
  t.after(() => rmSync(empty,{ recursive:true }))
  browser = await playwright[name].launch({ executablePath:process.env.BROWSER_PATH })

  async function open(path,width = 1280,to = url) {
    const context = await browser.newContext({ viewport:{ width, height:800 }, timezoneId:Intl.DateTimeFormat().resolvedOptions().timeZone }), page = await context.newPage()
    page.setDefaultTimeout(8000)
    await page.clock.setFixedTime(NOW)
    page.errors = []
    page.width = width
    page.on('pageerror',error => page.errors.push(error.message))
    page.on('console',message => { if (message.type()==='error') page.errors.push(message.text()) })
    page.on('dialog',dialog => { page.errors.push('a dialog'); dialog.dismiss() })
    page.ready = () => page.waitForSelector('[role=status]',{ state:'detached' })
    page.show = async path => { await page.goto('about:blank'); await page.goto(to+path); await page.ready(); await page.evaluate(() => document.fonts.ready.then(() => {})) }
    page.sound = async what => assert.deepEqual([await page.evaluate(faults,CONTROLS),page.errors],[[],[]],`${what} at ${page.width}px`)
    page.main = () => page.evaluate(() => document.querySelector('main').innerHTML.replace(/ open=""| style="height[^"]*"/g,''))
    await page.show(path)
    return page
  }

  // Each address that a link leads to, by the kind of control and the kind of screen it stands on.
  // All kinds are opened. Of links that differ only in their row or box, the first and the last.
  part('every state that the links lead to is sound, at three widths',async t => {
    const seen = new Set(), pressed = new Set(), kinds = new Map(), todo = ['/']
    // A period changes the numbers, not the controls, so it is opened once and not with every other choice.
    const kind = (ctl,to) => {
      const [path,rest = ''] = to.split(/[#]/), [,order,level,period = '',query = ''] = rest.match(/^([^/]*)\/([^/]*)\/([^?]*)(.*)/) ?? []
      if (order) return ['period','step'].includes(ctl) ? ctl+' '+period.replace(/^\d.*/,'day') : [ctl,order,level,query.replace(/rows=\d+/,'rows').replace(/scripted=[^&]*/,'scripted')].join(' ')
      return ctl+' '+path.replace(/\/conversations\/[^?]+/,'conversation').replace(/=\d+-\d+/g,'=range').replace(/=\d+/g,'=N')
    }
    const visit = async (page,path) => {
      // Between views of the list the page stays, as it does for a person.
      if (path.startsWith('/#') && new URL(page.url()).pathname==='/') await page.evaluate(hash => new Promise(done => { if (location.hash===hash) return done(); addEventListener('hashchange',() => done(),{ once:true }); location.hash = hash }),path.slice(1))
      else await page.show(path)
      await page.sound(path)
    }
    const started = Date.now(), pages = await Promise.all([1,2,3,4].map(() => open('/')))
    while (todo.length) {
      await Promise.all(pages.map(async page => {
        const path = todo.shift()
        if (!path || seen.has(path)) return
        seen.add(path)
        await visit(page,path)
        const [names,links] = await page.evaluate(() => [[...document.querySelectorAll('[data-ctl]')].map(el => el.dataset.ctl),
          [...document.querySelectorAll('main a[data-ctl]')].map(a => { const to = new URL(a.getAttribute('href'),location); return [a.dataset.ctl,to.pathname+to.search+to.hash,to.origin===location.origin] })])
        for (const ctl of names) pressed.add(ctl)
        const last = new Map(links)
        for (const [ctl,to,own] of links) {
          if (!own || ctl==='openturn' || ctl==='nav') continue
          const same = kind(ctl,to), n = kinds.get(same) ?? 0
          if (n<1 || (n<2 && last.get(ctl)===to)) { kinds.set(same,n+1); todo.push(to) }
        }
      }))
      assert.ok(seen.size<900,'the robot does not finish')
    }
    t.diagnostic(`${seen.size} states, ${kinds.size} kinds of link, ${Date.now()-started} ms`)
    assert.deepEqual(CONTROLS.filter(ctl => !pressed.has(ctl) && ctl!=='zero'),[],'controls that never appeared')
    // The narrowest and a wide window: a third of the states each, and the first ones in both.
    const some = [...seen]
    await Promise.all(pages.map(async (page,n) => {
      page.width = n%2 ? 1920 : 960
      await page.setViewportSize({ width:page.width, height:800 })
      for (const [i,path] of some.entries()) if (i%6===n || (i<16 && i%2===n>>1)) await visit(page,path)
    }))
  })

  part('a click changes the address and the page. Back and reload bring the same page again',async () => {
    const page = await open('/')
    for (const [path,ctls] of [['/',['order','tool','level','kind','more','step','row']],['/#cheapest/conversations/7-days',['scripted']],['/#cheapest/turns/7-days',['showscripted','order','level','row']],['/#costliest/kinds/7-days?kind=output',['chip','tool','row']]]) for (const ctl of ctls) {
      await page.show(path)
      const before = await page.main(), link = page.locator(`main a[data-ctl="${ctl}"]:not([aria-current]):not([tabindex="-1"])`).first(), href = await link.evaluate(a => a.href)
      await link.click()
      await page.waitForURL(href)
      await page.ready()
      await page.waitForFunction(old => document.querySelector('main').innerHTML.replace(/ open=""| style="height[^"]*"/g,'')!==old,before)
      await page.sound(ctl+' on '+path)
      const after = await page.main()
      await page.reload()
      await page.ready()
      assert.equal(await page.main(),after,'reload after '+ctl+' on '+path)
      await page.goBack()
      await page.ready()
      await page.waitForFunction(old => document.querySelector('main').innerHTML.replace(/ open=""| style="height[^"]*"/g,'')===old,before)
    }
  })

  part('the same amount is in the list, on the conversation page and in its sum',async () => {
    const page = await open('/')
    for (const level of ['conversations','turns','calls']) for (const n of [0,1,3]) {
      await page.show(`/#costliest/${level}/7-days`)
      const row = page.locator('a[data-ctl=row]').nth(n), amount = await row.locator('strong').textContent()
      await row.click()
      await page.waitForSelector('#anatomy')
      const [costs,sum,name] = await page.evaluate(() => [document.querySelector('.costs').textContent,document.querySelector('.sums tfoot b').textContent,document.querySelector('.sums tfoot td').textContent])
      assert.equal(level==='conversations' ? costs : sum,amount,`${level} ${n}: ${name}`)
      assert.match(name,{ conversations:/./, turns:/^Turn \d/, calls:/^AI call \d/ }[level])
      assert.match(await page.textContent('#check'),/No wrong number found/)
    }
  })

  part('boxes open in place, and “Costs” leads back to the same list and place',async () => {
    const page = await open('/#costliest/calls/7-days')
    await page.click('a[data-ctl=more]')
    await page.locator('a[data-ctl=row]').nth(18).scrollIntoViewIfNeeded()
    const place = () => page.evaluate(() => [location.hash,document.querySelectorAll('.rows>li').length,Math.round(scrollY)]), before = await place()
    assert.ok(before[1]===25 && before[2]>200,String(before))
    await page.locator('a[data-ctl=row]').nth(18).click()
    await page.waitForSelector('#anatomy')
    for (const box of ['a[data-ctl=turnbox]:not([aria-current])','a[data-ctl=callbox].seg:not([aria-current])','a[data-ctl=order]:not([aria-current])','a[data-ctl=scope]:not([aria-current])']) {
      const link = page.locator(box).first()
      if (!await link.count()) continue
      const href = await link.getAttribute('href')
      await link.click()
      assert.equal(new URL(page.url()).search,href)
      await page.sound(box)
      // The keyboard stays where it was.
      assert.ok(await page.evaluate(() => !!document.activeElement.dataset.ctl),box)
    }
    await page.click('a.back')
    await page.waitForSelector('.rows')
    assert.deepEqual(await place(),before)
  })

  part('the period menu: a preset, own dates, a wrong range, Escape',async () => {
    const page = await open('/'), title = () => page.textContent('.pick summary')
    await page.click('.pick summary')
    await page.sound('the open menu')
    await page.keyboard.press('Escape')
    assert.deepEqual(await page.evaluate(() => [!!document.querySelector('.pick[open]'),document.activeElement.tagName]),[false,'SUMMARY'])
    await page.click('.pick summary')
    await page.fill('[name=from]','2026-12-23')
    await page.fill('[name=to]','2026-12-21')
    await page.click('button[data-ctl=range]')
    assert.match(await page.textContent('.range [role=alert]'),/must be before/)
    await page.fill('[name=to]','2026-12-24')
    await page.click('button[data-ctl=range]')
    await page.waitForURL(/2026-12-23\.\.2026-12-24$/)
    assert.match(await title(),/23 Dec – 24 Dec/)
    await page.click('.pick summary')
    await page.click('.known a:has-text("Yesterday")')
    await page.waitForURL(/yesterday$/)
    await page.click('a[aria-label=Earlier]')
    assert.match(await title(),/Tue 22 Dec/)
  })

  part('the keyboard alone reaches a conversation, and every control shows its focus',async () => {
    const page = await open('/')
    let last
    for (let i = 0; i<60 && last!=='row'; i++) {
      await page.keyboard.press('Tab')
      const [ctl,visible] = await page.evaluate(() => { const el = document.activeElement, s = getComputedStyle(el); return [el.dataset.ctl,s.outlineStyle!=='none' && parseFloat(s.outlineWidth)>=2] })
      last = ctl
      if (ctl) assert.ok(visible,ctl+' has no visible focus')
    }
    assert.equal(last,'row')
    await page.keyboard.press('Enter')
    await page.waitForSelector('#anatomy')
  })

  part('no logs, a lost conversation and a stopped app each say what to do',async t => {
    const none = await start(t,empty), page = await open('/',1280,none)
    assert.match(await page.textContent('main'),/No conversations found[^]*Log in to Claude Code or Codex, run one prompt, then reload/)
    await page.sound('no logs')
    await page.show('/conversations/gone/1')
    assert.match(await page.textContent('main'),/not in your logs any more/)
    const other = await open('/')
    await other.route('**/costs.json*',route => route.abort())
    await other.show('/')
    assert.match(await other.textContent('main'),/TokenCostLens has stopped/)
  })

  part('old addresses lead to the new screens',async () => {
    const page = await open('/')
    for (const [old,now] of [['/#day/2026-12-22',/\/#costliest\/conversations\/2026-12-22$/],['/#summaries/this-week',/\/$/],['/#about',/\/app#about$/]]) {
      await page.goto('about:blank')
      await page.goto(url+old)
      await page.waitForURL(now)
    }
  })
  await Promise.all(parts)
})
