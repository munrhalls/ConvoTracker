import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { about } from '../../about.mjs'
import { evidenceClaude, howItWorksClaude } from '../../claude-pages.mjs'
import { conversation, read } from '../../conversation.mjs'
import { compact } from '../../costs.mjs'
import { page } from '../../costs-page.mjs'
import { evidenceCodex } from '../../evidence-tests.mjs'
import { howItWorks } from '../../how-it-works.mjs'
import { research } from '../../research.mjs'
import { turnPage } from '../../turn.mjs'
import { claudeFixtures } from '../helpers.mjs'

// One person made the app, so its text never says "we".
const root = new URL('../../', import.meta.url)
const plural = /(?<![-\w])(we|us|our|ours|ourselves|let[’']s)(?![-\w])/i

// The Codex pages are kept as designs. The app serves these files.
const served = ['README.md', 'site/index.html', 'site/run.sh', 'site/run.ps1', 'site/site.js', 'design/evidence/01-evidence.html', ...[960,1200,1280,1400].map(w => `design/how-it-works/${w}/how-it-works.html`)]

test('app text has no "we"', () => {
  const found = [...readdirSync(root).filter(f => /\.(mjs|html|txt)$/.test(f)), ...served].flatMap(file =>
    readFileSync(new URL(file, root), 'utf8').replaceAll("'We'", '').replaceAll('en-US', '')
      .split('\n').flatMap((line, i) => plural.test(line) ? [`${file}:${i + 1} ${line.match(plural)[0]}`] : []))
  assert.deepEqual(found, [])
})

const [entry] = await claudeFixtures(), words = html => html.replace(/<style>[\s\S]*?<\/style>|<code>[\s\S]*?<\/code>|<pre>[\s\S]*?<\/pre>|<q[ >][\s\S]*?<\/q>/g,' ').replace(/<[^>]+>/g,' ').replaceAll('&lt;','<').replace(/\s+/g,' ')
const amounts = { Costs:page({ entries:compact([entry]), folders:{} },'#costliest/conversations/all'), Conversation:conversation(entry,read('',entry)), Turn:turnPage(entry,0), About:await about() }
const texts = { 'How it works':await howItWorks(), 'How it works, Claude Code':await howItWorksClaude(), Evidence:await evidenceCodex(), 'Evidence, Claude Code':evidenceClaude(), Research:research() }

test('no page gives advice, or says that dollars tell the limit', () => {
  for (const [name,html] of Object.entries({ ...amounts, ...texts })) {
    const text = words(html), says = found => assert.equal(text.match(found)?.[0],undefined,name)
    says(/you should|you could save|to save|use less|spend less|smaller model|cheaper model|start a new conversation|recommend|\btips?\b|best practice/i)
    says(/without AI|no AI was used/i)
    says(/(price|dollars?|cost)s? (explains?|follows?|decides?|sets?|is|are) (your|the) limit/i)
    says(/\d% of your (5-hour|weekly)? ?limit(?! cost)/i)
  }
  // Every screen with dollars says what they are not.
  for (const [name,html] of Object.entries({ ...amounts, 'How it works':texts['How it works'], Research:texts.Research })) assert.match(words(html),/not your bill and not your limit|Not your bill, not your limit/i,name)
})

test('dollars are never called usage, and cache read has one name', () => {
  for (const [name,html] of Object.entries(amounts)) assert.doesNotMatch(words(html).replaceAll('Background use',''),/\busage\b/i,name)
  for (const [name,html] of Object.entries({ ...amounts, ...texts })) assert.doesNotMatch(words(html),/cached context/i,name)
})
