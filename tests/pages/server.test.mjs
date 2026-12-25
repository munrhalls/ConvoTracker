import { test } from 'node:test'
import assert from 'node:assert/strict'
import { request } from 'node:http'
import { once } from 'node:events'
import { server } from '../../server.mjs'
import { evidenceCodex } from '../../evidence-tests.mjs'

const page = await evidenceCodex()
const own = '127.0.0.1:4317'
async function open(t) {
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  t.after(()=>server.close())
  return async (path,{ method = 'GET', headers, send = '' } = {}) => {
    const call = request({ host:'127.0.0.1', port:server.address().port, path, method, agent:false, headers:{ Host:own, ...headers } })
    call.end(send)
    const [res] = await once(call,'response')
    let body = ''
    for await (const chunk of res.setEncoding('utf8')) body += chunk
    return { status:res.statusCode, type:res.headers['content-type'], location:res.headers.location, body }
  }
}

test('only this app, on this computer, can read the logs, and nothing can be sent to it',async t=>{
  const ask = await open(t)
  assert.equal((await ask('/usage.mjs')).status,404)
  for (const path of ['/costs.mjs','/about.json?x']) {
    assert.equal((await ask(path,{ headers:{ Host:'evil.example' } })).status,403)
    assert.equal((await ask(path,{ headers:{ Origin:'http://evil.example' } })).status,403)
    assert.equal((await ask(path,{ headers:{ Host:'localhost:4317', Origin:'http://localhost:9999' } })).status,403)
    assert.equal((await ask(path,{ headers:{ Host:'localhost.evil.example:4317' } })).status,403)
  }
  assert.equal((await ask('/costs.mjs')).status,200)
  // localhost is this computer too, but only as a page of its own.
  assert.equal((await ask('/costs.mjs',{ headers:{ Host:'localhost:4317' } })).status,200)
  assert.equal((await ask('/costs.mjs',{ headers:{ Host:'localhost:4317', Origin:'http://localhost:4317' } })).status,200)
  for (const path of ['/notes','/','/about.json']) assert.ok((await ask(path,{ method:'POST', headers:{ Origin:'http://'+own, 'Content-Type':'application/json' }, send:'{}' })).status>=400,path)
  for (const path of ['/data/notes.json','/claude.mjs','/../README.md','/entries','/notes','/research.json']) assert.equal((await ask(path)).status,404,path)
})

test('the address of the old screens leads to Costs',async t=>{
  const ask = await open(t), sent = await ask('/app')
  assert.deepEqual([sent.status,sent.location],[302,'/'])
})

test('every page is sent, with the bar and without a script in the page',async t=>{
  const ask = await open(t)
  for (const [path,current] of [['/','Costs'],['/how-it-works','How it works'],['/how-it-works/claude','How it works'],['/evidence','How it works'],['/evidence/claude','How it works'],['/research','Research'],['/about','About'],['/conversations/x/1'],['/conversations/x/1/turns/1']]) {
    const { status, body } = await ask(path)
    assert.equal(status,200,path)
    for (const name of ['Costs','How it works','Research','About']) assert.ok(body.includes('>'+name+'</a>'),path+' '+name)
    if (current) assert.equal(body.match(/<a[^>]*aria-current="page"[^>]*>([^<]*)</)?.[1],current,path)
    assert.doesNotMatch(body,/undefined|NaN|\/home\/|\son\w+="|<script(?! type="module" src="\/[a-z-]+\.mjs"><\/script>)/,path)
    // Every script and style that the page asks for is there.
    for (const [,to] of body.matchAll(/(?:src|<link[^>]* href)="(\/[^"]+)"/g)) assert.equal((await ask(to)).status,200,path+' asks for '+to)
    for (const [,to] of body.matchAll(/data-ctl="internal"[^>]* href="(\/[^"#]*)/g)) assert.equal((await ask(to)).status,200,path+' links to '+to)
    for (const a of body.match(/<a [^>]*>/g)) if (/href="\/|href="https/.test(a)) assert.match(a,/data-ctl="/,path+' '+a)
  }
})

test('the server sends the tested page and its styles, not the drawing frame',async t=>{
  const fetchPath = await open(t)
  const sent = await fetchPath('/evidence')
  assert.equal(sent.status,200)
  assert.equal(sent.body,page)
  const css = await fetchPath('/evidence.css')
  assert.match(css.type,/text\/css/)
  assert.doesNotMatch(css.body,/<|Drawing only/)
  // Every rule stays inside the page, so other screens keep their look.
  for (const [,selectors] of css.body.replace(/@media[^{]*\{/g,'').matchAll(/([^{}]+)\{[^}]*\}/g))
    for (const s of selectors.split(',')) assert.match(s.trim(),/^\.ev\b/)
})
