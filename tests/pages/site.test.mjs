import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { FILES, PAGE } from '../../site/build.mjs'

const root = new URL('../../',import.meta.url), text = file => readFileSync(new URL(file,root),'utf8')
const html = text('site/index.html'), script = text('site/run.sh'), build = text('site/build.mjs')

test('the website loads only its own files, and each of them is built', () => {
  const loaded = [...html.matchAll(/(?:src="|<link rel="(?:icon|stylesheet)" href=")([^"]+)"/g)].map(m => m[1])
  assert.ok(loaded.length>7)
  for (const path of [...loaded,'/run.sh']) assert.ok(PAGE[path.slice(1)],path)
  for (const file of [...Object.values(PAGE),...FILES]) assert.ok(existsSync(new URL(file,root)),file)
  assert.doesNotMatch(text('site/site.css')+text('site/site.js'),/https?:/)
  // The space of a picture is kept free with its real shape.
  for (const [,file,w,h] of html.matchAll(/<img src="\/(\w+\.png)" width="(\d+)" height="(\d+)"/g)) {
    const png = readFileSync(new URL('site/'+file,root))
    assert.equal(png.readUInt32BE(16)/png.readUInt32BE(20),w/h,file)
  }
})

test('the website and the script say the same as each other', () => {
  const command = html.match(/<code id="command">(.*?)<\/code>/)[1]
  assert.ok(script.includes('#   '+command+'\n'))
  assert.ok(command.includes(script.match(/^SITE=\$\{TOKENCOSTLENS_SITE:-(.*)\}$/m)[1]+'/run.sh'))
  for (const said of ['57 MB','~/.tokencostlens']) assert.ok(html.includes(said) && script.includes(said),said)
  assert.ok(html.includes('Estimated cost at list price. Not your bill, not your limit.'))
  // The status line script of an earlier version is not part of the app.
  assert.ok(!FILES.includes('claude-quota.mjs') && !FILES.some(f => /^(tests|data|docs|site)\//.test(f)))
  assert.match(build,/claude-quota/)
})
