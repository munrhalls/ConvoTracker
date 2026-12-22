// Invented conversations in the shape of /entries. No real log content.
const now = Date.now()
const today = new Date().setHours(0,0,0,0)
const H = 3600000, DAY = 24*H

function usage(carried,write,fresh,output,reasoning=0) {
  return { carried, write, fresh, output, reasoning, total:carried+write+fresh+output }
}
const add = list => list.reduce((a,u) => usage(a.carried+u.carried,a.write+u.write,a.fresh+u.fresh,a.output+u.output,a.reasoning+u.reasoning), usage(0,0,0,0))

const prompts = ['Why does the checkout total differ by one cent?','Add a test for that rounding case','Now apply the same rule to refunds','Run the whole suite and fix what fails','Write the pull request description','Check the mobile layout of the cart']
const toolNames = ['Read','Grep','Bash','Edit','Bash']

function conversation(n, [provider,project,title,start,turnCount,size]) {
  const codex = provider === 'Codex'
  let at = start, carried = 9000*size
  const turns = []
  for (let i=0; i<turnCount; i++) {
    const calls = []
    for (let j=0; j<3+((i+n)%4); j++) {
      const out = Math.round((300+((i*7+j*13+n)%9)*170)*size)
      const think = Math.round(out*0.3)
      const u = usage(Math.round(carried), codex ? 0 : Math.round(1400*size), Math.round((codex ? 1900 : 60)*size), out, codex ? think : 0)
      calls.push({ time:at+j*40000, usage:u, thinkingTokens:codex ? 0 : think, thinking:j===0, compaction:false,
        tools: j===2+((i+n)%4) ? [] : [{ name:toolNames[(i+j)%5], argument:'src/cart/total.ts' }],
        evidence:{ usage: codex ? { reasoning_output_tokens:think } : { output_tokens_details:{ thinking_tokens:think } } } })
      carried += 2600*size
    }
    const end = at+calls.length*40000+20000
    const share = Math.min(96, 12+n*3+i*2)
    turns.push({ start:at, end, promptTime:at, prompt:prompts[(i+n)%prompts.length], result:'Done. The totals now match.', aborted:false,
      model:codex ? 'gpt-6.3-astra' : 'claude-opus-5-6', effort:'high', calls, usage:add(calls.map(c=>c.usage)),
      readings: codex ? [{ time:at, primary:{used:share,reset:now+3*H}, secondary:{used:31+n,reset:now+4*DAY} },
        { time:end, primary:{used:share+1+(n%3),reset:now+3*H}, secondary:{used:31+n,reset:now+4*DAY} }] : [] })
    at = end+90000
  }
  return { provider, id:'sample-'+n, project, title, start, end:turns.at(-1).end, gap:0, turns, usage:add(turns.map(t=>t.usage)) }
}

export function snapshot() {
  const t = h => today + h*H
  const list = [
    ['Claude Code','shop-app','Fix checkout total rounding', t(9.2), 9, 1.6],
    ['Codex','shop-app','Cart page layout', t(10.6), 5, 0.9],
    ['Claude Code','invoice-tool','Export invoices as PDF', t(11.9), 14, 2.4],
    ['Codex','invoice-tool','Flaky date test', t(13.4), 3, 0.7],
    ['Claude Code','notes-site','Move the blog to static pages', t(15.1), 7, 1.1],
    ['Claude Code','shop-app','Refund rules', t(16.6), 4, 0.6],
    ['Codex','notes-site','Image resizing script', t(-14), 6, 1.2],
    ['Claude Code','invoice-tool','Currency settings screen', t(-32), 12, 1.9]
  ]
  // A steady month before this week, so the period comparisons have data.
  for (let d=2; d<36; d++) list.push([d%2 ? 'Codex' : 'Claude Code', ['shop-app','invoice-tool','notes-site'][d%3], 'Earlier work '+d, today-d*DAY+10*H, 4+d%6, 1+(d%4)*0.3])
  const entries = list.map((row,n) => conversation(n,row)).sort((a,b) => b.start-a.start)
  const accuracy = entries.map((e,i) => {
    const failed = ['Fix checkout total rounding','Refund rules'].includes(e.title)
    const total = failed ? 'Disqualified' : 'Partial'
    const grades = { total, anatomy:total, arithmetic:'Verified', coverage:failed ? 'Disqualified' : 'Partial',
      components:{ fresh:'Verified', carried:'Verified', write:'Verified', output:'Verified', work:'Partial', answer:'Partial' },
      passed:['turn-sum'], issues:failed ? [{ rule:'orphan-usage', grade:'Disqualified', line:41 }] : [] }
    return { provider:e.provider, id:e.id, ...grades,
      turns:e.turns.map((_,index) => ({ entryIndex:i, index, ...grades, measured:0, unallocated:0, unknown:0, invalid:false, work:0, answer:0 })) }
  })
  return { entries, accuracy, readFindings:[], coverage:{}, claudeReadings:[], notes:{} }
}
