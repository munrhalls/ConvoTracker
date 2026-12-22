import { verify } from './accuracy.mjs'
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { readCodex } from './codex.mjs'
import { readClaude } from './claude.mjs'
import { claudeSetup, readClaudeQuota } from './claude-quota.mjs'
import { checkObservedCalls } from './observed-calls.mjs'
import { readNotes, saveNote } from './notes.mjs'
import { howItWorks } from './how-it-works.mjs'
import { evidenceClaude, howItWorksClaude } from './claude-pages.mjs'
import { conversationShell } from './conversation-shell.mjs'

// Read the UI on request so a refresh picks up local edits. Only these files
// are public, never the transcripts or the app's data directory.
const routes = new Map([['/', ['text/html','index.html']]])
for (const name of ['01-day', '02-turn', '03-summary']) {
  routes.set('/' + name + '.css', ['text/css', 'design/desktop/' + name + '.html'])
}
// The evidence page is its own design file: its first style block and its <main>.
routes.set('/evidence.css', ['text/css','design/evidence/01-evidence.html'])
routes.set('/evidence', ['text/html','design/evidence/01-evidence.html',/<main[\s\S]*<\/main>/])
for (const path of ['app.mjs', 'usage.mjs', 'summary.mjs', 'how-wedges.mjs', 'conversation.mjs']) routes.set('/' + path, ['text/javascript', path])

// Concurrent reloads must compare the same scan, never a stale result.
let pendingScan
const currentScan = () => pendingScan ??= scan().finally(() => { pendingScan = undefined })
async function scan() {
  const readFindings = []
  const [codex, claude, claudeReadings] = await Promise.all([readCodex(readFindings), readClaude(readFindings), readClaudeQuota()])
  const entries = [...codex, ...claude].sort((a,b) => b.start - a.start)
  let coverage
  try {
    coverage = checkObservedCalls(entries, readFindings)
  } catch (error) {
    console.error('Call history unavailable', error.code ?? error.name)
    coverage = { unavailable: true }
    readFindings.push({ rule: 'call-history-unavailable' })
  }
  return { entries, readFindings, coverage, claudeReadings, accuracy:verify(entries,readFindings) }
}

const host = '127.0.0.1'
const port = 4317
export const server = createServer(async (req, res) => {
  const local = host + ':' + port
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader('Content-Security-Policy', "default-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'")
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
  res.setHeader('X-Content-Type-Options', 'nosniff')
  const saving = req.method === 'POST' && req.url === '/notes'
  if ((!saving && req.method !== 'GET') || req.headers.host !== local ||
      (req.headers.origin && req.headers.origin !== 'http://' + local)) {
    return res.writeHead(403).end()
  }
  try {
    if (saving) {
      if (req.headers.origin !== 'http://' + local ||
          req.headers['content-type']?.split(';')[0] !== 'application/json') {
        return res.writeHead(403).end()
      }
      let body = ''
      req.setEncoding('utf8')
      for await (const chunk of req) body += chunk
      let note
      try { note = JSON.parse(body) } catch { return res.writeHead(400).end() }
      return res.writeHead(saveNote(note?.key, note?.text) ? 204 : 400).end()
    }
    if (req.url === '/entries') {
      const snapshot = { ...await currentScan(), notes: readNotes(), claudeSetup: await claudeSetup() }
      return res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(snapshot))
    }
    const page = { '/how-it-works':howItWorks, '/how-it-works/claude':howItWorksClaude, '/evidence/claude':evidenceClaude }[req.url]
    if (page) return res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(await page())
    if (/^\/conversations\/[^/?]+\/\d+$/.test(req.url)) {
      return res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(await conversationShell())
    }
    const route = routes.get(req.url)
    if (!route) return res.writeHead(404).end()
    const [type, path, part] = route
    const source = await readFile(new URL(path, import.meta.url), 'utf8')
    const body = type === 'text/css' ? source.match(/<style>([\s\S]*?)<\/style>/)[1] : part ? source.match(part)[0] : source
    res.writeHead(200, { 'Content-Type': type + '; charset=utf-8' }).end(body)
  } catch (error) {
    console.error(error.message)
    res.writeHead(500).end()
  }
})
if (import.meta.main) server.listen(port, host, () => {
  console.log('ConvoTracker  http://' + host + ':' + server.address().port)
  // Read every log now, so the first page only waits for what changed since.
  currentScan().catch(error => console.error(error.message))
})
