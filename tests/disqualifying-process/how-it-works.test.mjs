import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { howItWorks } from '../../how-it-works.mjs'

const page = await howItWorks()
const mains = [...page.matchAll(/<main class="(\w+)">([\s\S]*?)<\/main>/g)]
const design = width => readFileSync(new URL(`../../design/how-it-works/${width}/how-it-works.html`,import.meta.url),'utf8')
const markup = html => html.replace(/<style>[\s\S]*?<\/style>/,'')

test('one markup really serves 1200, 1280 and 1400',()=>{
  assert.equal(markup(design(1280)),markup(design(1200)))
  assert.equal(markup(design(1400)),markup(design(1200)))
})

test('every field link has exactly one target, inside its own layout',()=>{
  assert.deepEqual(mains.map(m=>m[1]),['narrow','wide'])
  for (const [,,body] of mains) {
    const links = [...body.matchAll(/href="#([^"]+)"/g)].map(m=>m[1])
    assert.equal(new Set(links).size,6)
    for (const id of links) assert.equal(page.split(`id="${id}"`).length,2,id)
  }
})

test('both layouts show the recorded token totals',()=>{
  for (const [,,body] of mains)
    for (const n of ['1,015,461','970,882','127,899','96,619','22,829','327,831','255,148','91,005','94,130','39,383'])
      assert.ok(body.includes(n),n)
})

test('the page holds no trace values or scripts the server would block',()=>{
  assert.doesNotMatch(page,/01a2796b|\/home\/|\son\w+="|<script(?! type="module" src="\/how-wedges\.mjs"><\/script>)/)
})

test('the two layouts show the same numbers, each the same number of times',()=>{
  const numbers = body => body.replace(/<[^>]*>/g,' ').match(/\d[\d,.]*/g).sort()
  assert.deepEqual(numbers(mains[0][2]),numbers(mains[1][2]))
})
