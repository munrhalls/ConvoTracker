import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { once } from 'node:events'
import { chmodSync, closeSync, cpSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, rmSync, writeFileSync, writeSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { extname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parts } from '../../about-page.mjs'
import { dayName } from '../../costs.mjs'

// The real app as a real process, as a person on this system runs it: from a folder with a
// difficult name, with a home folder of its own. CI runs this on Windows, macOS and Linux.
// Each request has its own connection: the server closes an idle one while a slow shell blocks this test.
const request = (url,options) => fetch(url,{ ...options, headers:{ ...options?.headers, Connection:'close' } })
const win = process.platform === 'win32'
const source = fileURLToPath(new URL('../../',import.meta.url))
const fixture = name => readFileSync(new URL('../fixtures/'+name,import.meta.url),'utf8')

async function freePort() {
  const probe = createServer().listen(0,'127.0.0.1')
  await once(probe,'listening')
  const { port } = probe.address()
  probe.close()
  await once(probe,'close')
  return port
}

function computer(t) {
  const base = mkdtempSync(join(tmpdir(),'os-'))
  const home = join(base,'First Last'), app = join(base,"Żaneta O'Neil & co (1)")
  mkdirSync(app)
  for (const name of ['design','topbar.css','costs.css','claude-example.json','codex-example.json','research.json']) {
    cpSync(join(source,name),join(app,name),{ recursive:true, filter:path => extname(path) !== '.png' })
  }
  for (const name of readdirSync(source)) if (name.endsWith('.mjs')) cpSync(join(source,name),join(app,name))
  const env = { ...process.env, HOME:home, USERPROFILE:home }
  for (const name of ['CLAUDE_CONFIG_DIR','CODEX_HOME','NODE_TEST_CONTEXT']) delete env[name]
  // A deep project folder makes a log path longer than the old Windows limit of 260.
  const claude = join(home,'.claude','projects','-'+'deep-folder-'.repeat(18)), codex = join(home,'.codex','sessions','2026','12','01')
  // Windows cannot delete the folder of a running program, so stop it first.
  const stops = []
  t.after(async () => {
    for (const stop of stops) await stop()
    rmSync(base,{ recursive:true, maxRetries:3, retryDelay:100 })
  })
  return { stops, app, env, home, claude, codex }
}

async function start({ stops, app, env },port) {
  const child = spawn(process.execPath,['server.mjs',String(port)],{ cwd:app, env })
  let output = ''
  child.stderr.on('data',text => output += text)
  child.stdout.on('data',text => output += text)
  const closed = once(child,'close')
  const stop = async () => { child.kill(); await closed }
  stops.push(stop)
  await Promise.race([once(child.stdout,'data'),closed])
  const url = 'http://127.0.0.1:'+port
  assert.ok(output.includes(url),output)
  return { stop,
    // `fresh` reads the logs again instead of showing the reading of a moment ago.
    json:async path => {
      const response = await request(url+path)
      assert.equal(response.status,200,output)
      return response.json()
    },
    get:async path => (await request(url+path)).status }
}

const costs = app => app.json('/costs.json?fresh'), about = app => app.json('/about.json?fresh')

test('the app starts, reads both tools and follows a log that is still open',async t => {
  const pc = computer(t), port = await freePort()
  let app = await start(pc,port)

  // Neither tool installed, then only one of them.
  const none = await costs(app)
  assert.deepEqual([none.entries,none.skipped],[[],false])
  assert.deepEqual(none.folders,win ? { claude:'%USERPROFILE%\\.claude\\projects', codex:'%USERPROFILE%\\.codex\\sessions' } : { claude:'~/.claude/projects', codex:'~/.codex/sessions' })
  mkdirSync(pc.claude,{ recursive:true })
  const log = join(pc.claude,'stream.jsonl')
  assert.ok(log.length > 260)
  const lines = fixture('claude/stream.jsonl').trimEnd().split('\n').map(JSON.parse)
  writeFileSync(log,lines.map(r => JSON.stringify({ ...r, cwd:'C:\\work\\shop' })).join('\r\n')+'\r\n')
  let { entries } = await costs(app)
  assert.deepEqual([...new Set(entries.map(e => e.provider+' '+e.project))],['Claude Code shop'])
  assert.deepEqual((await about(app)).logs.map(l => [l.name,l.count,l.failed]),[['Claude Code',1,0]])

  mkdirSync(pc.codex,{ recursive:true })
  writeFileSync(join(pc.codex,'rollout-1.jsonl'),fixture('single.jsonl'))
  entries = (await costs(app)).entries
  assert.deepEqual([...new Set(entries.map(e => e.provider))].sort(),['Claude Code','Codex'])
  // The local day of a turn, wherever this computer is.
  assert.match(dayName(entries[0].turns[0].start),/^\d{4}-\d\d-\d\d$/)
  const { id, start:from } = entries[0], one = await app.json(`/conversations/${encodeURIComponent(id)}/${from}.json`)
  assert.deepEqual([one.entry.id,one.check.wrong,one.check.source],[id,[],true])

  // The tools keep their log open while they write.
  const open = openSync(log,'a')
  writeSync(open,'{"type":"user",\n')
  assert.deepEqual((await about(app)).logs.map(l => [l.name,l.failed]),[['Claude Code',1],['Codex',0]])
  closeSync(open)

  for (const path of ['/','/costs.mjs','/costs-page.mjs','/turn.mjs','/topbar.css','/costs.css','/evidence.css','/logo.svg','/jost.woff2','/how-it-works','/how-it-works/claude','/evidence','/evidence/claude','/research','/about','/conversations/x/1','/conversations/x/1/turns/1']) assert.equal(await app.get(path),200,path)

  const second = spawnSync(process.execPath,['server.mjs',String(port)],{ cwd:pc.app, env:pc.env, encoding:'utf8', timeout:20000 })
  assert.equal(second.status,1)
  assert.match(second.stderr,/^Port \d+ is not free\. If TokenCostLens is already running, open http/)
  assert.doesNotMatch(second.stderr,/node:events|Error:/)

  // Started again, it still knows the calls it saw: one that is gone from a log that is still here is named.
  await app.stop()
  writeFileSync(join(pc.codex,'rollout-1.jsonl'),fixture('single.jsonl').split('\n').filter(line => !line.includes('token_usage_record')).join('\n'))
  app = await start(pc,port)
  const found = await about(app)
  assert.deepEqual([found.history,found.missing.length+found.gone],[true,1])
})

test('one bad file or folder never hides the logs, and the page says what was not read',async t => {
  const pc = computer(t), port = await freePort()
  mkdirSync(pc.claude,{ recursive:true })
  writeFileSync(join(pc.claude,'stream.jsonl'),fixture('claude/stream.jsonl'))
  // Another program holds a log on Windows. Elsewhere, logs made with sudo belong to another user.
  const locks = win || process.getuid() !== 0, held = join(pc.home,'.claude','projects','held.jsonl'), locked = join(pc.home,'.claude','projects','locked')
  writeFileSync(held,'{}')
  if (win) {
    const holder = spawn('powershell',['-NoProfile','-Command',`$f = [IO.File]::Open('${held}','Open','Read','None'); 'held'; Start-Sleep 60`])
    const closed = once(holder,'close')
    pc.stops.push(async () => { holder.kill(); await closed })
    await once(holder.stdout,'data')
  } else if (locks) {
    chmodSync(held,0)
    mkdirSync(locked)
    chmodSync(locked,0)
    pc.stops.push(() => chmodSync(locked,0o700))
  }

  const app = await start(pc,port), list = await costs(app), found = await about(app)
  assert.deepEqual([list.entries.length,list.skipped],[1,Boolean(locks)])
  // The file, and elsewhere also the folder.
  if (locks) assert.match(parts(found).records,win ? /The log file could not be opened/ : /The log folder could not be opened[\s\S]*The log file could not be opened|The log file could not be opened[\s\S]*The log folder could not be opened/)
})
