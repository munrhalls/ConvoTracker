import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { parseJson, replaceFile } from './local-files.mjs'

// The start script keeps this folder outside the app, so an update never deletes it.
const directory = process.env.TOKENCOSTLENS_DATA ? pathToFileURL(resolve(process.env.TOKENCOSTLENS_DATA)+'/') : new URL('./data/', import.meta.url)

// Match the readers' identity scopes. Claude forks can move an accepted
// message to another transcript. Codex response IDs are local to a trace.
function key({ provider, trace, id }) {
  return JSON.stringify([provider, provider === 'Codex' ? trace : null, id])
}

function load(file) {
  let text
  try {
    text = readFileSync(file, 'utf8')
  } catch (error) {
    if (error.code === 'ENOENT') return null
    throw error
  }
  const records = parseJson(text)
  if (!Array.isArray(records) || !records.every(r =>
    ['Codex','Claude Code'].includes(r?.provider) &&
    typeof r.trace === 'string' && r.trace && typeof r.id === 'string' && r.id)) {
    throw new Error('Invalid observed call history')
  }
  return records
}

// Run only after both readers finish. Never replace history with a shorter scan.
export function checkObservedCalls(entries, findings, dir = directory) {
  const file = new URL('observed-calls.json', dir)
  const previous = load(file)
  const current = new Map(), moved = new Set()
  let untracked = 0
  for (const { provider, id: trace, forkedFrom, turns } of entries) {
    for (const turn of turns) for (const call of turn.calls) {
      const id = provider === 'Codex' ? call.evidence.responseId : call.id
      if (!id || typeof trace !== 'string' || !trace.trim()) {
        untracked++
        continue
      }
      const record = { provider, trace, id }
      current.set(key(record), record)
      // Until 23 Dec 2026 a Codex subagent's calls were saved under its parent.
      if (forkedFrom) moved.add(key({ ...record, trace: forkedFrom }))
    }
  }

  let missing = 0
  for (const record of previous ?? []) {
    if (current.delete(key(record)) || moved.has(key(record))) continue
    findings.push({ ...record, rule: 'missing-observed-call' })
    missing++
  }
  if (!previous || current.size) {
    mkdirSync(dir, { recursive:true, mode:0o700 })
    const temp = new URL('observed-calls.json.tmp', dir)
    const records = [...(previous ?? []), ...current.values()]
    writeFileSync(temp, JSON.stringify(records), { mode:0o600, flush:true })
    replaceFile(temp, file)
  }
  return { firstScan: previous === null, missing, untracked }
}
