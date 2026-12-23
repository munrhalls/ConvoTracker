import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { once } from 'node:events'
import { chmodSync, closeSync, cpSync, existsSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, rmSync, writeFileSync, writeSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { extname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { entriesFor } from '../../usage.mjs'
import { mount } from '../pages/stub.mjs'

// The real app as a real process, as a person on this system runs it: from a folder with a
// difficult name, with a home folder of its own. CI runs this on Windows, macOS and Linux.
// The stand-in page replaces fetch. Each request has its own connection: the server closes
// an idle one while a slow shell blocks this test.
const { fetch } = globalThis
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
  for (const name of ['design','index.html','topbar.css','claude-example.json']) {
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
  return { stops, app, env, home, claude, codex, data:join(app,'data') }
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
    scan:async () => {
      const response = await request(url+'/entries')
      assert.equal(response.status,200,output)
      return response.json()
    },
    get:async path => (await request(url+path)).status,
    save:async (key,text) => (await request(url+'/notes',{ method:'POST', headers:{ Origin:url, 'Content-Type':'application/json' }, body:JSON.stringify({ key, text }) })).status }
}

test('the app starts, reads both tools, keeps notes and follows a log that is still open',async t => {
  const pc = computer(t), port = await freePort()
  let app = await start(pc,port)

  // Neither tool installed, then only one of them.
  assert.deepEqual((await app.scan()).entries,[])
  mkdirSync(pc.claude,{ recursive:true })
  const log = join(pc.claude,'stream.jsonl')
  assert.ok(log.length > 260)
  const lines = fixture('claude/stream.jsonl').trimEnd().split('\n').map(JSON.parse)
  writeFileSync(log,lines.map(r => JSON.stringify({ ...r, cwd:'C:\\work\\shop' })).join('\r\n')+'\r\n')
  let scan = await app.scan()
  assert.deepEqual([...new Set(scan.entries.map(e => e.provider+' '+e.project))],['Claude Code shop'])
  assert.deepEqual(scan.readFindings.filter(f => /json|line/.test(f.rule)),[])

  mkdirSync(pc.codex,{ recursive:true })
  writeFileSync(join(pc.codex,'rollout-1.jsonl'),fixture('single.jsonl'))
  scan = await app.scan()
  assert.deepEqual([...new Set(scan.entries.map(e => e.provider))].sort(),['Claude Code','Codex'])

  // The tools keep their log open while they write.
  const open = openSync(log,'a')
  for (let i = 1; i < 4; i++) {
    writeSync(open,'{"type":"user",\n')
    assert.equal((await app.scan()).readFindings.filter(f => f.rule === 'invalid-json').length,i)
  }
  closeSync(open)

  for (const path of ['/','/app.mjs','/topbar.css','/01-day.css','/evidence.css','/logo.svg','/jost.woff2','/how-it-works','/how-it-works/claude','/evidence','/evidence/claude','/conversations/x/1']) assert.equal(await app.get(path),200,path)

  for (const text of ['first','Done ✓ żółć']) assert.equal(await app.save('2026-12-01',text),204)
  const second = spawnSync(process.execPath,['server.mjs',String(port)],{ cwd:pc.app, env:pc.env, encoding:'utf8', timeout:20000 })
  assert.equal(second.status,1)
  assert.match(second.stderr,/^Port \d+ is not free\. If TokenCostLens is already running, open http/)
  assert.doesNotMatch(second.stderr,/node:events|Error:/)

  await app.stop()
  app = await start(pc,port)
  assert.equal((await app.scan()).notes['2026-12-01'],'Done ✓ żółć')
})

test('the status line commands on the page work when pasted, in every shell Claude Code uses here',async t => {
  const pc = computer(t)
  const app = await start(pc,await freePort())
  const { claudeSetup, folders } = await app.scan()
  assert.equal(folders.settings,win ? '%USERPROFILE%\\.claude\\settings.json' : '~/.claude/settings.json')
  const now = Date.now(), usage = { total:1, fresh:1, carried:0, write:0, output:0, reasoning:0 }
  const entries = entriesFor({ provider:'Claude Code', id:'a', project:'p', title:'t' },[{ start:now, end:now, prompt:'hi', result:'', readings:[], calls:[{ time:now, tools:[], usage }] }])
  const { page, click } = await mount(t,{ entries, claudeSetup, folders, readFindings:[], coverage:{}, accuracy:[] })
  click('day')
  const text = value => value.replaceAll('&lt;','<').replaceAll('&gt;','>').replaceAll('&quot;','"').replaceAll('&#39;',"'").replaceAll('&amp;','&')
  const [settings,...scripts] = [...page().matchAll(/<pre>([\s\S]*?)<\/pre>/g)].map(m => text(m[1]))
  assert.equal(scripts.length,win ? 2 : 1)

  const saved = join(pc.data,'claude-quota.jsonl')
  const bash = win ? join(process.env.ProgramFiles,'Git','bin','bash.exe') : 'bash'
  const runs = (name,command,args) => {
    rmSync(saved,{ force:true })
    const input = JSON.stringify({ session_id:'s', cwd:'C:\\Żaneta', rate_limits:{ five_hour:{ used_percentage:12, resets_at:2000 } } })
    const result = spawnSync(command,args,{ input, env:pc.env, encoding:'utf8', timeout:20000 })
    assert.ok(existsSync(saved),name+' saved nothing: '+(result.error ?? result.stderr))
    assert.equal(result.stdout.trim(),'',name+' printed something')
    assert.equal(JSON.parse(readFileSync(saved,'utf8')).rate_limits.five_hour.used_percentage,12)
  }
  const { command } = JSON.parse('{'+settings+'}').statusLine
  const sh = join(pc.home,'line.sh'), ps1 = join(pc.home,'line.ps1')
  mkdirSync(join(pc.home,'.claude'),{ recursive:true })
  const connected = async command => {
    // Notepad and PowerShell can start the file with a byte order mark.
    writeFileSync(join(pc.home,'.claude','settings.json'),'\uFEFF'+JSON.stringify({ statusLine:{ type:'command', command } }))
    return (await app.scan()).claudeSetup.state
  }
  writeFileSync(sh,scripts.at(-1))
  runs('settings in bash',bash,['-c',command])
  runs('script in bash',bash,[sh])
  assert.equal(await connected(command),'on')
  assert.equal(await connected('bash ~/line.sh'),'on')
  assert.equal(await connected(`bash "${sh}"`),'on')
  assert.equal(await connected('echo hi'),'other')
  if (win) {
    // Windows PowerShell reads a script without a byte order mark in the old code page.
    writeFileSync(ps1,'\uFEFF'+scripts[0])
    runs('settings in PowerShell','powershell',['-NoProfile','-Command',command])
    runs('script in PowerShell','powershell',['-NoProfile','-ExecutionPolicy','Bypass','-File',ps1])
    assert.equal(await connected(`powershell -NoProfile -File "${ps1.replaceAll('\\','/')}"`),'on')
  }
})

test('one bad file or folder never hides the logs, and the page says what was not read',async t => {
  const pc = computer(t), port = await freePort()
  mkdirSync(pc.claude,{ recursive:true })
  writeFileSync(join(pc.claude,'stream.jsonl'),fixture('claude/stream.jsonl'))
  mkdirSync(join(pc.data,'claude-quota.jsonl'),{ recursive:true })
  const notes = join(pc.data,'notes.json'), damaged = '{"2026-12-01":"do'
  writeFileSync(notes,damaged)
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

  const app = await start(pc,port)
  const scan = await app.scan()
  assert.equal(scan.entries.length,1)
  assert.deepEqual(scan.readFindings.map(f => f.rule).filter(rule => /^unreadable|unavailable$/.test(rule)).sort(),
    ['limits-unavailable','notes-unavailable',...(locks && !win ? ['unreadable-folder'] : []),...(locks ? ['unreadable-log'] : [])])
  // A damaged notes file is kept, so its text can be saved by hand.
  assert.equal(await app.save('2026-12-02','new'),500)
  assert.equal(readFileSync(notes,'utf8'),damaged)
  writeFileSync(notes,'\uFEFF{"2026-12-01":"done"}')
  assert.deepEqual((await app.scan()).notes,{ '2026-12-01':'done' })

  const { page, click } = await mount(t,scan)
  click('day')
  assert.match(page(),locks ? /Some logs could not be opened/ : /Notes could not be read/)
  assert.match(click('about'),/Your Done notes could not be read[\s\S]*limit readings/)
})
