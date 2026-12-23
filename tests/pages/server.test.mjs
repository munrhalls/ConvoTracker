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
    return { status:res.statusCode, type:res.headers['content-type'], body }
  }
}

test('only this app, on this computer, can read the logs or save a note',async t=>{
  const ask = await open(t)
  const json = { 'Content-Type':'application/json' }, save = headers => ask('/notes',{ method:'POST', headers, send:'{"key":"bad key","text":"x"}' })
  assert.equal((await ask('/usage.mjs')).status,200)
  assert.equal((await ask('/usage.mjs',{ headers:{ Host:'evil.example' } })).status,403)
  assert.equal((await ask('/usage.mjs',{ headers:{ Origin:'http://evil.example' } })).status,403)
  // localhost is this computer too, but only as a page of its own.
  assert.equal((await ask('/usage.mjs',{ headers:{ Host:'localhost:4317' } })).status,200)
  assert.equal((await ask('/usage.mjs',{ headers:{ Host:'localhost:4317', Origin:'http://localhost:4317' } })).status,200)
  assert.equal((await ask('/usage.mjs',{ headers:{ Host:'localhost:4317', Origin:'http://localhost:9999' } })).status,403)
  assert.equal((await ask('/usage.mjs',{ headers:{ Host:'localhost.evil.example:4317' } })).status,403)
  assert.equal((await save(json)).status,403)
  assert.equal((await save({ ...json, Origin:'http://evil.example' })).status,403)
  assert.equal((await save({ Origin:'http://'+own })).status,403)
  // Allowed, then refused for its key: nothing is written.
  assert.equal((await save({ ...json, Origin:'http://'+own })).status,400)
  for (const path of ['/data/notes.json','/claude.mjs','/../README.md']) assert.equal((await ask(path)).status,404)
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
