import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { readCodex } from './codex.mjs'
import { readClaude } from './claude.mjs'
import { readClaudeQuota } from './claude-quota.mjs'
import { readNotes, saveNote } from './notes.mjs'

const file = path => readFile(new URL(path, import.meta.url), 'utf8')
const routes = new Map()
for (const name of ['01-day', '02-turn', '03-summary']) {
  const spec = await file('design/desktop/' + name + '.html')
  routes.set('/' + name + '.css', ['text/css', spec.match(/<style>([\s\S]*?)<\/style>/)[1]])
}
for (const path of ['app.mjs', 'usage.mjs', 'summary.mjs']) routes.set('/' + path, ['text/javascript', await file(path)])
routes.set('/', ['text/html', await file('index.html')])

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
      const [codex, claude, claudeReadings] = await Promise.all([readCodex(), readClaude(), readClaudeQuota()])
      const entries = [...codex, ...claude].sort((a,b) => b.start - a.start)
      const snapshot = { entries, claudeReadings, notes: readNotes() }
      return res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(snapshot))
    }
    const route = routes.get(req.url)
    if (!route) return res.writeHead(404).end()
    res.writeHead(200, { 'Content-Type': route[0] + '; charset=utf-8' }).end(route[1])
  } catch (error) {
    console.error(error.message)
    res.writeHead(500).end()
  }
})
if (import.meta.main) server.listen(port, host, () => {
  console.log('ConvoTracker  http://' + host + ':' + server.address().port)
})
