import assert from 'node:assert/strict'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { calls } from '../helpers.mjs'

export function folder(moved,home,name) {
  const path = join(moved || join(homedir(),home),name)
  return { path, missing:!existsSync(path) && 'no logs on this computer' }
}

// Logs grow while this runs, also from the session that runs it. So the app reads first.
// Every call it shows must be in the logs, and every call logged before it began must be shown.
export async function compareWithLogs(t,root,name,read,parse,idOf) {
  const files = () => readdirSync(root,{ recursive:true }).filter(p => name.test(p)).map(p => join(root,p))
  const before = new Map(files().map(p => [p,statSync(p).size]))
  const entries = await read()
  const logged = new Map(), due = new Set()
  for (const path of files()) {
    const bytes = readFileSync(path)
    const found = parse(bytes.toString()), size = before.get(path) ?? 0
    for (const [id,call] of found) {
      if (logged.has(id)) assert.deepEqual(call,logged.get(id))
      logged.set(id,call)
    }
    for (const id of (size===bytes.length ? found : parse(bytes.subarray(0,size).toString())).keys()) due.add(id)
  }
  const shown = calls(entries).filter(idOf)
  for (const call of shown) {
    const u = call.usage
    assert.deepEqual([u.carried,u.write,u.fresh,u.output],logged.get(idOf(call)))
    due.delete(idOf(call))
  }
  assert.equal(due.size,0,'calls in the logs that the app does not show')
  assert.equal(new Set(shown.map(idOf)).size,shown.length,'calls counted twice')
  t.diagnostic(`${shown.length} calls compared`)
  return entries
}
