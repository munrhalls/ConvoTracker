import { sum } from './usage.mjs'
import { validCount } from './read-evidence.mjs'
import { outputParts } from './summary.mjs'

const pass = 'Verified', partial = 'Partial', fail = 'Disqualified'
const fields = ['total','fresh','carried','write','output','reasoning']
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

function compare(r,rule,key,actual,expected,line) {
  const missing = actual == null || expected == null
  const grade = missing ? partial : validCount(actual) && actual===expected ? pass : fail
  if (grade===pass) return
  r.issues.push({rule,field:key,line,actual,expected,grade})
  if (key==='total') r.arithmetic = worst(r.arithmetic,grade)
  else r.components[key] = worst(r.components[key],grade)
}

function balance(r,scope,usage,items) {
  const expected = sum(items)
  const before = r.issues.length
  for (const key of fields) {
    compare(r,scope+(key==='total'?'-total':'-component'),key,usage[key],expected[key])
  }
  if (before===r.issues.length) r.passed.push(scope+'-sum')
}

function source(r,call,codex,seen) {
  const {usage:u,line,lines,responseId} = call.evidence ?? {}
  const refs = codex ? [line] : lines
  const id = codex ? responseId : call.id
  if (id && seen.has(id)) {
    r.coverage = fail
    r.issues.push({rule:'duplicate-id',line:refs?.[0],grade:fail})
  }
  if (id) seen.add(id)
  if (!u || !refs?.length || !refs.every(n=>Number.isSafeInteger(n) && n>0)) {
    r.issues.push({rule:'missing-source',grade:partial})
    insufficient(r)
    return
  }
  r.lines.push(...refs)
  const carried = codex ? u.cached_input_tokens : u.cache_read_input_tokens
  const write = codex ? u.cache_write_input_tokens : u.cache_creation_input_tokens
  const fresh = codex ? u.input_tokens-carried-write : u.input_tokens
  const total = codex ? u.total_tokens : fresh+carried+write+u.output_tokens
  const expected = {fresh,carried,write,output:u.output_tokens,total,
    reasoning:codex ? u.reasoning_output_tokens : 0}
  for (const key of fields) {
    const value = expected[key]
    compare(r,key==='total'?'source-total':'source-component',key,call.usage[key],
      Number.isNaN(value) ? undefined : value,refs[0])
  }
  if (!codex) {
    const thinking = u.output_tokens_details?.thinking_tokens
    compare(r,'source-component','thinking',call.thinkingTokens,thinking,refs[0])
  }
  const subset = codex ? call.usage.reasoning : call.thinkingTokens
  if (subset > call.usage.output) {
    r.components[codex?'reasoning':'thinking'] = fail
    r.issues.push({rule:'output-overlap',line:refs[0],grade:fail})
  }
  const {fresh:f,carried:c,write:w,output,total:t} = call.usage
  compare(r,'exclusive-sum','total',f+c+w+output,t,refs[0])
}

const counterComponents = {
  cache_read_input_tokens:'carried', cache_creation_input_tokens:'write',
  input_tokens:'fresh', cached_input_tokens:'carried', cache_write_input_tokens:'write',
  output_tokens:'output', reasoning_output_tokens:'reasoning'
}

function readIssue(r,finding) {
  const {rule,field,line,scope} = finding
  const incomplete = ['legacy-counter','missing-counter','missing-count','incomplete-line',
    'call-history-unavailable','copied-id','usage-from-iteration'].includes(rule)
  const grade = incomplete ? partial : fail
  r.issues.push({rule,field,line,scope,grade})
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

// Indexes point back into the same snapshot. Keep rejected-only traces too.
// Trace-wide read failures can invalidate coverage even without a surviving line.
export function verify(entries,findings) {
  const groups = new Map(), claudeIds = new Set()
  function group(provider,id) {
    const key = JSON.stringify([provider,id])
    if (!groups.has(key)) groups.set(key,{provider,id,...result(provider),turns:[]})
    return groups.get(key)
  }

  const seen = new Map()
  const byLine = new Map()
  for (const finding of findings) {
    const r = group(finding.provider,finding.trace)
    readIssue(r,finding)
    if (!finding.line) continue
    if (!byLine.has(r)) byLine.set(r,new Map())
    const lines = byLine.get(r)
    if (!lines.has(finding.line)) lines.set(finding.line,[])
    lines.get(finding.line).push(finding)
  }
  entries.forEach((entry,entryIndex) => {
    const r = group(entry.provider,entry.id)
    const codex = entry.provider==='Codex'
    if (!seen.has(r)) seen.set(r,codex ? new Set() : claudeIds)
    entry.turns.forEach((turn,index) => {
      const t = {...result(entry.provider),entryIndex,index,lines:[]}
      for (const call of turn.calls) source(t,call,codex,seen.get(r))
      if (!turn.calls.length) {
        insufficient(t)
        t.issues.push({rule:'no-calls',grade:partial})
      }
      if (t.arithmetic===pass) t.passed.push('source-total','exclusive-sum')
      if (!t.issues.length) t.passed.push('source-components')
      balance(t,'turn',turn.usage,turn.calls)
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
      r.turns.push(t)
      r.arithmetic = worst(r.arithmetic,t.arithmetic)
      r.coverage = worst(r.coverage,t.coverage)
      for (const k in t.components) r.components[k] = worst(r.components[k],t.components[k])
    })
    balance(r,'entry',entry.usage,entry.turns)
  })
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
