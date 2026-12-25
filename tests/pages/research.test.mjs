import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { research } from '../../research.mjs'

const saved = JSON.parse(readFileSync(new URL('../../research.json',import.meta.url),'utf8'))
const words = html => html.replace(/<style>[\s\S]*?<\/style>/,'').replace(/<[^>]+>/g,' ').replace(/\s+/g,' ')
const mean = list => list.reduce((a,b) => a+b)/list.length, usd = n => '$'+n.toFixed(3)

// The page solves its weights by determinants. Here the same three equations are solved by elimination.
function weights(data) {
  const m = data.solvedFrom.map(key => { const { parts:p } = data.rows.find(r => r.key===key); return [p.output+p.fresh,p.write,p.carried,1] })
  for (let i = 0; i<3; i++) for (let j = 0; j<3; j++) if (i!==j) { const by = m[j][i]/m[i][i]; m[j] = m[j].map((n,k) => n-by*m[i][k]) }
  return m.map((line,i) => line[3]/line[i])
}
// Every figure of the page, from the saved numbers.
function check(data,html) {
  const text = words(html), says = part => assert.ok(text.includes(part),part), means = data.rows.map(r => mean(r.samples))
  says(`1% cost $${Math.min(...means).toFixed(2)} to $${Math.max(...means).toFixed(2)}`)
  const n = data.rows.flatMap(r => r.samples).length
  says(`${data.rows.length} kinds of work × ${data.rows[0].samples.length} samples = ${n} samples. Together they used ${n*data.percentPerSample}% of a 5-hour limit`)
  data.rows.forEach((r,i) => says([r.name,...r.samples.map(usd),usd(means[i])].join(' ')))
  // The parts of a bar are the average dollars of each kind, so they add up to the average.
  data.rows.forEach((r,i) => assert.ok(Math.abs(Object.values(r.parts).reduce((a,b) => a+b)-means[i])<.001,r.name))
  const w = weights(data), of = p => { const parts = [p.output+p.fresh,p.write,p.carried]; return parts.reduce((a,b) => a+b)/parts.reduce((sum,x,i) => sum+x*w[i],0) }
  for (const [name,p,measured] of [...data.rows.filter(r => !data.solvedFrom.includes(r.key)).map(r => [r.name,r.parts,mean(r.samples)]),['Text, an earlier pilot',data.pilot.parts,data.pilot.measured]])
    says([name,usd(of(p)),usd(measured),(100*Math.abs(of(p)/measured-1)).toFixed(1)+'%'].join(' '))
  for (const [name,value] of [['List prices',data.pastLogs.list],['The new weights',data.pastLogs.weights],['List prices, claude -p counted double',data.pastLogs.listDouble],['The new weights, claude -p counted double',data.pastLogs.weightsDouble]]) says(`${name.replace('claude -p',' claude -p ').replace(/\s+/g,' ')} ${value}%`)
  says(`I took ${data.pastLogs.stretches} stretches`)
  says(`${data.meter.sure} of ${data.meter.rises}`)
  assert.equal(html.match(/class="rises"[\s\S]*?<\/div>/)[0].split('<i').length-1,data.meter.rises)
  assert.equal(html.match(/class="rises"[\s\S]*?<\/div>/)[0].split('<i class="on"').length-1,data.meter.sure)
  says(`1% cost $${data.lowestSeen.toFixed(2)} or less`)
  says(`1 of ${data.logs.models} measured`)
}

test('every figure on the Research page follows from the saved results',() => {
  const page = research()
  check(saved,page)
  // One changed number, on the page or in the saved results, is noticed.
  for (const [from,to] of [['$0.549','$0.548'],['>7</b>','>8</b>']]) if (page.includes(from)) assert.throws(() => check(saved,page.replace(from,to)),from)
  for (const damage of [d => { d.rows[0].samples[0] += .01 },d => { d.rows[4].parts.write += .02 },d => { d.pilot.measured += .01 },d => { d.meter.sure++ },d => { d.pastLogs.weights++ },d => { d.lowestSeen += .01 }]) {
    const copy = structuredClone(saved)
    damage(copy)
    assert.throws(() => check(saved,research(copy)),String(damage))
    assert.throws(() => check(copy,page),String(damage))
  }
})

test('the saved results hold numbers and names only, and the page says what was not measured',() => {
  assert.doesNotMatch(JSON.stringify(saved),/\/home|[0-9a-f]{8}-|msg_|@/)
  const text = words(research())
  for (const part of ['There was no single price','They are not your bill and not your limit','Interactive measured, scripted not','I did not measure it','one account']) assert.ok(text.includes(part),part)
})
