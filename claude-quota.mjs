import { appendFile, mkdir, readFile, stat } from 'node:fs/promises'
import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { fileURLToPath } from 'node:url'

const directory = new URL('./data/', import.meta.url)
const log = new URL('claude-quota.jsonl', directory)

// Whitelist fields on both write and read. Other status-line data stays private.
function reading(input) {
  if (typeof input?.session_id !== 'string' || !input.session_id) return
  const rate_limits = {}
  for (const key of ['five_hour', 'seven_day']) {
    const { used_percentage, resets_at } = input.rate_limits?.[key] ?? {}
    if (Number.isFinite(used_percentage) && used_percentage >= 0 && used_percentage <= 100 &&
        Number.isFinite(resets_at) && resets_at > 0) {
      rate_limits[key] = { used_percentage, resets_at }
    }
  }
  if (rate_limits.five_hour || rate_limits.seven_day) return { session_id: input.session_id, rate_limits }
}

if (import.meta.main) {
  const raw = readFileSync(0, 'utf8')
  let input
  try { input = JSON.parse(raw) } catch { process.exit(0) }
  const sample = reading(input)
  if (sample) {
    sample.time = Date.now()
    await mkdir(directory, { recursive: true, mode: 0o700 })
    await appendFile(log, JSON.stringify(sample) + '\n', { mode: 0o600 })
  }
}

export async function readClaudeQuota() {
  let source
  try {
    source = await readFile(log, 'utf8')
  } catch (error) {
    if (error.code === 'ENOENT') return []
    throw error
  }
  const readings = []
  for (const line of source.split('\n')) {
    if (!line) continue
    let row
    try { row = JSON.parse(line) } catch { continue }
    const sample = reading(row)
    if (!sample || !Number.isSafeInteger(row.time)) continue
    const result = { session: sample.session_id, time: row.time }
    for (const [field, key] of [['five_hour','primary'], ['seven_day','secondary']]) {
      const window = sample.rate_limits[field]
      if (window) result[key] = { used: window.used_percentage, reset: window.resets_at * 1000 }
    }
    readings.push(result)
  }
  return readings.sort((a,b) => a.time-b.time)
}

// Is this logger already connected? Only the answer leaves this function, never
// the user's settings or script. off: no status line. other: one without the logger.
export async function claudeSetup(settings = homedir()+'/.claude/settings.json') {
  const path = fileURLToPath(import.meta.url)
  const script = /[^\w./-]/.test(path) ? "'"+path.replaceAll("'","'\\''")+"'" : path
  let command
  try { command = JSON.parse(await readFile(settings,'utf8')).statusLine?.command } catch {}
  if (typeof command !== 'string' || !command.trim()) return { state:'off', script }
  if (command.includes('claude-quota.mjs')) return { state:'on', script }
  for (const word of command.split(/\s+/)) {
    const file = word.replace(/^["']|["']$/g,'').replace(/^(~|\$HOME)(?=\/)/,homedir())
    if (!file.startsWith('/')) continue
    try { if ((await stat(file)).size < 1e6 && (await readFile(file,'utf8')).includes('claude-quota.mjs')) return { state:'on', script } } catch {}
  }
  return { state:'other', script }
}
