import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'

// One person made the app, so its text never says "we".
const root = new URL('../../', import.meta.url)
const plural = /(?<![-\w])(we|us|our|ours|ourselves|let[’']s)(?![-\w])/i

// The Codex pages are kept as designs. The app serves these files.
const served = ['design/evidence/01-evidence.html', ...[960,1200,1280,1400].map(w => `design/how-it-works/${w}/how-it-works.html`)]

test('app text has no "we"', () => {
  const found = [...readdirSync(root).filter(f => /\.(mjs|html|txt)$/.test(f)), ...served].flatMap(file =>
    readFileSync(new URL(file, root), 'utf8').replaceAll("'We'", '').replaceAll('en-US', '')
      .split('\n').flatMap((line, i) => plural.test(line) ? [`${file}:${i + 1} ${line.match(plural)[0]}`] : []))
  assert.deepEqual(found, [])
})
