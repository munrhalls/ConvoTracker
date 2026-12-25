import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { setTimeout as wait } from 'node:timers/promises'
import { server } from '../../server.mjs'
import { answer, own, screens, turn } from './made-logs.mjs'

// Playwright cannot open the real Safari. Its own driver can: DRIVER=safaridriver
// CAPABILITIES names the browser for another driver, as JSON.
// The logs are made up, and nothing is written to disk.
const driver = process.env.DRIVER
const capabilities = JSON.parse(process.env.CAPABILITIES ?? '{"browserName":"safari"}')

test('the installed browser',{ skip:!driver && 'DRIVER is not set' },async t => {
  const front = createServer((req,res) => {
    const made = answer(req.url.split('?')[0])
    if (made) return res.writeHead(200,{ 'Content-Type':'application/json' }).end(made)
    // The app answers only at its own address. This test uses a free port.
    req.headers.host = own
    req.headers.origin &&= req.headers.origin.replace(address,own)
    server.emit('request',req,res)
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
    await seen('.appbar')
    await gone('[role=status]')
    // The page shown before the app starts has a header and one line.
    await until('content on '+path,() => run('return document.body.innerText.length>400'))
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

  await t.test('Back returns to the same rows and place on Costs',async () => {
    await show('/#costliest/turns/all')
    await click('a[data-ctl=more]')
    const place = () => run(`return [location.hash,document.querySelectorAll('.rows>li').length,Math.round(scrollY)]`)
    await run(`document.querySelectorAll('a[data-ctl=row]')[24].scrollIntoView({ block:'center' })`)
    const before = await place()
    assert.ok(before[1]>24 && before[2]>300,String(before))
    await run(`document.querySelectorAll('a[data-ctl=row]')[24].click()`)
    await seen('#check')
    await send('POST',session+'/back',{})
    await seen('.rows')
    const after = await place()
    assert.ok(after[0]===before[0] && after[1]===before[1] && Math.abs(after[2]-before[2])<=8,`${after}, not ${before}`)
  })

  await t.test('“Check these numbers” opens and closes',async () => {
    await show(turn)
    await click('button[data-ctl=check]')
    await seen('dialog[open]')
    await click('button[data-ctl=checkclose]')
    await gone('dialog[open]')
  })

  await t.test('own dates apply',async () => {
    await show('/')
    await click('.pick summary')
    await run(`for (const [name,value] of arguments[0]) { const el = document.querySelector('[name='+name+']'); el.value = value; el.dispatchEvent(new Event('input',{ bubbles:true })); el.dispatchEvent(new Event('change',{ bubbles:true })) }`,[['from','2026-12-15'],['to','2026-12-16']])
    await click('button[data-ctl=range]')
    await until('the period',() => run(`return location.hash.endsWith('/2026-12-15..2026-12-16')`))
  })
})
