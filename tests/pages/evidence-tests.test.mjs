import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { MEASURED, advanced, evidenceCodex, sources } from '../../evidence-tests.mjs'
import { evidenceClaude } from '../../claude-pages.mjs'
import { FULL } from '../../estimate.mjs'

const pages = { codex:await evidenceCodex(), claude:evidenceClaude() }
const file = path => new URL('../'+path,import.meta.url)

for (const [provider,page] of Object.entries(pages)) {
  test(provider+': every test the page describes exists',()=>{
    for (const [path,name] of sources(provider)) assert.ok(readFileSync(file(path),'utf8').includes(name),path+': '+name)
    // A test that checks nothing, or is skipped, proves nothing.
    for (const [path,name] of sources(provider)) {
      const body = readFileSync(file(path),'utf8').split(name)[1].split(/\n(?:  )?test\(/)[0]
      assert.match(body,/assert\.|compareWithLogs\(/,path+': '+name)
      assert.doesNotMatch(body,/skip:true|\.skip\(/,path+': '+name)
    }
    const named = [...page.matchAll(/<code>tests\/([^<]+)<\/code>/g)].map(m=>m[1])
    assert.ok(named.length>5)
    for (const path of named) assert.ok(existsSync(file(path)),path)
  })
  test(provider+': the advanced part comes last, about this provider only',()=>{
    const [simple,part,more] = page.split('<h2 class="big">')
    assert.equal(more,undefined)
    assert.match(simple,/data-action="checkOwn"/)
    assert.deepEqual([...part.matchAll(/<div class="no">(.)<\/div>/g)].map(m=>m[1]),['A','B','C','D','E','F','G'])
    assert.doesNotMatch(part.replace('for Codex and Claude Code together',''),provider==='codex' ? /Claude/ : /Codex/)
    assert.doesNotMatch(page,/undefined|NaN|\/home\/|<script|\son\w+="/)
  })
}

test('usage is proved before the limits of the proof, and the picture follows the measured windows',()=>{
  for (const [provider,page] of Object.entries(pages)) {
    const [simple] = page.split('<h2 class="big">'), name = provider==='claude' ? 'Claude Code' : 'Codex'
    assert.deepEqual([...simple.matchAll(/<div class="no">(.)<\/div>/g)].map(m=>m[1]),['1','2','3','4','5','6','7'])
    const step = simple.split('id="usage-proof"')[1].split('</section>')[0], [[,list]] = FULL[name]
    const widths = [...step.matchAll(/width:([\d.]+)%/g)].map(m=>Number(m[1])), n = list.length
    assert.equal(widths.length,2*n)
    // Bars start at zero, and the tallest of each side is full. Same limit, so the lengths compare by eye.
    for (const [at,column] of [[0,2],[n,3]]) list.forEach((w,i)=>{ const all = list.map(x=>x[column]/x[1]); assert.ok(Math.abs(widths[at+i]-100*all[i]/Math.max(...all))<0.06) })
    assert.doesNotMatch(simple,/does not say how each kind of token|% is an estimate/)
  }
})

test('the picture of the planted mistakes shows each one',()=>{
  const { planted, caught, harmless, added } = MEASURED.mistakes
  assert.equal(caught+harmless+added,planted)
  const grid = advanced('codex').match(/<div class="grid"[^>]*>(.*?)<\/div>/)[1]
  assert.deepEqual(['ok','quiet','late'].map(kind=>grid.split(`class="${kind}"`).length-1),[caught,harmless,added])
})
