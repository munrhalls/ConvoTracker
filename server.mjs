import { verify } from './accuracy.mjs'
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { readCodex } from './codex.mjs'
import { readClaude } from './claude.mjs'
import { checkObservedCalls } from './observed-calls.mjs'
import { howItWorks } from './how-it-works.mjs'
import { evidenceCodex } from './evidence-tests.mjs'
import { evidenceClaude, howItWorksClaude } from './claude-pages.mjs'
import { research } from './research.mjs'
import { about, aboutData } from './about.mjs'
import { conversationShell } from './conversation-shell.mjs'
import { costsShell } from './costs-shell.mjs'
import { compact } from './costs.mjs'
import { checkResult, failedChecks } from './checks.mjs'
import { claudeHome, codexHome, progress, shown } from './local-files.mjs'
import { join } from 'node:path'

// Read the UI on request so a refresh picks up local edits. Only these files
// are public, never the transcripts or the app's data directory.
const routes = new Map([['/costs.css', ['text/css','costs.css']]])
// Both evidence pages use the first style block of the Codex design file.
routes.set('/evidence.css', ['text/css','design/evidence/01-evidence.html'])
routes.set('/topbar.css', ['text/css', 'topbar.css'])
routes.set('/icon.svg', ['image/svg+xml', 'design/topbar/icon.svg'])
routes.set('/logo.svg', ['image/svg+xml', 'design/topbar/logo.svg'])
routes.set('/jost.woff2', ['font/woff2', 'design/topbar/jost.woff2'])
for (const path of ['checks.mjs', 'about-page.mjs', 'how-wedges.mjs', 'conversation.mjs', 'page-check.mjs', 'estimate.mjs', 'costs.mjs', 'costs-page.mjs', 'turn.mjs', 'proof.mjs']) routes.set('/' + path, ['text/javascript', path])

// Concurrent reloads must compare the same scan, never a stale result.
let pendingScan
let last
const currentScan = () => pendingScan ??= scan().then(result => { last = { time:Date.now(), result }; return result }).finally(() => { pendingScan = undefined })
// Going from a list to a conversation and back shows the same reading of the logs. A reload reads them again.
const recentScan = url => last && !url.searchParams.has('fresh') && Date.now()-last.time<60000 ? last.result : currentScan()
const resultOf = ({ accuracy }) => { const found = new Map(accuracy.map(r => [r.provider+'/'+r.id,r])); return e => found.get(e.provider+'/'+e.id) }
const places = () => ({ claude:shown(join(claudeHome(),'projects')), codex:shown(join(codexHome(),'sessions')) })
async function scan() {
  Object.assign(progress,{ done:0, total:0 })
  const readFindings = [], logs = []
  const [codex, claude] = await Promise.all([readCodex(readFindings, logs), readClaude(readFindings, undefined, logs)])
  const entries = [...codex, ...claude].sort((a,b) => b.start - a.start)
  let coverage
  try {
    coverage = checkObservedCalls(entries, readFindings)
  } catch (error) {
    console.error('Call history unavailable', error.code ?? error.name)
    coverage = { unavailable: true }
    readFindings.push({ rule: 'call-history-unavailable' })
  }
  return { entries, readFindings, coverage, accuracy:verify(entries,readFindings,logs) }
}

const host = '127.0.0.1'
const port = Number(process.argv[2] ?? 4317)
export const server = createServer(async (req, res) => {
  // People also type localhost. No other site can send either name as its own.
  const local = [host, 'localhost'].map(name => name + ':' + port).find(name => name === req.headers.host)
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader('Content-Security-Policy', "default-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'")
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
  res.setHeader('X-Content-Type-Options', 'nosniff')
  if (req.method !== 'GET' || !local ||
      (req.headers.origin && req.headers.origin !== 'http://' + local)) {
    return res.writeHead(403).end()
  }
  try {
    const url = new URL(req.url,'http://'+local), json = value => res.writeHead(200, { 'Content-Type':'application/json' }).end(JSON.stringify(value))
    if (url.pathname === '/progress') return json(progress)
    if (url.pathname === '/costs.json') {
      const scanned = await recentScan(url), result = resultOf(scanned), at = new Map(scanned.entries.map((e,i) => [e,i]))
      return json({ entries:compact(scanned.entries,e => failedChecks(result(e),at.get(e)).length>0), folders:places(), skipped:scanned.readFindings.some(f => /^unreadable-/.test(f.rule)) })
    }
    const one = url.pathname.match(/^\/conversations\/([^/]+)\/(\d+)\.json$/)
    if (one) {
      const scanned = await recentScan(url), index = scanned.entries.findIndex(e => encodeURIComponent(e.id) === one[1] && String(e.start) === one[2]), entry = scanned.entries[index]
      if (!entry) return res.writeHead(404).end()
      const result = resultOf(scanned)(entry)
      return json({ entry, check:checkResult(result,index), logged:result?.turns.filter(t => t.entryIndex === index).map(t => t.log) })
    }
    if (url.pathname === '/about.json') return json(aboutData(await recentScan(url),places()))
    // The app before Costs. The browser keeps what follows “#”, and Costs knows those addresses.
    if (url.pathname === '/app') return res.writeHead(302, { Location:'/' }).end()
    if (url.pathname === '/') return res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(costsShell())
    const page = { '/how-it-works':howItWorks, '/how-it-works/claude':howItWorksClaude, '/evidence':evidenceCodex, '/evidence/claude':evidenceClaude, '/research':() => research(), '/about':about }[url.pathname]
    if (page) { const body = await page(); return res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(body) }
    const place = url.pathname.match(/^\/conversations\/[^/]+\/\d+(\/turns\/[1-9]\d*)?$/)
    if (place) {
      return res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(await conversationShell(Boolean(place[1])))
    }
    const route = routes.get(req.url)
    if (!route) return res.writeHead(404).end()
    const [type, path] = route
    const source = await readFile(new URL(path, import.meta.url))
    // Most stylesheets are the first style block of a design file.
    const body = type === 'text/css' && path.endsWith('.html') ? String(source).match(/<style>([\s\S]*?)<\/style>/)[1] : source
    res.writeHead(200, { 'Content-Type': type.startsWith('text/') ? type + '; charset=utf-8' : type }).end(body)
  } catch (error) {
    console.error(error.message)
    res.writeHead(500).end()
  }
})
function stop(message) {
  console.error(message)
  process.exit(1)
}
// Older Node versions do not know import.meta.main and would end here without a word.
if (import.meta.main === undefined) stop('TokenCostLens needs Node 22.23 or later. This is Node ' + process.versions.node + '. Get a newer one at https://nodejs.org')
if (import.meta.main) {
  if (!Number.isInteger(port) || port < 1024 || port > 65535) stop('The port must be a number from 1024 to 65535, for example: node server.mjs 4318')
  // Windows can also reserve a port that no program uses. That gives EACCES.
  server.on('error', error => stop(['EADDRINUSE','EACCES'].includes(error.code)
    ? 'Port ' + port + ' is not free. If TokenCostLens is already running, open http://' + host + ':' + port + '\nIf not, choose another port, for example: node server.mjs ' + (port === 4318 ? 4319 : 4318)
    : error.message))
  server.listen(port, host, () => {
    console.log('TokenCostLens  http://' + host + ':' + port)
    // Read every log now, so the first page only waits for what changed since.
    currentScan().catch(error => console.error(error.message))
  })
}
