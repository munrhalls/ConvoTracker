import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { claudeHome, codexHome, logFiles, readLog, replaceFile, shown } from '../../local-files.mjs'
import { scriptWord } from '../../claude-quota.mjs'

const fail = code => Object.assign(new Error(code),{ code, syscall:'open' })
function folder(t) {
  const dir = mkdtempSync(join(tmpdir(),'files-'))
  t.after(() => rmSync(dir,{ recursive:true, maxRetries:10, retryDelay:100 }))
  return dir
}

test('the folders follow the tools’ own variables',t => {
  const before = { ...process.env }
  t.after(() => { for (const k of ['CLAUDE_CONFIG_DIR','CODEX_HOME']) if (before[k] === undefined) delete process.env[k]; else process.env[k] = before[k] })
  const dir = folder(t)
  process.env.CLAUDE_CONFIG_DIR = process.env.CODEX_HOME = dir
  assert.deepEqual([claudeHome(),codexHome()],[dir,dir])
  process.env.CLAUDE_CONFIG_DIR = process.env.CODEX_HOME = ''
  assert.deepEqual([claudeHome(),codexHome()],[join(homedir(),'.claude'),join(homedir(),'.codex')])
})

test('paths are shown and quoted for the system they are pasted on',() => {
  assert.equal(shown('/home/jo/.codex','/home/jo',false),'~/.codex')
  assert.equal(shown('/home/joanna/.codex','/home/jo',false),'/home/joanna/.codex')
  assert.equal(shown('C:\\Users\\jo\\.codex','C:\\Users\\jo',true),'%USERPROFILE%\\.codex')
  assert.equal(scriptWord('C:\\Users\\jo\\claude-quota.mjs',true),'C:/Users/jo/claude-quota.mjs')
  assert.equal(scriptWord("C:\\Users\\Jo O'Neil\\claude-quota.mjs",true),'"C:/Users/Jo O\'Neil/claude-quota.mjs"')
  assert.equal(scriptWord("/home/jo o'n/claude-quota.mjs",false),"'/home/jo o'\\''n/claude-quota.mjs'")
})

test('a missing folder is empty, a log that is gone is skipped, a program error is not hidden',async t => {
  const findings = []
  assert.deepEqual(await logFiles(join(folder(t),'none'),'Codex',findings),[])
  const read = error => readLog(async () => { throw error },'Codex','a',findings)
  await read(fail('ENOENT'))
  assert.deepEqual(findings,[])
  await read(fail('EBUSY'))
  assert.deepEqual(findings,[{ provider:'Codex', trace:'a', rule:'unreadable-log' }])
  await read(Object.assign(new Error(),{ code:'ERR_STRING_TOO_LONG' }))
  assert.equal(findings.length,2)
  await assert.rejects(read(new TypeError('bug')),TypeError)
})

test('only Windows waits for a file that is held, and not forever',() => {
  const held = (times,win,code = 'EPERM') => {
    let tries = 0
    try { replaceFile('a','b',() => { if (++tries <= times) throw fail(code) },win) } catch (error) { return [tries,error.code] }
    return [tries]
  }
  assert.deepEqual(held(2,true),[3])
  assert.deepEqual(held(99,true),[10,'EPERM'])
  assert.deepEqual(held(99,true,'ENOSPC'),[1,'ENOSPC'])
  assert.deepEqual(held(2,false),[1,'EPERM'])
})

test('a file held by another program is replaced once it is free',{ skip:process.platform !== 'win32' && 'only Windows holds files' },async t => {
  const dir = folder(t), file = join(dir,'notes.json'), temp = file+'.tmp'
  writeFileSync(file,'old')
  writeFileSync(temp,'new')
  const holder = spawn('powershell',['-NoProfile','-Command',`$f = [IO.File]::Open('${file}','Open','Read','Read'); 'held'; Start-Sleep 60`])
  t.after(() => holder.kill())
  await once(holder.stdout,'data')
  // The first try meets the real Windows error. Only then does the other program end.
  const refused = []
  replaceFile(temp,file,(from,to) => {
    try { return renameSync(from,to) } catch (error) { refused.push(error.code); holder.kill(); throw error }
  })
  assert.ok(refused.length)
  assert.equal(readFileSync(file,'utf8'),'new')
})
