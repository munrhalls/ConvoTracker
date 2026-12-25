import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { once } from 'node:events'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { createServer as listen } from 'node:net'
import { arch, tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { appFiles, archive, pack } from '../../site/build.mjs'

// The start command as a person runs it: the script comes through a pipe into sh, from a website on this
// computer. Node comes from a stand-in for nodejs.org, so no test here needs the internet.
// REAL_NODE=1 also downloads the official Node, about 50 MB, as someone without Node does.
const works = ['linux','darwin'].includes(process.platform) && ['x64','arm64'].includes(arch()), skip = !works && 'this start command is for macOS and Linux'
const script = readFileSync(new URL('../../site/run.sh',import.meta.url),'utf8'), sha = data => createHash('sha256').update(data).digest('hex')
const version = script.match(/^NODE_VERSION=(.*)$/m)[1], sum = `NODE_SUM_${process.platform}_${arch()}`
const packed = works && archive()

async function website(t,app = packed) {
  const base = mkdtempSync(join(tmpdir(),'start-')), name = `node-${version}-${process.platform}-${arch()}`
  // A small “Node” that hands everything to the Node of this test.
  mkdirSync(join(base,name,'bin'),{ recursive:true })
  writeFileSync(join(base,name,'bin','node'),`#!/bin/sh\nexec '${process.execPath}' "$@"\n`,{ mode:0o755 })
  spawnSync('tar',['-czf',join(base,'node.tar.gz'),'-C',base,name])
  const node = readFileSync(join(base,'node.tar.gz'))
  const site = { app, node, sum:undefined, online:true, asked:[], script:script.replace(new RegExp(`^${sum}=.*$`,'m'),`${sum}=${sha(node)}`) }
  const server = createServer((req,res) => {
    site.asked.push(req.url)
    if (!site.online) return req.socket.destroy()
    const body = { '/tokencostlens.tar.gz':site.app, '/tokencostlens.tar.gz.sha256':(site.sum ?? sha(site.app))+'  tokencostlens.tar.gz\n', [`/dist/${version}/${name}.tar.gz`]:site.node }[req.url]
    res.writeHead(body ? 200 : 404).end(body)
  }).listen(0,'127.0.0.1')
  await once(server,'listening')
  site.url = 'http://127.0.0.1:'+server.address().port
  // A home folder with a difficult name, and only the programs that the script needs.
  site.home = join(base,"Żaneta O'Neil & co")
  site.bin = join(base,'bin')
  mkdirSync(site.home)
  mkdirSync(site.bin)
  site.tool = (name,text) => writeFileSync(join(site.bin,name),'#!/bin/sh\n'+text+'\n',{ mode:0o755 })
  for (const tool of ['sh','curl','tar','gzip','sha256sum','shasum','cut','cat','uname','mktemp','mkdir','mv','rm','sleep']) {
    const path = spawnSync('/bin/sh',['-c','command -v '+tool],{ encoding:'utf8' }).stdout.trim()
    // On a Mac, shasum is a script that needs its own place.
    if (path && tool==='shasum') site.tool(tool,`exec '${path}' "$@"`)
    else if (path) symlinkSync(path,join(site.bin,tool))
  }
  // A Mac opens pages with “open”. A test must not open a real one.
  if (process.platform==='darwin') site.tool('open',':')
  site.files = join(site.home,'.tokencostlens')
  const running = []
  t.after(async () => {
    for (const child of running) if (child.exitCode===null && child.signalCode===null) { const closed = once(child,'close'); process.kill(-child.pid); await closed }
    server.closeAllConnections()
    server.close()
    rmSync(base,{ recursive:true })
  })
  // Runs the command until the app answers, or until the script ends.
  site.start = async (port,{ text = site.script, env = {} } = {}) => {
    const child = spawn('/bin/sh',{ cwd:site.home, detached:true, stdio:['pipe','pipe','pipe'], env:{ PATH:site.bin, HOME:site.home, TOKENCOSTLENS_SITE:site.url, TOKENCOSTLENS_NODE_SITE:site.url+'/dist', TOKENCOSTLENS_PORT:String(port), ...env } })
    running.push(child)
    const result = { child, out:'', code:undefined }
    for (const stream of [child.stdout,child.stderr]) stream.setEncoding('utf8').on('data',data => { result.out += data })
    const closed = once(child,'close').then(([code]) => { result.code = code })
    child.stdin.end(text)
    while (result.code===undefined && !(result.url = result.out.match(/TokenCostLens {2}(http:\S+)/)?.[1])) await Promise.race([closed,wait(20)])
    result.stop = async () => { process.kill(-child.pid,'SIGINT'); await closed }
    return result
  }
  return site
}
async function freePort() {
  const probe = listen().listen(0,'127.0.0.1')
  await once(probe,'listening')
  const { port } = probe.address()
  probe.close()
  await once(probe,'close')
  return port
}
const page = async url => (await fetch(url,{ headers:{ Connection:'close' } })).text()

test('without Node: it downloads Node and the app, starts, and writes only to its own folder',{ skip },async t => {
  const site = await website(t), port = await freePort(), first = await site.start(port)
  assert.equal(first.url,'http://127.0.0.1:'+port,first.out)
  assert.match(await page(first.url),/<title>TokenCostLens<\/title>/)
  assert.match(first.out,/Downloading Node \(about 50 MB, only once\)[\s\S]*Stop: {4}Ctrl\+C\n {2}Remove: {2}rm -rf .*\.tokencostlens/)
  // Reading the logs writes the list of seen calls beside the app, never inside it.
  await fetch(first.url+'/costs.json')
  assert.deepEqual(readdirSync(site.home),['.tokencostlens'])
  assert.deepEqual(readdirSync(site.files).sort(),['app','data','node-'+version])
  assert.deepEqual([readdirSync(join(site.files,'data')),existsSync(join(site.files,'app','data'))],[['observed-calls.json'],false])
  // Ctrl+C stops all of it at once, also the part that waits to open the browser.
  const stopped = Date.now()
  await first.stop()
  assert.ok(Date.now()-stopped<3000,'something kept running')
  // The second start downloads nothing again.
  await assert.rejects(fetch(first.url))
  site.asked.length = 0
  const second = await site.start(port)
  assert.equal(second.url,first.url,second.out)
  assert.deepEqual(site.asked,['/tokencostlens.tar.gz.sha256'])
})

test('every page works from the archive alone',{ skip },async t => {
  const site = await website(t), { url } = await site.start(await freePort()), seen = new Set(), todo = ['/','/how-it-works','/how-it-works/claude','/evidence','/evidence/claude','/research','/about','/conversations/x/1','/conversations/x/1/turns/1','/about.json','/costs.json']
  while (todo.length) {
    const path = todo.pop()
    if (seen.has(path)) continue
    seen.add(path)
    const res = await fetch(url+path), text = await res.text()
    assert.equal(res.status,200,path)
    for (const [,to] of text.matchAll(/(?:src=|<link[^>]* href=|from |url\()["']?(?:\.)?(\/[\w./-]+\.(?:mjs|css|svg|woff2))/g)) todo.push(to)
  }
  assert.ok(seen.size>25,String(seen.size))
  assert.ok(packed.length<1e6,packed.length+' bytes')
})

test('an old Node is left alone and the official one is used. A good Node is used as it is',{ skip },async t => {
  const site = await website(t)
  site.tool('node','exit 1')
  const old = await site.start(await freePort())
  assert.ok(old.url,old.out)
  assert.ok(existsSync(join(site.files,'node-'+version)))
  const other = await website(t)
  other.tool('node',`exec '${process.execPath}' "$@"`)
  const good = await other.start(await freePort())
  assert.ok(good.url,good.out)
  assert.deepEqual(readdirSync(other.files).sort(),['app','data'])
  assert.ok(!other.asked.some(path => path.startsWith('/dist')))
})

test('started twice, it only opens the browser. A port of another program is left alone',{ skip },async t => {
  const site = await website(t), port = await freePort(), opened = join(site.home,'opened')
  site.tool(process.platform==='darwin' ? 'open' : 'xdg-open',`echo "$1" >> '${opened.replaceAll("'","'\\''")}'`)
  const env = { DISPLAY:':0' }, first = await site.start(port,{ env })
  const links = async n => { for (let i = 0; i<100; i++) { const list = existsSync(opened) ? readFileSync(opened,'utf8').trim().split('\n') : []; if (list.length>=n) return list; await wait(50) } assert.fail('the browser was not opened') }
  assert.deepEqual(await links(1),[first.url])
  const second = await site.start(port,{ env })
  assert.deepEqual([second.code,second.url],[0,undefined])
  assert.match(second.out,/TokenCostLens is already running: http:\/\/127\.0\.0\.1:\d+/)
  assert.deepEqual(await links(2),[first.url,first.url])
  // Another program: one that answers with its own page, and one that says nothing.
  const busy = createServer((req,res) => res.end('<title>Other</title>')).listen(0,'127.0.0.1')
  await once(busy,'listening')
  t.after(() => { busy.closeAllConnections(); busy.close() })
  const taken = busy.address().port, next = await site.start(taken)
  assert.ok(Number(new URL(next.url).port)>taken,next.out)
})

test('offline: the copy from last time starts, and without one it says what to do',{ skip },async t => {
  const site = await website(t), port = await freePort(), first = await site.start(port)
  await first.stop()
  site.online = false
  const again = await site.start(port)
  assert.equal(again.url,first.url,again.out)
  assert.match(again.out,/Starting the copy from last time/)
  const other = await website(t)
  other.online = false
  const none = await other.start(await freePort())
  assert.equal(none.code,1)
  assert.match(none.out,/could not be downloaded\. Check the internet connection/)
  assert.deepEqual(readdirSync(other.files),['data'])
})

test('a wrong checksum stops it, and what was there before stays',{ skip },async t => {
  const site = await website(t), port = await freePort(), first = await site.start(port), before = readFileSync(join(site.files,'app','.sum'),'utf8')
  await first.stop()
  site.sum = 'f'.repeat(64)
  const changed = await site.start(port)
  assert.deepEqual([changed.code,changed.url],[1,undefined])
  assert.match(changed.out,/SHA-256 differs/)
  assert.equal(readFileSync(join(site.files,'app','.sum'),'utf8'),before)
  assert.deepEqual(readdirSync(site.files).sort(),['app','data','node-'+version])
  // Another Node than the one the script names.
  const other = await website(t)
  other.node = Buffer.concat([other.node,Buffer.from('x')])
  const node = await other.start(await freePort())
  assert.deepEqual([node.code,readdirSync(other.files)],[1,['data']])
  assert.match(node.out,/not the official file/)
})

test('an update replaces the app and keeps its data',{ skip },async t => {
  const site = await website(t), port = await freePort(), first = await site.start(port)
  await fetch(first.url+'/costs.json')
  await first.stop()
  const kept = join(site.files,'data','observed-calls.json'), old = '[{"provider":"Codex","trace":"t","id":"r"}]'
  writeFileSync(kept,old)
  // The same app with one more file.
  site.app = pack([...appFiles(),['new-file',Buffer.alloc(0)]])
  const second = await site.start(port)
  assert.ok(second.url,second.out)
  assert.ok(existsSync(join(site.files,'app','new-file')))
  const about = await (await fetch(second.url+'/about.json')).json()
  assert.equal(about.gone,1,'the call that an earlier version saw is still known')
  assert.ok(readFileSync(kept,'utf8').includes('"trace":"t"'))
})

test('half a download of the script does nothing, and a missing program is named',{ skip },async t => {
  const site = await website(t)
  for (const part of [.3,.6,.9]) await site.start(1,{ text:site.script.slice(0,Math.floor(site.script.length*part)) })
  await site.start(1,{ text:site.script.replace(/main\n$/,'') })
  assert.deepEqual([readdirSync(site.home),site.asked],[[],[]])
  rmSync(join(site.bin,'gzip'))
  const result = await site.start(await freePort())
  assert.equal(result.code,1)
  assert.match(result.out,/This needs the program gzip/)
})

test('the official Node, downloaded for real',{ skip:skip || !process.env.REAL_NODE && 'REAL_NODE is not set' },async t => {
  const site = await website(t), began = Date.now()
  const { url, out } = await site.start(await freePort(),{ text:script, env:{ TOKENCOSTLENS_NODE_SITE:'https://nodejs.org/dist' } })
  assert.ok(url,out)
  assert.match(await page(url),/<title>TokenCostLens<\/title>/)
  assert.equal(spawnSync(join(site.files,'node-'+version,'bin','node'),['--version'],{ encoding:'utf8' }).stdout.trim(),version)
  t.diagnostic(`${Date.now()-began} ms`)
})
