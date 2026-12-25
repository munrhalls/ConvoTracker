import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { setTimeout as wait } from 'node:timers/promises'
import { server } from '../../server.mjs'
import { answer, at, day, own, screens } from './made-logs.mjs'

// Playwright cannot open the real Safari. Its own driver can: DRIVER=safaridriver
// CAPABILITIES names the browser for another driver, as JSON.
// The logs are made up, and nothing is written to disk.
const driver = process.env.DRIVER
const capabilities = JSON.parse(process.env.CAPABILITIES ?? '{"browserName":"safari"}')

test('the installed browser',{ skip:!driver && 'DRIVER is not set' },async t => {
  const saved = []
  const front = createServer(async (req,res) => {
    const made = answer(req.url.split('?')[0])
    if (made) return res.writeHead(200,{ 'Content-Type':'application/json' }).end(made)
    if (req.url!=='/notes') {
      // The app answers only at its own address. This test uses a free port.
      req.headers.host = own
      req.headers.origin &&= req.headers.origin.replace(address,own)
      return server.emit('request',req,res)
    }
    let body = ''
    for await (const chunk of req) body += chunk
    saved.push(JSON.parse(body).text)
    res.writeHead(204).end()
  }).listen(0,'127.0.0.1')
  await once(front,'listening')
  const address = '127.0.0.1:'+front.address().port
  const child = spawn(driver,['--port=4445'],{ stdio:'ignore' })
  let session
  async function send(method,path,body) {
    const res = await fetch('http://127.0.0.1:4445'+path,{ method, signal:AbortSignal.timeout(40000), ...body && { headers:{ 'Content-Type':'application/json' }, body:JSON.stringify(body) } })
    const { value } = await res.json()
    if (!res.ok) throw new Error(value.error+': '+value.message)
    return value
  }
  t.after(async () => {
    if (session) await send('DELETE',session).catch(() => {})
    child.kill()
    front.closeAllConnections()
    front.close()
  })
  const until = async (what,check) => {
    for (let i = 0; i<100; i++) {
      if (await check()) return
      await wait(100)
    }
    assert.fail('waited too long for '+what)
  }
  await until('the driver',() => fetch('http://127.0.0.1:4445/status').then(res => res.ok,() => false))
  const opened = await send('POST','/session',{ capabilities:{ alwaysMatch:capabilities } })
  session = '/session/'+opened.sessionId
  t.diagnostic(opened.capabilities.browserName+' '+opened.capabilities.browserVersion)

  const run = (script,...args) => send('POST',session+'/execute/sync',{ script, args })
  const click = async selector => {
    const found = await send('POST',session+'/element',{ using:'css selector', value:selector })
    await send('POST',session+'/element/'+Object.values(found)[0]+'/click',{})
  }
  const seen = selector => until(selector,() => run('return !!document.querySelector(arguments[0])',selector))
  const gone = selector => until('no '+selector,() => run('return !document.querySelector(arguments[0])',selector))
  const show = async path => {
    await send('POST',session+'/url',{ url:'about:blank' })
    await send('POST',session+'/url',{ url:'http://'+address+path })
    await seen('.top .tabs, .appbar')
    await gone('[role=status]')
    // The page shown before the app starts has a header and one line. Summaries can be that short
    // too, when its period is empty, but only the running app draws it.
    await until('content on '+path,() => run('return document.body.innerText.length>400 || !!document.querySelector(".sm-page")'))
  }
  const size = async width => {
    await send('POST',session+'/window/rect',{ width, height:800 })
    const inner = await run('return innerWidth')
    if (inner!==width) await send('POST',session+'/window/rect',{ width:2*width-inner, height:800 })
    assert.equal(await run('return innerWidth'),width)
  }

  await t.test('every screen has content and fits',async () => {
    for (const width of [960,1280]) {
      await size(width)
      for (const path of screens) {
        await show(path)
        const wide = await run(`return [document.documentElement,...document.querySelectorAll('body *:not(.scroll)')]
          .filter(el => (el===document.documentElement || /auto|scroll/.test(getComputedStyle(el).overflowX)) && el.scrollWidth>el.clientWidth+1).map(el => el.tagName+'.'+el.className)`)
        assert.deepEqual(wide,[],`${path} at ${width}px`)
      }
    }
  })

  await t.test('Back returns to the same place on Day',async () => {
    await show(day)
    await click('[data-action=expand]')
    await click('[data-action=moreTurns]')
    await click('.tr[data-value="18"]')
    await seen('.pager')
    await send('POST',session+'/back',{})
    await seen('.col')
    const top = await run(`return document.querySelector('.col').scrollTop`)
    assert.ok(top>300,'scrolled to '+top)
  })

  await t.test('a proof opens and closes',async () => {
    await show(day)
    await click('[data-action=expand]')
    await click('[data-action=inspect]')
    await seen('dialog[open]')
    await run(`document.querySelector('dialog').close()`)
    await gone('dialog[open]')
  })

  await t.test('a note is saved',async () => {
    await show(day)
    await click('[data-action=expand]')
    await run(`const el = document.querySelector('.done textarea'); el.focus(); el.value = 'done'; el.dispatchEvent(new Event('input',{ bubbles:true })); el.blur()`)
    await until('the note',() => saved.length)
    assert.deepEqual(saved,['done'])
  })

  await t.test('a custom range applies',async () => {
    await show('/app#summaries')
    await click('.sm-cu')
    await run(`for (const [id,value] of arguments[0]) { const el = document.querySelector('#sm-'+id); el.value = value; el.dispatchEvent(new Event('input',{ bubbles:true })); el.dispatchEvent(new Event('change',{ bubbles:true })) }`,
      [['fd','2026-12-16'],['ft','08:00'],['td','2026-12-16'],['tt','14:00']])
    await click('.sm-go')
    assert.equal(await run('return location.hash'),`#summaries/${at(16,8)}-${at(16,14)+1}`)
  })
})
