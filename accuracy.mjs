import { IDLE_GAP } from './usage.mjs'
import { validCount } from './read-evidence.mjs'
import { dayStats, outputParts, presets, rankConversations, resolveWindow, summarize } from './summary.mjs'

// The app tries to prove its own numbers wrong. Every expected number comes from a second
// reader (log-claude.mjs or log-codex.mjs) that shares no code with the app's reader, and
// follows it from log line to AI call, turn, conversation, day and summary.
// tests/disqualification.md lists which check guards which number.
const pass = 'Verified', partial = 'Partial', fail = 'Disqualified'
const kinds = ['carried','write','fresh','output'], fields = ['total',...kinds]
function worst(...grades) {
  return grades.includes(fail) ? fail : grades.includes(partial) ? partial : pass
}

// Verification is scoped to observed records. No scan proves that all calls
// were logged, and a final response is only a proxy for answer attribution.
function result(provider) {
  const components = {fresh:pass, carried:pass, write:pass, output:pass,
    [provider==='Codex'?'reasoning':'thinking']:pass, work:partial, answer:partial}
  return {arithmetic:pass, coverage:partial, components, passed:[], issues:[]}
}

function insufficient(r) {
  r.arithmetic = worst(r.arithmetic,partial)
  for (const k in r.components) r.components[k] = worst(r.components[k],partial)
}

function finish(r) {
  r.total = worst(r.arithmetic,r.coverage)
  r.anatomy = worst(r.total,...Object.values(r.components))
}

// `counts` adds up how many numbers were compared at each stage of one conversation.
function compare(r,counts,stage,rule,key,actual,expected,more) {
  const missing = actual == null || expected == null || Number.isNaN(expected)
  if (!missing) counts[stage] = (counts[stage] ?? 0)+1
  const grade = missing ? partial : actual===expected ? pass : fail
  if (grade===pass) return
  r.issues.push({rule,field:key,stage,actual,expected,grade,...more})
  if (Object.hasOwn(r.components,key)) r.components[key] = worst(r.components[key],grade)
  else if (key==='total' || missing) r.arithmetic = worst(r.arithmetic,grade)
  else r.coverage = worst(r.coverage,grade)
}

function push(map,key,item) {
  if (!map.has(key)) map.set(key,[])
  map.get(key).push(item)
}
const add = calls => {
  const u = {total:0,carried:0,write:0,fresh:0,output:0}
  for (const {counts,total} of calls) {
    kinds.forEach((k,i) => { u[k] += counts[i] })
    u.total += total
  }
  return u
}
function compareUsage(r,counts,stage,scope,usage,expected,more) {
  for (const key of fields) {
    compare(r,counts,stage,scope+(key==='total'?'-total':'-component'),key,usage[key],expected[key],more)
  }
}

const idOf = (codex,call) => codex ? call.evidence?.responseId : call.id

const counterComponents = {
  cache_read_input_tokens:'carried', cache_creation_input_tokens:'write',
  input_tokens:'fresh', cached_input_tokens:'carried', cache_write_input_tokens:'write',
  output_tokens:'output', reasoning_output_tokens:'reasoning'
}

function readIssue(r,finding) {
  const {rule,field,line,scope,calculated,reported} = finding
  const incomplete = ['legacy-counter','missing-counter','missing-count','incomplete-line',
    'call-history-unavailable','copied-id','usage-from-iteration'].includes(rule)
  const grade = incomplete ? partial : fail
  r.issues.push({rule,field,line,scope,grade,...(calculated!=null && {actual:calculated,expected:reported})})
  if (rule.endsWith('-component-mismatch') && Object.hasOwn(counterComponents,field)) {
    r.components[counterComponents[field]] = fail
  } else if (field==='output_tokens_details.thinking_tokens') {
    r.components.thinking = worst(r.components.thinking,grade)
  } else if (rule==='cache-creation-mismatch' || field?.startsWith('cache_creation.')) {
    r.components.write = worst(r.components.write,grade)
  } else {
    r.coverage = worst(r.coverage,grade)
  }
}

const scope = (provider,trace,id) => JSON.stringify([provider,provider==='Codex' ? trace : null,id])

// Where each logged call is counted. Claude Code copies answers of an earlier session into
// the log of the one that continues it, so its calls are looked up across all logs.
function countedCalls(entries) {
  const counted = new Map()
  for (const e of entries) for (const t of e.turns) for (const c of t.calls) {
    push(counted,scope(e.provider,e.id,idOf(e.provider==='Codex',c)),e.id)
  }
  return counted
}

// Indexes point back into the same snapshot. Keep rejected-only traces too.
// Trace-wide read failures can invalidate coverage even without a surviving line.
export function verify(entries,findings,logs=[],now=Date.now()) {
  const groups = new Map()
  function group(provider,id) {
    const key = JSON.stringify([provider,id])
    if (!groups.has(key)) groups.set(key,{provider,id,...result(provider),turns:[],compared:{}})
    return groups.get(key)
  }

  const byLine = new Map()
  for (const finding of findings) {
    const r = group(finding.provider,finding.trace)
    readIssue(r,finding)
    if (!finding.line) continue
    if (!byLine.has(r)) byLine.set(r,new Map())
    push(byLine.get(r),finding.line,finding)
  }

  const counted = countedCalls(entries), logOf = new Map(), originals = new Set()
  for (const log of logs) {
    logOf.set(group(log.provider,log.id),log)
    for (const call of log.calls.values()) if (!call.copied) originals.add(scope(log.provider,log.id,call.id))
  }
  // The calls of a turn that belong here: not the ones counted in another session's log.
  const own = (r,turn) => turn.calls.filter(c => {
    const places = counted.get(scope(r.provider,r.id,c.id))
    return !places || places.includes(r.id)
  })

  const checked = [] // One per turn: what the second reader says about it.
  entries.forEach((entry,entryIndex) => {
    const r = group(entry.provider,entry.id), log = logOf.get(r), codex = entry.provider==='Codex'
    const counts = r.compared[entryIndex] = {}
    const here = []
    entry.turns.forEach((turn,index) => {
      const t = {...result(entry.provider),entryIndex,index,lines:[]}
      const raws = turn.calls.map(c => log?.calls.get(idOf(codex,c)))
      const home = raws.find(Boolean)?.turn, expected = home && own(r,home)
      turn.calls.forEach((call,i) => {
        const raw = raws[i], id = idOf(codex,call)
        t.lines.push(...(call.evidence?.lines ?? [call.evidence?.line].filter(Boolean)))
        // An old Codex log has no record per call, so there is nothing to compare.
        if (!raw && (!log || !id)) {
          if (!t.issues.length) t.issues.push({rule:'missing-source',stage:'call',grade:partial})
          insufficient(t)
          return
        }
        const line = raw?.line ?? t.lines.at(-1), at = {line,turn:index+1,call:i+1}
        const places = counted.get(scope(entry.provider,entry.id,id))
        compare(t,counts,'call','call-count','times counted',places.length,raw ? 1 : 0,at)
        if (!raw) return
        // A copied answer counts in the session that asked for it.
        if (raw.copied && originals.has(scope(entry.provider,entry.id,id))) {
          t.coverage = fail
          t.issues.push({rule:'wrong-session',stage:'call',grade:fail,...at})
        }
        compareUsage(t,counts,'call','source',call.usage,add([raw]),at)
        compare(t,counts,'call','source-component',codex?'reasoning':'thinking',codex ? call.usage.reasoning : call.thinkingTokens,raw.thinking,at)
        compare(t,counts,'call','tool-count','tool calls',call.tools.length,raw.tools,at)
        compare(t,counts,'turn','wrong-turn','turn','turn '+(index+1),raw.turn===home ? 'turn '+(index+1) : 'another turn',at)
      })
      if (!turn.calls.length) {
        insufficient(t)
        t.issues.push({rule:'no-calls',grade:partial})
        compareUsage(t,counts,'turn','turn',turn.usage,add([]),{turn:index+1})
      } else if (home) {
        const at = {line:expected[0]?.line,turn:index+1}
        compareUsage(t,counts,'turn','turn',turn.usage,add(expected),at)
        compare(t,counts,'turn','turn-time','start',turn.start,home.start,at)
        compare(t,counts,'turn','turn-time','end',turn.end,home.end,at)
      }
      if (!t.issues.length) t.passed.push('call','turn')
      const split = outputParts(entry,turn)
      Object.assign(t,split)
      if (split.invalid || !validCount(t.answer) || !validCount(t.work)) {
        t.components.work = t.components.answer = fail
        t.issues.push({rule:'invalid-output-allocation',grade:fail})
      }
      r.issues.push(...t.issues)
      for (const line of t.lines) {
        for (const finding of byLine.get(r)?.get(line) ?? []) readIssue(t,finding)
      }
      // What the conversation page must print: the log's own counts, in the log's own turns.
      t.log = (expected ?? []).map(c => [...c.counts,c.total,c.tools])
      r.turns.push(t)
      here.push({ entry, entryIndex, turn, r, start:home?.start ?? turn.start, end:home?.end ?? turn.end, calls:expected ?? [], known:home || !turn.calls.length })
      r.arithmetic = worst(r.arithmetic,t.arithmetic)
      r.coverage = worst(r.coverage,t.coverage)
      for (const k in t.components) r.components[k] = worst(r.components[k],t.components[k])
    })
    checked.push(...here)
    if (!here.length || !here.every(t => t.known)) return
    const more = {entryIndex}, before = r.issues.length
    compareUsage(r,counts,'conversation','entry',entry.usage,add(here.flatMap(t => t.calls)),more)
    compare(r,counts,'conversation','entry-time','start',entry.start,here[0].start,more)
    compare(r,counts,'conversation','entry-time','end',entry.end,here.at(-1).end,more)
    if (before===r.issues.length) r.passed.push('conversation')
  })

  // A call in the log that no conversation counts.
  for (const [r,log] of logOf) for (const call of log.calls.values()) {
    if (counted.has(scope(log.provider,log.id,call.id))) continue
    const near = checked.find(t => t.r===r && call.turn.calls.some(c => c!==call && t.calls.includes(c)))
    r.coverage = fail
    r.issues.push({rule:'call-count',field:'times counted',stage:'call',line:call.line,actual:0,expected:1,grade:fail,...(near && {entryIndex:near.entryIndex})})
  }
  conversations(checked)
  periods(entries,checked,now)

  for (const r of groups.values()) {
    if (!r.turns.length) insufficient(r)
    for (const t of r.turns) {
      t.coverage = r.coverage
      finish(t)
    }
    finish(r)
  }
  return [...groups.values()]
}

// A pause of 15 minutes, and nothing else, starts a new conversation.
const split = together => together ? 'one conversation' : 'two conversations'
function conversations(checked) {
  const logs = new Map()
  for (const t of checked) push(logs,t.r,t)
  for (const [r,turns] of logs) {
    turns.sort((a,b) => a.start-b.start)
    turns.slice(1).forEach((t,i) => {
      if (!t.calls.length) return
      const before = turns[i]
      compare(r,r.compared[t.entryIndex],'conversation','wrong-conversation','conversation',split(before.entryIndex===t.entryIndex),split(t.start-before.end < IDLE_GAP),
        {entryIndex:t.entryIndex,line:t.calls[0].line})
    })
  }
}

// Day and Summaries show parts of conversations by the day or period of each turn's start.
function periods(entries,checked,now) {
  function check(stage,expected,shown,sum) {
    const parts = new Map()
    for (const t of expected) push(parts,t.entryIndex,t)
    let total = 0
    for (const [entryIndex,turns] of parts) {
      const r = turns[0].r, usage = shown.get(entries[entryIndex]) ?? add([])
      compareUsage(r,r.compared[entryIndex],stage,stage,usage,add(turns.flatMap(t => t.calls)),{entryIndex,time:turns[0].start})
      total += usage.total
    }
    // A wrong part is already reported at its own conversation. Do not blame the others for it.
    for (const [entryIndex,turns] of parts) {
      compare(turns[0].r,turns[0].r.compared[entryIndex],stage,stage+'-sum','all conversations together',sum,total,{entryIndex,time:turns[0].start})
    }
  }
  const logged = checked.filter(t => t.calls.length), days = new Map()
  for (const t of logged) push(days,new Date(t.start).toDateString(),t)
  for (const [day,turns] of days) {
    const shown = dayStats(entries,new Date(day))
    check('day',turns,new Map(shown.cards.map(c => [c.entry,c.usage])),shown.usage.total)
  }
  for (const name of [...presets,'This month']) {
    const range = resolveWindow(name,entries,now)
    check('summary',logged.filter(t => t.start>=range.from && t.start<range.to),
      new Map(rankConversations(entries,range).map(c => [c.entry,c.usage])),summarize(entries,range,{claude:[],codex:[]}).usage.total)
  }
}
