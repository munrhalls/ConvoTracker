import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { FILES, PAGE } from '../../site/build.mjs'

const root = new URL('../../',import.meta.url), text = file => readFileSync(new URL(file,root),'utf8')
const html = text('site/index.html'), shell = text('site/run.sh'), power = text('site/run.ps1').replaceAll('\r','')

test('the website loads only its own files, and each of them is built', () => {
  const loaded = [...html.matchAll(/(?:src="|srcset="|<link rel="(?:icon|stylesheet)" href=")([^"]+)"/g)].map(m => m[1])
  assert.ok(loaded.length>7)
  for (const path of [...loaded,'/run.sh','/run.ps1']) assert.ok(PAGE[path.slice(1)],path)
  for (const file of [...Object.values(PAGE),...FILES]) assert.ok(existsSync(new URL(file,root)),file)
  assert.doesNotMatch(text('site/site.css')+text('site/site.js'),/https?:/)
  // The space of a picture is kept free with its real shape.
  for (const [,file,w,h] of html.matchAll(/(?:src|srcset)="\/([\w-]+\.png)" width="(\d+)" height="(\d+)"/g)) {
    const png = readFileSync(new URL('site/'+file,root))
    assert.equal(png.readUInt32BE(16)/png.readUInt32BE(20),w/h,file)
  }
})

test('the website and the scripts say the same as each other', () => {
  for (const [id,file,script] of [['unix','run.sh',shell],['windows','run.ps1',power]]) {
    const command = html.match(new RegExp(`<code id="${id}">(.*?)</code>`))[1], site = script.match(/TOKENCOSTLENS_SITE(?::-| ')(https:[^}']+)/)[1]
    assert.ok(script.includes('#   '+command+'\n'),file)
    assert.ok(command.includes(site+'/'+file),file)
    assert.ok(html.includes(`href="/${file}"`) && script.includes('.tokencostlens'),file)
  }
  // Both start the same Node, and it is new enough for the app.
  const version = shell.match(/^NODE_VERSION=v(.*)$/m)[1]
  assert.equal(power.match(/\$nodeVersion = 'v(.*)'/)[1],version)
  assert.equal(JSON.parse(text('package.json')).engines.node,'>='+version.split('.').slice(0,2).join('.'))
  assert.ok(html.includes('Estimated cost at list price. Not your bill, not your limit.'))
  // The status line script of an earlier version is not part of the app.
  assert.ok(!FILES.includes('claude-quota.mjs') && !FILES.some(f => /^(tests|data|docs|site)\//.test(f)))
})
