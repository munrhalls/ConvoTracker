// Tests the tests: plants one mistake at a time in a throwaway copy and lists what no test noticed.
//   node tests/plant.mjs                        the listed wrong numbers on the screens
//   node tests/plant.mjs Costs                  only those with this in their name
//   node tests/plant.mjs 99 40 costs.mjs ...    40 random places in these files, picked by seed 99
// It runs all tests except local/, os/ and browser/, with an empty home folder.
import { spawn } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const repo = fileURLToPath(new URL('..',import.meta.url)), [seed,count,...files] = process.argv.slice(2)
const source = file => readFileSync(join(repo,file),'utf8')
const listed = [
  ['Price: Codex credits taken for dollars','estimate.mjs','CREDITS_PER_DOLLAR = 25','CREDITS_PER_DOLLAR = 1'],
  ['Price: one price wrong','estimate.mjs',"['Opus 5.6',/^claude-opus-5-6/,4,20,0.2]","['Opus 5.6',/^claude-opus-5-6/,4,25,0.2]"],
  ['Costs: costliest sorted by tokens','costs.mjs','costliest:(a,b) => b.cost-a.cost','costliest:(a,b) => b.tokens-a.tokens'],
  ['Costs: cheapest turned around','costs.mjs','cheapest:(a,b) => a.cost-b.cost','cheapest:(a,b) => b.cost-a.cost'],
  ['Costs: a period also takes the turn at its end','costs.mjs','time>=from && time<to','time>=from && time<=to'],
  ['Costs: last 7 days is 8','costs.mjs','[midnight(now,-6)','[midnight(now,-7)'],
  ['Costs: all turns of a conversation counted in a period','costs.mjs','price(own.flatMap(t => t.turn.calls)) })\n','price(e.turns.flatMap(t => t.calls)) })\n'],
  ['Costs: one scripted run lost from its row','costs.mjs','count:runs.length, time','count:runs.length-1, time'],
  ['Costs: a missing price counted as $0','costs.mjs','cost:known.length || !calls.length ? add(parts) : undefined','cost:add(parts)'],
  ['Costs: $0 rows hidden without a word','costs.mjs','if (found.length) folded.push(','if (found.length>99) folded.push('],
  ['Costs: parts that do not add up','costs.mjs','{ whole[i]++; left-- }','left--'],
  ['Costs: the ring shows parts under the wrong name','costs-page.mjs','data-n="total/${key}">${html(parts[i])}','data-n="total/${key}">${html(parts[3-i])}'],
  ['Costs: a row opens the turn before','costs-page.mjs','?turn=${i.index+1}${s.kind','?turn=${i.index}${s.kind'],
  ['Costs: a row opens the wrong AI call','costs-page.mjs','&call=${i.n+1}`','&call=${i.n+2}`'],
  ['Conversation: opens on the first turn, not the costliest','conversation.mjs','?? biggest(all.turns,of), calls','?? 0, calls'],
  ['Conversation: a box shows the wrong amount','conversation.mjs','n(key,u.show(value))','n(key,u.show(2*value))'],
  ['Conversation: kinds of a call swapped','conversation.mjs','@${key}`,parts[i])','@${key}`,parts[3-i])'],
  ['Conversation: the sum shows tokens of the wrong row','conversation.mjs','num(r.tokens))','num(rows[0].tokens))'],
  ['Conversation: “one token costs” against the dearest','conversation.mjs','low = Math.min(','low = Math.max('],
  ['Conversation: the page check always agrees','page-check.mjs','if (shown!==expected)','if (false)'],
  ['Conversation: an amount without a source passes','page-check.mjs',"if (stray!=='$0' || turns.flat().length)",'if (false)'],
  ['Breakdown: a group ranked by AI calls','costs.mjs','count:calls.length, ...price(calls) })),order)','count:calls.length, ...price(calls) })).toSorted((a,b) => b.count-a.count),undefined)'],
  ['Breakdown: a call with two tools counted under the first','costs.mjs','call.tools.length>1 ? SEVERAL : call.tools[0]','call.tools[0]'],
  ['Breakdown: the last call of a turn is in no group','costs.mjs','turn.start<to) for (const call of turn.calls) {','turn.start<to) for (const call of turn.calls.slice(0,-1)) {'],
  ['Breakdown: a helper shown as main','costs.mjs',"e.subagent ? 'subagent' : 'main'","'main'"],
  ['Breakdown: effort of a call ignored','costs.mjs',"(call.effort ?? turn.effort ?? '')","(turn.effort ?? '')"],
  ['Breakdown: offered with one group only','costs-page.mjs','.size>1))','.size>0))'],
  ['Turn: kinds swapped','turn.mjs','@*@${key}`,parts[i])}','@*@${key}`,parts[3-i])}'],
  ['Turn: tokens of a call are its output','turn.mjs','num(c.tokens))} tokens','num(c.call.usage.output))} tokens'],
  ['Turn: Next leads to the same turn','turn.mjs','arrow(entry,index+1,','arrow(entry,index,'],
  ['Turn: a step opens the call after it','turn.mjs','conversationOf(entry,t.index,c.n)','conversationOf(entry,t.index,c.n+1)'],
  ['Dialog: the record of another call','proof.mjs','c.call.evidence?.usage,null,2','t.calls[0].call.evidence?.usage,null,2'],
  ['Dialog: output and new input swapped','proof.mjs','${num(usage[key])} <code>${FIELD[entry.provider][i]}','${num(usage[KIND_KEYS[(i+1)%4]])} <code>${FIELD[entry.provider][i]}'],
  ['How it works: cache write at the price of new input','how-parts.mjs',': 2*fresh)/unit',': fresh)/unit'],
  ['How it works: the tokens of a turn shown for the conversation','how-parts.mjs','add(items.map(x => x.parts[i])))','add(items.slice(1).map(x => x.parts[i])))'],
  ['Research: a weight of the wrong kind','research.mjs','[r.parts.output+r.parts.fresh,r.parts.write,r.parts.carried]','[r.parts.output,r.parts.write,r.parts.carried+r.parts.fresh]'],
  ['Research: the smallest amount shown as the largest','research.mjs','high:Math.max(','high:Math.min('],
  ['About: failed logs counted as good','about.mjs',"!failed(r) && r.arithmetic==='Verified'","r.arithmetic==='Verified'"],
  ['About: a deleted log shown as a mistake','about.mjs',"kept = lost.filter(f => here.has(f.provider+'/'+f.trace))",'kept = lost'],
  ['Check: a wrong period passes','accuracy.mjs',"'period','period-total','total',tokens,","'period','period-total','total',add(turns.flatMap(t => t.calls)).total,"]
]
const swaps = [[/ === /g,' !== '],[/ !== /g,' === '],[/ \+ /g,' - '],[/ - /g,' + '],[/ > /g,' >= '],[/ >= /g,' > '],[/ < /g,' <= '],[/ <= /g,' < '],[/ && /g,' || '],[/ \|\| /g,' && '],
  [/\?\? 0/g,'?? 1'],[/ \+= /g,' = '],[/\bcontinue\b/g,';'],[/\btrue\b/g,'false'],[/\bfalse\b/g,'true'],[/if \(!/g,'if ('],
  [/\.total\b/g,'.output'],[/\.carried\b/g,'.write'],[/\.fresh\b/g,'.carried'],[/\.output\b/g,'.fresh'],[/\.write\b/g,'.fresh']]

function random() {
  let n = Number(seed)
  const next = () => (n = (n*48271)%2147483647)/2147483647
  const places = files.flatMap(file => { const text = source(file)
    return swaps.flatMap(([from,to]) => [...text.matchAll(from)].flatMap(m => {
      const start = text.lastIndexOf('\n',m.index)+1, line = text.slice(start).split('\n')[0]
      if (/^\s*(\/\/|import)/.test(line) || text.slice(start,m.index).includes('// ')) return []
      return [{ file, name:`${file}:${text.slice(0,m.index).split('\n').length} ${m[0].trim()} -> ${to.trim()} | ${line.trim().slice(0,110)}`, text:text.slice(0,m.index)+to+text.slice(m.index+m[0].length) }] })) })
  return Array.from({ length:Math.min(Number(count),places.length) },() => places.splice(Math.floor(next()*places.length),1)[0])
}
// Words instead of a seed pick the listed mistakes that contain them.
const mistakes = Number(seed) ? random() : listed.filter(([name]) => !seed || new RegExp(seed).test(name)).map(([name,file,from,to]) => {
  if (source(file).split(from).length!==2) throw new Error('This place moved, correct the list: '+name)
  return { file, name, text:source(file).replace(from,() => to) }
})

const base = mkdtempSync(join(tmpdir(),'plant-')), home = join(base,'home')
for (const path of ['.claude/projects','.codex/sessions']) mkdirSync(join(home,path),{ recursive:true })
const tests = ['claude','codex','shared','pages'].flatMap(name => readdirSync(join(repo,'tests',name)).filter(f => f.endsWith('.test.mjs')).map(f => `tests/${name}/${f}`))
const passes = cwd => new Promise(done => spawn(process.execPath,['--test','--test-concurrency=2','--test-timeout=30000',...tests],
  { cwd, stdio:'ignore', env:{ ...process.env, HOME:home, USERPROFILE:home, CLAUDE_CONFIG_DIR:'', CODEX_HOME:'' } }).on('close',code => done(code===0)))
const missed = []
async function worker(first) {
  const copy = mkdtempSync(join(base,'copy-'))
  cpSync(repo,copy,{ recursive:true, filter:path => !/[\\/](\.git|node_modules|data|_project)$|\.png$/.test(path) })
  if (first && !await passes(copy)) throw new Error('The tests fail without any mistake')
  for (let m; (m = mistakes.shift());) {
    writeFileSync(join(copy,m.file),m.text)
    if (await passes(copy)) missed.push(m.name)
    writeFileSync(join(copy,m.file),source(m.file))
  }
}
const total = mistakes.length
try { await Promise.all([1,0,0,0].map(worker)) } finally { rmSync(base,{ recursive:true, force:true }) }
console.log([`${total-missed.length} of ${total} caught`,...missed.map(name => 'MISSED '+name)].join('\n'))
