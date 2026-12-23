import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { MEASURED, advanced, evidenceCodex, sources } from '../../evidence-tests.mjs'
import { evidenceClaude } from '../../claude-pages.mjs'

const pages = { codex:await evidenceCodex(), claude:evidenceClaude() }
const file = path => new URL('../'+path,import.meta.url)

for (const [provider,page] of Object.entries(pages)) {
  test(provider+': every test the page describes exists',()=>{
    for (const [path,name] of sources(provider)) assert.ok(readFileSync(file(path),'utf8').includes(name),path+': '+name)
    const named = [...page.matchAll(/<code>tests\/([^<]+)<\/code>/g)].map(m=>m[1])
    assert.ok(named.length>5)
    for (const path of named) assert.ok(existsSync(file(path)),path)
  })
  test(provider+': the advanced part comes last, about this provider only',()=>{
    const [simple,part,more] = page.split('<h2 class="big">')
    assert.equal(more,undefined)
    assert.match(simple,/data-action="checkOwn"/)
    assert.deepEqual([...part.matchAll(/<div class="no">(.)<\/div>/g)].map(m=>m[1]),['A','B','C','D','E','F'])
    assert.doesNotMatch(part.replace('for Codex and Claude Code together',''),provider==='codex' ? /Claude/ : /Codex/)
    assert.doesNotMatch(page,/undefined|NaN|\/home\/|<script|\son\w+="/)
  })
}

test('the picture of the planted mistakes shows each one',()=>{
  const { planted, caught, harmless, added } = MEASURED.mistakes
  assert.equal(caught+harmless+added,planted)
  const grid = advanced('codex').match(/<div class="grid"[^>]*>(.*?)<\/div>/)[1]
  assert.deepEqual(['ok','quiet','late'].map(kind=>grid.split(`class="${kind}"`).length-1),[caught,harmless,added])
})
