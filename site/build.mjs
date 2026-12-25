// Builds the website into a new folder: the page, the start script and the app archive with its SHA-256.
//   node site/build.mjs <new folder>
// The same source files always give the same archive.
import { createHash } from 'node:crypto'
import { copyFileSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { gzipSync } from 'node:zlib'

const root = fileURLToPath(new URL('..',import.meta.url))
// Only what the app runs or serves. claude-quota.mjs is not part of the app.
const styles = name => [960,1200,1280,1400].map(width => `design/${name}/${width}/${name}.html`)
export const FILES = [...readdirSync(root).filter(f => f.endsWith('.mjs') && f!=='claude-quota.mjs'),
  'costs.css','topbar.css','claude-example.json','codex-example.json','research.json','package.json','LICENSE',
  ...styles('how-it-works'),...styles('conversation-detail'),'design/evidence/01-evidence.html','design/about/about-local.svg',
  ...['icon.svg','logo.svg','jost.woff2','OFL.txt'].map(f => 'design/topbar/'+f)].sort()
export const PAGE = { 'index.html':'site/index.html', 'site.css':'site/site.css', 'site.js':'site/site.js', 'run.sh':'site/run.sh', 'run.ps1':'site/run.ps1', 'costs.png':'site/costs.png', 'conversation.png':'site/conversation.png', 'turn.png':'site/turn.png', 'preview.png':'site/preview.png', 'costs-phone.png':'site/costs-phone.png', 'conversation-phone.png':'site/conversation-phone.png', 'turn-phone.png':'site/turn-phone.png',
  'llms.txt':'llms.txt', 'topbar.css':'topbar.css', 'logo.svg':'design/topbar/logo.svg', 'icon.svg':'design/topbar/icon.svg', 'jost.woff2':'design/topbar/jost.woff2', 'OFL.txt':'design/topbar/OFL.txt' }

// A plain tar file (ustar), made here because the tar programs of the systems differ.
export function pack(files) {
  const parts = files.flatMap(([name,data]) => {
    const head = Buffer.alloc(512), put = (at,text) => head.write(text,at,'latin1'), octal = (at,n,size) => put(at,n.toString(8).padStart(size-1,'0'))
    if (!/^[\w./-]{1,99}$/.test(name)) throw new Error('This name does not fit: '+name)
    put(0,name)
    octal(100,0o644,8)
    octal(108,0,8)
    octal(116,0,8)
    octal(124,data.length,12)
    octal(136,Date.UTC(2026,0,1)/1000,12)
    put(148,'        ')
    put(156,'0')
    put(257,'ustar\x0000')
    octal(148,head.reduce((sum,byte) => sum+byte,0),7)
    return [head,data,Buffer.alloc((512-data.length%512)%512)]
  })
  return gzipSync(Buffer.concat([...parts,Buffer.alloc(1024)]),{ level:9 })
}
export const appFiles = () => FILES.map(file => [file,readFileSync(join(root,file))])
export const archive = () => pack(appFiles())

if (process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  if (!process.argv[2]) { console.error('Usage: node site/build.mjs <new folder>'); process.exit(1) }
  const out = resolve(process.argv[2]), packed = archive()
  mkdirSync(out)
  for (const [to,from] of Object.entries(PAGE)) copyFileSync(join(root,from),join(out,to))
  writeFileSync(join(out,'tokencostlens.tar.gz'),packed)
  writeFileSync(join(out,'tokencostlens.tar.gz.sha256'),createHash('sha256').update(packed).digest('hex')+'  tokencostlens.tar.gz\n')
  console.log(`${out}\nThe app archive has ${FILES.length} files and ${Math.round(packed.length/1000)} KB.`)
}
