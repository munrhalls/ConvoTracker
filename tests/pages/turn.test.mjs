import { test } from 'node:test'
import assert from 'node:assert/strict'
import { verify } from '../../accuracy.mjs'
import { checkResult } from '../../checks.mjs'
import { parseCodex } from '../../codex.mjs'
import { codexLog } from '../../log-codex.mjs'
import { checkPage } from '../../page-check.mjs'
import { proof } from '../../proof.mjs'
import { address, turnPage } from '../../turn.mjs'
import { fixture } from '../helpers.mjs'

// The recorded Codex log: one turn of ten calls. Its lines name no model, so one is given.
const log = fixture('tools'), entries = parseCodex(log), [entry] = entries
for (const turn of entry.turns) turn.model = 'gpt-6.3-astra'
const [result] = verify(entries,[],[{ provider:'Codex', ...codexLog(log) }]), check = checkResult(result,0), logged = result.turns.map(t => t.log)
const shown = (html,key) => html.match(new RegExp(`data-n="${key.replaceAll('*','\\*')}">([^<]*)<`))?.[1], words = html => html.replace(/<[^>]+>/g,' ').replace(/\s+/g,' ')
// GPT-6.3 Astra by hand, in dollars per million tokens, from the log line itself.
const byHand = u => ((u.input_tokens-u.cached_input_tokens)*8+u.cached_input_tokens*.4+u.output_tokens*40)/1e6
const records = [...logged[0].keys()].map(n => entry.turns[0].calls[n].evidence.usage)

test('a turn shows its cost, its kinds and each call in order, as the log gives them',() => {
  const html = turnPage(entry,0,check,{ all:true }), total = records.reduce((n,u) => n+byHand(u),0)
  assert.equal(shown(html,'cost@0'),'$'+total.toFixed(2))
  assert.equal(html.split('data-ctl="callbox"').length-1,entry.turns[0].calls.length)
  records.forEach((u,n) => {
    assert.equal(shown(html,'tok@0@'+n),u.total_tokens.toLocaleString('en-US'),'call '+(n+1))
    assert.ok(Math.abs(Number(shown(html,'cost@0@'+n).replace(/[^\d.]/g,''))-byHand(u))<.0051,'call '+(n+1))
  })
  // Each step opens its own call on the conversation page.
  assert.deepEqual([...html.matchAll(/data-ctl="callbox" href="[^"]*[?]turn=(\d+)&amp;call=(\d+)"/g)].map(m => [m[1],m[2]]),records.map((_,n) => ['1',String(n+1)]))
  assert.match(html,/<h1>Turn 1 of \d+<\/h1>/)
  assert.match(html,/Estimated cost at list price/)
  assert.doesNotMatch(html,/undefined|NaN|\son\w+="/)
  const page = checkPage(html,logged,entry,{ turn:0, all:true })
  assert.deepEqual(page.wrong,[])
  assert.ok(page.compared>20,String(page.compared))
})

test('one changed number anywhere on a turn page, or a row that is missing, is noticed',() => {
  const html = turnPage(entry,0,check,{ all:true })
  let planted = 0
  for (const m of html.matchAll(/(data-n="[^"]+">[^<]*?)(\d)/g)) {
    planted++
    const at = m.index+m[1].length, changed = html.slice(0,at)+(Number(m[2])+1)%10+html.slice(at+1)
    assert.ok(checkPage(changed,logged,entry,{ turn:0, all:true }).wrong.length,m[0])
  }
  assert.ok(planted>20,String(planted))
  assert.ok(checkPage(html.replaceAll('data-n="cost@0@2"','data-n="cost@0@3"'),logged,entry,{ turn:0, all:true }).wrong.length)
})

test('arrows stop at the ends, and long turns show ten calls first',() => {
  const one = entry.turns[0], many = { ...entry, turns:[one,{ ...one, calls:Array(12).fill(one.calls[0]) },one] }
  const first = turnPage(many,0), middle = turnPage(many,1), last = turnPage(many,2)
  assert.match(first,/data-ctl="prevturn" class="nav off"/)
  assert.match(last,/data-ctl="nextturn" class="nav off"/)
  assert.ok(middle.includes(`data-ctl="prevturn" class="nav" aria-label="Previous turn" href="${address(many,0)}"`) && middle.includes(`href="${address(many,2)}"`))
  assert.equal(middle.split('data-ctl="callbox"').length-1,10)
  assert.match(middle,/Show all 12 AI calls/)
  assert.equal(turnPage(many,1,undefined,{ all:true }).split('data-ctl="callbox"').length-1,12)
})

test('text of the log is shown as text, and a turn without calls or answer says so',() => {
  const made = { ...entry, title:'<img>', turns:[{ start:1, end:2, prompt:'<script>x</script>', calls:[] },{ start:3, end:4, prompt:'p', calls:[], aborted:true }] }
  const html = turnPage(made,0)
  assert.doesNotMatch(html,/<script>|<img>/)
  assert.match(html,/&lt;script&gt;/)
  assert.match(words(html),/no AI calls for this turn, so it cost nothing[\s\S]*No answer in the log/)
  assert.match(turnPage(made,1),/This turn was stopped before an answer/)
})

test('“Check these numbers” puts each call beside its own unchanged log record',() => {
  const html = proof(entry,check,{ only:0 }), found = html.split('<details class="record">').slice(1)
  assert.equal(found.length,entry.turns[0].calls.length)
  const lines = log.split('\n')
  found.forEach((part,n) => {
    const line = Number(part.match(/log lines? ([\d,]+)/)[1].replace(',','')), written = JSON.parse(lines[line-1]).payload.usage
    // The record on the page is the usage of exactly that line.
    assert.deepEqual(JSON.parse(part.match(/<pre>([\s\S]*?)<\/pre>/)[1].replaceAll('&quot;','"')),written)
    const numbers = part.match(/<p class="adds">([\s\S]*?)<\/p>/)[1].replace(/<code>[^<]*<\/code>/g,'').match(/[\d,]+/g).map(x => Number(x.replaceAll(',','')))
    assert.deepEqual(numbers,[written.cached_input_tokens,written.cache_write_input_tokens ?? 0,written.input_tokens-written.cached_input_tokens-(written.cache_write_input_tokens ?? 0),written.output_tokens,written.total_tokens],'call '+(n+1))
  })
  assert.match(html,/data-ctl="checkclose"/)
  // For a whole conversation: every turn, with the chosen one open.
  assert.match(proof(entry,check,{ open:0 }),/<details class="of-turn" open>/)
})
