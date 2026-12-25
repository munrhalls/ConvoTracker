// Builds the website into a new folder: the page, the start script and the app archive with its SHA-256.
//   node site/build.mjs <new folder>
// The same source files always give the same archive. Needs GNU tar (Linux).
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { gzipSync } from 'node:zlib'

const root = fileURLToPath(new URL('..',import.meta.url))
// Only what the app runs or serves. claude-quota.mjs is not part of the app.
const styles = name => [960,1200,1280,1400].map(width => `design/${name}/${width}/${name}.html`)
export const FILES = [...readdirSync(root).filter(f => f.endsWith('.mjs') && f!=='claude-quota.mjs'),
  'costs.css','topbar.css','claude-example.json','codex-example.json','research.json','package.json','LICENSE',
  ...styles('how-it-works'),...styles('conversation-detail'),'design/evidence/01-evidence.html','design/about/about-local.svg',
  ...['icon.svg','logo.svg','jost.woff2','OFL.txt'].map(f => 'design/topbar/'+f)].sort()
export const PAGE = { 'index.html':'site/index.html', 'site.css':'site/site.css', 'site.js':'site/site.js', 'run.sh':'site/run.sh', 'costs.png':'site/costs.png', 'conversation.png':'site/conversation.png', 'turn.png':'site/turn.png', 'preview.png':'site/preview.png',
  'llms.txt':'llms.txt', 'topbar.css':'topbar.css', 'logo.svg':'design/topbar/logo.svg', 'icon.svg':'design/topbar/icon.svg', 'jost.woff2':'design/topbar/jost.woff2', 'OFL.txt':'design/topbar/OFL.txt' }

export function archive() {
  const folder = mkdtempSync(join(tmpdir(),'tokencostlens-'))
  try {
    for (const file of FILES) {
      mkdirSync(join(folder,dirname(file)),{ recursive:true })
      copyFileSync(join(root,file),join(folder,file))
    }
    const tar = execFileSync('tar',['--format=ustar','--owner=0','--group=0','--numeric-owner','--mode=u=rw,go=r','--mtime=2026-01-01 00:00Z','-cf','-','-C',folder,...FILES],{ maxBuffer:1e8 })
    return gzipSync(tar,{ level:9 })
  } finally { rmSync(folder,{ recursive:true }) }
}

if (process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  if (!process.argv[2]) { console.error('Usage: node site/build.mjs <new folder>'); process.exit(1) }
  const out = resolve(process.argv[2]), packed = archive()
  mkdirSync(out)
  for (const [to,from] of Object.entries(PAGE)) copyFileSync(join(root,from),join(out,to))
  writeFileSync(join(out,'tokencostlens.tar.gz'),packed)
  writeFileSync(join(out,'tokencostlens.tar.gz.sha256'),createHash('sha256').update(packed).digest('hex')+'  tokencostlens.tar.gz\n')
  console.log(`${out}\nThe app archive has ${FILES.length} files and ${Math.round(packed.length/1000)} KB.`)
}
