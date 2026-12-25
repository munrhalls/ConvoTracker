import { bar } from './how-it-works.mjs'

// The first screen. costs-page.mjs fills it.
export const costsShell = () => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>TokenCostLens</title>
<meta name="description" content="See what your Claude Code and Codex CLI work cost: by conversation, turn and AI call. Runs only on your computer.">
<link rel="icon" href="/icon.svg" type="image/svg+xml"><link rel="stylesheet" href="/costs.css"><link rel="stylesheet" href="/topbar.css"><script type="module" src="/costs-page.mjs"></script></head><body>
${bar('Costs')}<main id="costs"><p class="wait" role="status">Reading your logs…</p><noscript>This page needs JavaScript. Turn it on and reload.</noscript></main></body></html>`
