import { test } from 'node:test'
import assert from 'node:assert/strict'
import { request } from 'node:http'
import { once } from 'node:events'
import { server } from '../../server.mjs'
import { answer, conversation, list, own, screens, turn, wrong } from './made-logs.mjs'

// Opens every screen in real browser engines. BROWSERS names them, for example
// BROWSERS="chromium firefox webkit". Without it these tests are skipped.
// BROWSER_PATH opens an installed browser instead, such as Opera: BROWSERS=chromium BROWSER_PATH=/usr/bin/opera
// The logs are made up, and nothing is written to disk.
const engines = process.env.BROWSERS?.split(/[ ,]+/).filter(Boolean) ?? []
const playwright = engines.length ? await import('playwright') : undefined

for (const name of engines) test(name,async t => {
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  let browser
  t.after(async () => { await browser?.close(); server.close() })
  const { port } = server.address()
  // Scrollbars take room on Windows and Linux, so headless Chromium must show them.
  browser = await playwright[name].launch({ executablePath:process.env.BROWSER_PATH, ...name==='chromium' && { ignoreDefaultArgs:['--hide-scrollbars'] } })
  t.diagnostic(name+' '+browser.version())

  // The page asks for the app's fixed address. The real server answers on a free port.
  async function open(path,options) {
    const context = await browser.newContext({ viewport:{ width:1280, height:800 }, locale:'en-US', timezoneId:Intl.DateTimeFormat().resolvedOptions().timeZone, ...options })
    t.after(() => context.close())
    const page = await context.newPage()
    page.setDefaultTimeout(5000)
    page.errors = []
    page.on('pageerror',error => page.errors.push(error.message))
    page.on('console',message => { if (message.type()==='error') page.errors.push(message.text()) })
    await context.route('**/*',async route => {
      const url = new URL(route.request().url())
      if (url.host!==own) return route.abort()
      if (url.pathname==='/favicon.ico') return route.fulfill({ status:204 })
      const made = answer(url.pathname)
      if (made) return route.fulfill({ contentType:'application/json', body:made })
      const call = request({ host:'127.0.0.1', port, path:url.pathname, agent:false, headers:{ Host:own } })
      call.end()
      const [res] = await once(call,'response')
      const chunks = []
      for await (const chunk of res) chunks.push(chunk)
      return route.fulfill({ status:res.statusCode, headers:res.headers, body:Buffer.concat(chunks) })
    })
    page.show = async path => {
      await page.goto('about:blank')
      await page.goto('http://'+own+path)
      await page.waitForSelector('.appbar')
      await page.waitForSelector('[role=status]',{ state:'detached' })
    }
    await page.show(path)
    return page
  }

  await t.test('every screen fits from 960px up, without errors',async () => {
    const page = await open('/')
    for (const width of [960,1024,1280,1920]) {
      await page.setViewportSize({ width, height:720 })
      for (const path of screens) {
        await page.show(path)
        // A conversation of many turns scrolls sideways in its own box.
        const wide = await page.evaluate(() => [document.documentElement,...document.querySelectorAll('body *:not(.scroll)')]
          .filter(el => (el===document.documentElement || /auto|scroll/.test(getComputedStyle(el).overflowX)) && el.scrollWidth>el.clientWidth+1).map(el => el.tagName+'.'+el.className))
        assert.deepEqual([wide,page.errors],[[],[]],`${path} at ${width}px`)
      }
    }
  })

  await t.test('the black bar stays on top of every screen and covers nothing',async () => {
    const page = await open('/')
    for (const width of [960,1280]) {
      await page.setViewportSize({ width, height:720 })
      for (const path of screens) {
        await page.show(path)
        const bar = await page.evaluate(async () => {
          await document.fonts.ready
          const header = document.querySelector('.appbar'), box = el => el.getBoundingClientRect()
          // Wait for the logo. One that is missing or broken still has no width.
          await header.querySelector('img').decode().catch(() => {})
          const below = box(header.nextElementSibling).top
          // A positioned part of the page, scrolled under the bar, must stay under it.
          const layered = [...document.querySelectorAll('body *')].find(el => !header.contains(el) && el.offsetWidth && getComputedStyle(el).position==='relative')
          let over = false
          if (layered) {
            window.scrollTo(0,box(layered).top+window.scrollY-20)
            const { left, top, width, height } = box(layered), y = top+height/2
            over = y<box(header).bottom && !header.contains(document.elementFromPoint(left+width/2,y))
          }
          window.scrollTo(0,1e6)
          const [brand,next] = [header.querySelector('.brand'),header.querySelector('.brand ~ *')]
          return { background:getComputedStyle(header).backgroundColor, top:box(header).top,
            onTop:!over && header.contains(document.elementFromPoint(10,44)), covered:below<box(header).bottom,
            cut:brand.scrollWidth>brand.clientWidth || box(brand).right>box(next).left, wide:header.scrollWidth>header.clientWidth,
            logo:header.querySelector('img').naturalWidth>0,
            font:[...document.fonts].some(f => f.family.includes('Jost') && f.status==='loaded') }
        })
        assert.deepEqual(bar,{ background:'rgb(0, 0, 0)', top:0, onTop:true, covered:false, cut:false, wide:false, logo:true, font:true },`${path} at ${width}px`)
      }
    }
  })

  await t.test('every screen keeps the look of the bar: greys, and one font',async () => {
    const page = await open('/')
    for (const path of screens) {
      await page.show(path)
      const odd = await page.evaluate(() => {
        // Older Safari gives no style for text in a closed fold. Open, that text is checked too.
        for (const fold of document.querySelectorAll('details')) fold.open = true
        // Only these reds, which mark a failed check, are not grey.
        const reds = ['rgb(147, 36, 32)','rgb(125, 31, 27)','rgb(200, 86, 79)','rgb(255, 232, 229)'], found = new Set
        for (const el of document.querySelectorAll('body, body *')) {
          const style = getComputedStyle(el)
          for (const name of ['color','backgroundColor','borderTopColor','borderLeftColor','fill','stroke']) {
            const [r,g,b,a] = style[name].match(/[\d.]+/g)?.map(Number) ?? []
            if (r!==undefined && a!==0 && !(r===g && g===b) && !reds.includes(style[name])) found.add(`${el.tagName}.${el.getAttribute('class')} ${name} ${style[name]}`)
          }
          if (!/^"?Jost|monospace/.test(style.fontFamily)) found.add(`${el.tagName}.${el.getAttribute('class')} ${style.fontFamily}`)
        }
        return [...found].slice(0,8)
      })
      assert.deepEqual(odd,[],path)
    }
  })

  await t.test('a conversation shows what the check found, and still does after a click',async () => {
    const page = await open(conversation), text = () => page.textContent('#check')
    assert.match(await text(),/No wrong number found\. [\d,]+ numbers compared with the log\./)
    await page.click('#check summary')
    await page.click('[data-ctl=turnbox]:not([aria-current])')
    assert.match(await text(),/No wrong number found/)
    assert.equal(await page.evaluate(() => document.querySelector('#check .what').open),true)
    assert.match(await text(),/Numbers on this page[^]*?[1-9]\d* compared0 wrong/)
    await page.show(wrong)
    assert.match(await text(),/wrong numbers found[^]*Turn 1 · AI call 1 · output[^]*?100601/)
    await page.show('/#costliest/conversations/all')
    assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll('.rows a')].map(el => el.textContent.includes('check failed')).slice(0,3)),[false,true,false])
    await page.show('/about')
    assert.match(await page.textContent('#found'),/1 failed a check/)
    assert.match(await page.textContent('#records'),/Conversations that failed a check \(1\)/)
    assert.deepEqual(page.errors,[])
  })

  await t.test('Back returns to the same rows and place on Costs',async () => {
    const page = await open('/#costliest/turns/all'), place = () => page.evaluate(() => [location.hash,document.querySelectorAll('.rows>li').length,Math.round(scrollY)])
    await page.click('a[data-ctl=more]')
    await page.locator('a[data-ctl=row]').nth(24).scrollIntoViewIfNeeded()
    const before = await place()
    assert.ok(before[1]>24 && before[2]>300,String(before))
    await page.locator('a[data-ctl=row]').nth(24).click()
    await page.waitForSelector('#check')
    await page.goBack()
    await page.waitForSelector('.rows')
    // A late font can move the page by a few pixels.
    const after = await place()
    assert.ok(after[0]===before[0] && after[1]===before[1] && Math.abs(after[2]-before[2])<=8,`${after}, not ${before}`)
  })

  await t.test('“Check these numbers” opens, closes with Escape and gives focus back',async () => {
    const page = await open(turn)
    await page.focus('button[data-ctl=check]')
    await page.keyboard.press('Enter')
    await page.waitForSelector('dialog[open]')
    assert.match(await page.textContent('dialog'),/The same call in the log, unchanged/)
    const [below,box] = await page.evaluate(() => ['#check','dialog'].map(where => document.querySelector(where).textContent.match(/[\d,]+ numbers? compared/)?.[0]))
    assert.equal(await page.locator('dialog [data-ctl=check]').count(),0)
    assert.ok(below && below===box,`${box}, but the page says ${below}`)
    await page.keyboard.press('Escape')
    assert.deepEqual(await page.evaluate(() => [!!document.querySelector('dialog[open]'),document.activeElement.dataset.ctl]),[false,'check'])
  })

  await t.test('How it works: only the tab is a link, not the page around it',async () => {
    const page = await open('/how-it-works')
    const hit = await page.evaluate(() => {
      const box = document.querySelector('h1').getBoundingClientRect()
      return document.elementFromPoint(box.left+box.width/2,box.top+box.height/2).tagName
    })
    assert.equal(hit,'H1')
    // A link to a field opens the folded raw log and shows that field.
    await page.click('main a[href^="#f-"]')
    assert.ok(await page.evaluate(() => { const box = document.querySelector(location.hash).getBoundingClientRect(); return box.height>0 && box.top>=0 && box.top<innerHeight }))
    await page.click('#tabs a')
    assert.equal(new URL(page.url()).pathname,'/how-it-works/claude')
  })

  // WebKit has no high contrast mode.
  await t.test('Windows high contrast keeps the bars and the chosen tab',{ skip:name==='webkit' },async () => {
    const page = await open(list,{ forcedColors:'active' })
    const color = selector => page.evaluate(s => getComputedStyle(document.querySelector(s)).backgroundColor,selector)
    assert.equal(await color('.rows .amount i'),'rgb(208, 208, 208)')
    await page.show(conversation)
    assert.equal(await color('.leg i'),'rgb(208, 208, 208)')
    assert.notEqual(await color('.appbar [aria-current]'),await color('.appbar nav a:not([aria-current])'))
    // The chosen page must also stand out from the bar itself.
    assert.notEqual(await color('.appbar [aria-current]'),await color('.appbar'))
  })
})
