import { test } from 'node:test'
import assert from 'node:assert/strict'
import { request } from 'node:http'
import { once } from 'node:events'
import { server } from '../../server.mjs'
import { at, conversation, day, many, own, range, screens, snapshot, wrong } from './made-logs.mjs'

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
    page.saved = []
    page.errors = []
    page.on('pageerror',error => page.errors.push(error.message))
    page.on('console',message => { if (message.type()==='error') page.errors.push(message.text()) })
    await context.route('**/*',async route => {
      const url = new URL(route.request().url())
      if (url.host!==own) return route.abort()
      if (url.pathname==='/favicon.ico') return route.fulfill({ status:204 })
      if (url.pathname==='/entries') return route.fulfill({ contentType:'application/json', body:snapshot })
      if (url.pathname==='/notes') {
        page.saved.push(route.request().postDataJSON().text)
        return route.fulfill({ status:204 })
      }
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
      await page.waitForSelector('.top .tabs, .appbar')
      await page.waitForSelector('[role=status]',{ state:'detached' })
    }
    await page.show(path)
    return page
  }

  await t.test('every screen fits from 960px up, without errors',async () => {
    const page = await open(day)
    for (const width of [960,1024,1280,1920]) {
      await page.setViewportSize({ width, height:720 })
      for (const path of screens) {
        await page.show(path)
        if (path===day) await page.click('[data-action=expand]')
        if (path===range) await page.click('.sm-cu')
        // A turn's chart is meant to scroll sideways.
        const wide = await page.evaluate(() => [document.documentElement,...document.querySelectorAll('body *:not(.scroll)')]
          .filter(el => (el===document.documentElement || /auto|scroll/.test(getComputedStyle(el).overflowX)) && el.scrollWidth>el.clientWidth+1).map(el => el.tagName+'.'+el.className))
        assert.deepEqual([wide,page.errors],[[],[]],`${path} at ${width}px`)
      }
    }
  })

  await t.test('the black bar stays on top of every screen and covers nothing',async () => {
    const page = await open(day)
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
    const page = await open(day)
    for (const path of screens) {
      await page.show(path)
      if (path===day) await page.click('[data-action=expand]')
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
    await page.click('[data-open=turn]')
    assert.match(await text(),/No wrong number found/)
    assert.equal(await page.evaluate(() => document.querySelector('#check .what').open),true)
    assert.match(await text(),/Numbers on this page[^]*?[1-9]\d* compared0 wrong/)
    await page.show(wrong)
    assert.match(await text(),/wrong numbers found[^]*Turn 1 · AI call 1 · output[^]*?100601/)
    await page.show(range)
    assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll('a.cv')].map(el => el.textContent.includes('⚠ check failed'))),[false,true])
    assert.deepEqual(page.errors,[])
  })

  await t.test('Back returns to the same place on Day',async () => {
    const page = await open(day), top = () => page.evaluate(() => document.querySelector('.col').scrollTop)
    await page.click('[data-action=expand]')
    await page.click('[data-action=moreTurns]')
    await page.click('.tr[data-value="18"]')
    await page.waitForSelector('.pager')
    await page.goBack()
    await page.waitForSelector('.col')
    assert.ok(await top()>300,'scrolled to '+await top())
  })

  await t.test('Back returns to the same rows and place on Summaries',async () => {
    const page = await open(many), place = () => page.evaluate(() => [document.querySelectorAll('a.cv').length,Math.round(document.querySelector('.col').scrollTop)])
    await page.click('[data-action=moreRows]')
    await page.locator('a.cv').nth(24).scrollIntoViewIfNeeded()
    const [rows,top] = await place()
    assert.ok(rows===30 && top>300,`${rows} rows, scrolled to ${top}`)
    await page.locator('a.cv').nth(24).click()
    await page.waitForSelector('#check')
    await page.goBack()
    await page.waitForSelector('a.cv')
    // A late font can move the page by a few pixels.
    const back = async () => { const [n,y] = await place(); assert.ok(n===rows && Math.abs(y-top)<=8,`${n} rows at ${y}, not ${rows} at ${top}`) }
    await back()
    // Opening the dates keeps the place. Another period starts at the top with ten rows.
    await page.click('.sm-cu')
    await back()
    await page.click('[data-value="Last 6 months"]')
    assert.deepEqual(await place(),[10,0])
    await page.goBack()
    await back()
  })

  await t.test('a note grows with its text and is saved however you leave it',async () => {
    const page = await open('/#about'), note = '.dn textarea'
    await page.click('[data-action=checkOwn]')
    await page.fill('.done textarea','1\n2\n3\n4')
    const [shown,text] = await page.evaluate(() => { const el = document.querySelector('.done textarea'); return [el.clientHeight,el.scrollHeight] })
    assert.ok(shown>60 && shown>=text,`${shown} of ${text}px`)
    await page.fill(note,'button')
    await page.click('[data-action=summary]')
    await page.goBack()
    await page.fill(note,'back')
    await page.goBack()
    await page.waitForSelector('.about-page')
    assert.deepEqual(page.saved,['1\n2\n3\n4','button','back'])
  })

  await t.test('calendar and proof open, close with Escape and give focus back',async () => {
    const page = await open(day), focus = () => page.evaluate(() => document.activeElement.dataset.action)
    await page.click('.cal')
    await page.keyboard.press('Escape')
    assert.deepEqual([await page.locator('.calpop').count(),await focus()],[0,'cal'])
    await page.click('[data-action=expand]')
    await page.focus('[data-action=inspect]')
    await page.keyboard.press('Enter')
    await page.waitForSelector('dialog[open]')
    await page.keyboard.press('Escape')
    assert.deepEqual([await page.locator('dialog[open]').count(),await focus()],[0,'inspect'])
  })

  await t.test('a custom range shows whole dates and times, and applies',async () => {
    const page = await open('/#summaries')
    await page.click('.sm-cu')
    const cut = await page.evaluate(() => [...document.querySelectorAll('.sm-f input')].filter(input => {
      const free = input.cloneNode()
      free.style.cssText = 'position:absolute;width:auto;flex:none'
      input.after(free)
      const needed = free.offsetWidth
      free.remove()
      return input.offsetWidth<needed-1 || input.getBoundingClientRect().right>input.parentElement.getBoundingClientRect().right
    }).map(input => input.id))
    assert.deepEqual(cut,[])
    for (const [id,value] of [['fd','2026-12-16'],['ft','08:00'],['td','2026-12-16'],['tt','14:00']]) await page.fill('#sm-'+id,value)
    await page.click('.sm-go')
    assert.equal(new URL(page.url()).hash,`#summaries/${at(16,8)}-${at(16,14)+1}`)
    // The chosen button is white on black.
    assert.deepEqual(await page.evaluate(() => { const { color, backgroundColor } = getComputedStyle(document.querySelector('.sm-cu')); return [color,backgroundColor] }),['rgb(255, 255, 255)','rgb(0, 0, 0)'])
  })

  await t.test('How it works: only the tab is a link, not the page around it',async () => {
    const page = await open('/how-it-works')
    const hit = await page.evaluate(() => {
      const box = document.querySelector('h1').getBoundingClientRect()
      return document.elementFromPoint(box.left+box.width/2,box.top+box.height/2).tagName
    })
    assert.equal(hit,'H1')
    // A link to a field opens the folded raw log and shows that field.
    await page.click('main.wide a[href^="#f-"]')
    assert.ok(await page.evaluate(() => { const box = document.querySelector(location.hash).getBoundingClientRect(); return box.height>0 && box.top>=0 && box.top<innerHeight }))
    await page.click('#tabs a')
    assert.equal(new URL(page.url()).pathname,'/how-it-works/claude')
  })

  // WebKit has no high contrast mode.
  await t.test('Windows high contrast keeps the bars and the chosen tab',{ skip:name==='webkit' },async () => {
    const page = await open(day,{ forcedColors:'active' })
    const color = selector => page.evaluate(s => getComputedStyle(document.querySelector(s)).backgroundColor,selector)
    assert.equal(await color('.cv .rk-b i'),'rgb(140, 140, 140)')
    assert.notEqual(await color('.tabs .on'),await color('.tabs button:not(.on)'))
    await page.show(conversation)
    assert.equal(await color('.leg i'),'rgb(208, 208, 208)')
    assert.notEqual(await color('.appbar [aria-current]'),await color('.appbar nav a:not([aria-current])'))
    // The chosen page must also stand out from the bar itself.
    assert.notEqual(await color('.appbar [aria-current]'),await color('.appbar'))
  })
})
