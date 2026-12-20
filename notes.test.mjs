import { test } from 'node:test'
import { copyFileSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import { readCodex } from './codex.mjs'

test('entry and day notes survive restarts and clear independently', async t => {
  const [entry] = await readCodex()
  const key = [entry.provider, entry.id, entry.start].join(':')
  const date = new Date(entry.start).toLocaleDateString('sv-SE')
  const text = 'Done ✓\n<reviewed>'
  const cwd = mkdtempSync(join(tmpdir(), 'convotracker-'))
  t.after(() => rmSync(cwd, { recursive:true, force:true }))
  copyFileSync(new URL('./notes.mjs', import.meta.url), join(cwd,'notes.mjs'))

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
