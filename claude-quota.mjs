import { appendFile, mkdir, readFile, stat } from 'node:fs/promises'
import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { isAbsolute, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { claudeHome, windows } from './local-files.mjs'

const directory = new URL('./data/', import.meta.url)
const log = new URL('claude-quota.jsonl', directory)

// Windows PowerShell and some Windows editors put a byte order mark first.
const parse = text => JSON.parse(text.replace(/^\uFEFF/,''))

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
  try { input = parse(raw) } catch { process.exit(0) }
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

// The logger's path as one word of a command. On Windows, Claude Code runs the command in
// Git Bash or PowerShell. Both take forward slashes and double quotes.
export function scriptWord(path, win = windows) {
  if (win) path = path.replaceAll('\\','/')
  if (!(win ? /[^\w./:-]/ : /[^\w./-]/).test(path)) return path
  return win ? '"'+path+'"' : "'"+path.replaceAll("'","'\\''")+"'"
}

// Is this logger already connected? Only the answer leaves this function, never
// the user's settings or script. off: no status line. other: one without the logger.
export async function claudeSetup(settings = join(claudeHome(),'settings.json')) {
  const script = scriptWord(fileURLToPath(import.meta.url))
  let command
  try { command = parse(await readFile(settings,'utf8')).statusLine?.command } catch {}
  if (typeof command !== 'string' || !command.trim()) return { state:'off', script }
  if (command.includes('claude-quota.mjs')) return { state:'on', script }
  for (const word of command.match(/"[^"]*"|'[^']*'|\S+/g)) {
    const file = word.replace(/^["']|["']$/g,'').replace(/^(~|\$HOME|\$env:USERPROFILE|%USERPROFILE%)(?=[\\/])/i,() => homedir())
      .replace(/^\/([a-z])(?=\/)/i,windows ? '$1:' : '$&') // Git Bash writes C:/ as /c/.
    if (!isAbsolute(file)) continue
    try { if ((await stat(file)).size < 1e6 && (await readFile(file,'utf8')).includes('claude-quota.mjs')) return { state:'on', script } } catch {}
  }
  return { state:'other', script }
}
