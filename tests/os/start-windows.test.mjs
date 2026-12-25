import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { once } from 'node:events'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { createServer as listen } from 'node:net'
import { arch, tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { appFiles, archive, pack } from '../../site/build.mjs'

// The Windows start command as a person runs it: irm … | iex in Windows PowerShell 5.1, which every Windows has,
// and in PowerShell 7. The website and the stand-in for nodejs.org run on this computer.
const windows = process.platform==='win32', skip = !windows && 'this start command is for Windows'
const script = readFileSync(new URL('../../site/run.ps1',import.meta.url),'utf8'), sha = data => createHash('sha256').update(data).digest('hex')
const version = script.match(/\$nodeVersion = '(.*)'/)[1], name = `node-${version}-win-${arch()}`
const root = process.env.SystemRoot, five = windows && join(root,'System32','WindowsPowerShell','v1.0','powershell.exe')

test('the script has only plain letters, never closes the window, and names the official files',() => {
  assert.doesNotMatch(script,/[^\x00-\x7F]/)
  assert.doesNotMatch(script.replace(/#.*/g,''),/\bexit\b/i)
  assert.equal(script.match(/'[0-9a-f]{64}'/g).length,2)
})

let packed, node
if (windows) {
  // “Node” in a zip like the official one: the Node of this test.
  const folder = mkdtempSync(join(tmpdir(),'start-node-'))
  mkdirSync(join(folder,name))
  copyFileSync(process.execPath,join(folder,name,'node.exe'))
  const { status, stderr } = spawnSync(join(root,'System32','tar.exe'),['-a','-cf','node.zip',name],{ cwd:folder, encoding:'utf8' })
  assert.equal(status,0,stderr)
  node = readFileSync(join(folder,'node.zip'))
  rmSync(folder,{ recursive:true })
  packed = archive()
}

async function website(t,real = false) {
  const base = mkdtempSync(join(tmpdir(),'start-')), home = join(base,"Zaneta O'Neil & co")
  mkdirSync(home)
  const site = { app:packed, node, online:true, asked:[], home, files:join(home,'.tokencostlens'), opened:join(home,'opened.txt') }
  const text = script.replace(/(x64|arm64) = '[0-9a-f]{64}'/g,(all,cpu) => cpu===arch() && !real ? `${cpu} = '${sha(node)}'` : all)
    // Writes the address down instead of opening a browser.
    .replace('Start-Process $url','Add-Content -LiteralPath $env:OPENED -Value $url')
  assert.ok(text.includes('$env:OPENED'))
  const server = createServer((req,res) => {
    site.asked.push(req.url)
    if (req.url==='/run.ps1') site.fetched = Date.now()
    if (!site.online && req.url!=='/run.ps1') return req.socket.destroy()
    const body = { '/run.ps1':text, '/tokencostlens.tar.gz':site.app, '/tokencostlens.tar.gz.sha256':(site.sum ?? sha(site.app))+'  tokencostlens.tar.gz\n', [`/dist/${version}/${name}.zip`]:site.node }[req.url]
    res.writeHead(body ? 200 : 404,{ 'Content-Type':site.type ?? 'application/octet-stream' }).end(body)
  }).listen(0,'127.0.0.1')
  await once(server,'listening')
  site.url = 'http://127.0.0.1:'+server.address().port
  const running = []
  t.after(async () => {
    for (const run of running) await run.stop()
    server.closeAllConnections()
    server.close()
    rmSync(base,{ recursive:true, maxRetries:20, retryDelay:250 })
  })
  site.start = async (port,{ shell = five, path = join(root,'System32') } = {}) => {
    const env = { SystemRoot:root, PATH:path, PATHEXT:process.env.PATHEXT, TEMP:process.env.TEMP, TMP:process.env.TMP, PROCESSOR_ARCHITECTURE:process.env.PROCESSOR_ARCHITECTURE, USERPROFILE:home, OPENED:site.opened, TOKENCOSTLENS_SITE:site.url, TOKENCOSTLENS_NODE_SITE:real ? 'https://nodejs.org/dist' : site.url+'/dist', TOKENCOSTLENS_PORT:String(port) }
    const child = spawn(shell,['-NoProfile','-NonInteractive','-Command',`irm ${site.url}/run.ps1 | iex; 'the window stays open'`],{ cwd:home, env }), closed = once(child,'close'), result = { out:'', done:false }
    for (const stream of [child.stdout,child.stderr]) stream.setEncoding('utf8').on('data',data => { result.out += data })
    closed.then(() => { result.done = true })
    // Ctrl+C cannot be sent to one process from here, so the whole tree is stopped by its number.
    result.stop = async () => { if (!result.done) spawnSync(join(root,'System32','taskkill.exe'),['/pid',String(child.pid),'/t','/f']); await closed }
    running.push(result)
    const began = Date.now()
    while (!result.done && !(result.url = result.out.match(/TokenCostLens {2}(http:\S+)/)?.[1])) await Promise.race([closed,wait(50)])
    // PowerShell itself can start slowly on a busy computer, so the script has its own time.
    t.diagnostic(`PowerShell needed ${site.fetched-began} ms, then the script ${Date.now()-site.fetched} ms${result.url ? '' : ' and ended'}`)
    return result
  }
  return site
}
// Below the ports that Windows hands out by itself, because a start can take a minute here.
let next = 20000+Math.floor(Math.random()*20000)
async function freePort() {
  for (;;) {
    const port = next += 20, probe = listen().listen(port,'127.0.0.1')
    try { await once(probe,'listening') } catch { continue }
    probe.close()
    await once(probe,'close')
    return port
  }
}
async function links(site,n) {
  for (let i = 0; i<200; i++) {
    const list = existsSync(site.opened) ? readFileSync(site.opened,'utf8').trim().split(/\r?\n/) : []
    if (list.length>=n) return list
    await wait(50)
  }
  assert.fail('the browser was not opened')
}

// At the same time, because Windows starts slowly. Each has its own website, folder and port.
describe('the start command on Windows',{ skip, concurrency:true },() => {
  test('Windows without Node: it downloads Node and the app, starts, and opens the browser',async t => {
    const site = await website(t), port = await freePort(), first = await site.start(port)
    assert.equal(first.url,'http://127.0.0.1:'+port,first.out)
    assert.match(await (await fetch(first.url)).text(),/<title>TokenCostLens<\/title>/)
    await fetch(first.url+'/costs.json')
    assert.deepEqual(await links(site,1),[first.url])
    assert.deepEqual(readdirSync(site.files).sort(),['app','data','node-'+version])
    assert.deepEqual([readdirSync(join(site.files,'data')),existsSync(join(site.files,'app','data'))],[['observed-calls.json'],false])
    // Started twice: only opens the browser, and the window stays.
    const twice = await site.start(port)
    assert.match(twice.out,/TokenCostLens is already running: http:\/\/127\.0\.0\.1:\d+[\s\S]*the window stays open/)
    assert.deepEqual(await links(site,2),[first.url,first.url])
    await first.stop()
    // The next start downloads nothing again. Then offline.
    site.asked.length = 0
    const second = await site.start(port)
    assert.equal(second.url,first.url,second.out)
    assert.deepEqual(site.asked,['/run.ps1','/tokencostlens.tar.gz.sha256'])
    await second.stop()
    site.online = false
    const off = await site.start(port)
    assert.equal(off.url,first.url,off.out)
    assert.match(off.out,/Starting the copy from last time/)
    await off.stop()
    // An update replaces the app and keeps its data.
    site.online = true
    site.app = pack([...appFiles(),['new-file',Buffer.alloc(0)]])
    const update = await site.start(port)
    assert.ok(update.url,update.out)
    assert.ok(existsSync(join(site.files,'app','new-file')))
    assert.deepEqual(readdirSync(join(site.files,'data')),['observed-calls.json'])
  })

  test('Windows: a good Node is used as it is, also from PowerShell 7 and with another content type',async t => {
    const site = await website(t), good = join(process.execPath,'..')+';'+join(root,'System32')
    site.type = 'text/plain'
    const first = await site.start(await freePort(),{ path:good })
    assert.ok(first.url,first.out)
    assert.deepEqual(readdirSync(site.files).sort(),['app','data'])
    await first.stop()
    const seven = spawnSync('where.exe',['pwsh.exe'],{ encoding:'utf8' }).stdout.split(/\r?\n/)[0]
    if (!seven) return t.diagnostic('PowerShell 7 is not installed here')
    const other = await site.start(await freePort(),{ path:good, shell:seven })
    assert.ok(other.url,other.out)
  })

  test('Windows: a wrong checksum or no connection stops it, says why, and leaves the window open',async t => {
    const site = await website(t)
    site.sum = 'f'.repeat(64)
    const changed = await site.start(await freePort())
    assert.equal(changed.url,undefined)
    assert.match(changed.out,/SHA-256 differs[\s\S]*the window stays open/)
    assert.deepEqual(readdirSync(site.files).sort(),['data','node-'+version])
    const other = await website(t)
    other.online = false
    const none = await other.start(await freePort())
    assert.match(none.out.replace(/\s+/g,' '),/Node could not be downloaded.*Check the internet connection.*the window stays open/)
    assert.deepEqual(readdirSync(other.files),['data'])
  })

  test('Windows: a port of another program is left alone',async t => {
    const site = await website(t), busy = createServer((req,res) => res.end('<title>Other</title>')).listen(0,'127.0.0.1')
    await once(busy,'listening')
    t.after(() => { busy.closeAllConnections(); busy.close() })
    const taken = busy.address().port, other = await site.start(taken)
    assert.ok(Number(new URL(other.url).port)>taken,other.out)
  })

  test('Windows: the official Node, downloaded for real',{ skip:!process.env.REAL_NODE && 'REAL_NODE is not set' },async t => {
    const site = await website(t,true), began = Date.now(), { url, out } = await site.start(await freePort())
    assert.ok(url,out)
    assert.match(await (await fetch(url)).text(),/<title>TokenCostLens<\/title>/)
    assert.equal(spawnSync(join(site.files,'node-'+version,'node.exe'),['--version'],{ encoding:'utf8' }).stdout.trim(),version)
    t.diagnostic(`${Date.now()-began} ms`)
  })
})
