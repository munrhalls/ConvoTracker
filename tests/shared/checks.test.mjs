import { test } from 'node:test'
import assert from 'node:assert/strict'
import { failedChecks } from '../../checks.mjs'

const issue = (rule,line,grade='Disqualified') => ({ rule, line, grade })

test('a failure shows on its own conversation, and on all when it has no turn',()=>{
  const turns = [{ entryIndex:0, index:0, issues:[issue('orphan-usage',4)] },{ entryIndex:0, index:1, issues:[] },{ entryIndex:1, index:0, issues:[issue('missing-source',9,'Partial')] }]
  const placed = { turns, issues:[issue('orphan-usage',4)] }
  assert.deepEqual([failedChecks(placed,0),failedChecks(placed,0,[1]),failedChecks(placed,1)].map(l=>l.length),[1,0,0])
  const loose = { turns, issues:[issue('orphan-usage',4),issue('invalid-json',7)] }
  assert.deepEqual(failedChecks(loose,1).map(i=>i.rule),['invalid-json'])
  assert.deepEqual(failedChecks(undefined,0),[])
})
