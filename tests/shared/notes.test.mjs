import { test } from 'node:test'
import { copyFileSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'

test('entry and day notes survive restarts and clear independently', t => {
  const key = 'Codex:01a2-b3:1766300000000', date = '2026-12-01'
  const text = 'Done ✓\n<reviewed>'
  const cwd = mkdtempSync(join(tmpdir(), 'convotracker-'))
  t.after(() => rmSync(cwd, { recursive:true, force:true }))
  for (const name of ['notes.mjs','local-files.mjs']) copyFileSync(new URL('../../'+name, import.meta.url), join(cwd,name))

  function restart(expected, edits = []) {
    const script = `
      import assert from 'node:assert/strict'
      import { saveNote, readNotes } from './notes.mjs'
      const { expected, edits } = JSON.parse(process.argv[1])
      assert.deepEqual(readNotes(), expected)
      for (const [k,v] of edits) assert.ok(saveNote(k,v))
    `
    execFileSync(process.execPath, ['--input-type=module','-e',script,JSON.stringify({expected, edits})],
      { cwd, stdio:'inherit' })
  }
  restart({}, [[key,text],[date,'day']])
  restart({ [key]:text, [date]:'day' }, [[key,'']])
  restart({ [date]:'day' })
})
