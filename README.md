# ConvoTracker

ConvoTracker reads local conversation logs and shows token usage and observed quota changes. The first working path covers Codex Day and Turn. Claude Code, Summary and saving Done notes are pending.

## Run locally

From this directory with Node 22.23 or later, run `node server.mjs` and open [ConvoTracker](http://127.0.0.1:4317/). No install or import is needed. Opening or reloading the page reads `~/.codex/sessions`. Logs stay on this computer. Stop the server with Ctrl+C.

Choose a day, click the entry's metadata line to expand it, then click a turn. Use the arrows or chart to change turns. **‹ Day** returns to the expanded entry.

Run `node codex.test.mjs` to check the token sums and compaction counts against your local Codex logs.

Start with the [desktop design](design/desktop/README.md) and [build notes](design/desktop/build-notes.md).

## MVP progress

- [x] Check accounting on six real traces.
- [x] Read Codex logs automatically, expand a Day entry, open a Turn and return. HTTP and navigation checked in memory with real logs.
- [ ] **Next** — Verify the live localhost path and compare both views against the designs at 1280×800.
- [ ] Add Claude to the same path. Complete Day and Turn, including the Claude logger and persistent Done notes.
- [ ] Complete Summary with All time selected. Verify presets, navigation, totals and restart persistence on real logs. Document setup and commit locally.

**First browser check** — On 15 Dec 2026, Codex trace `01a2796b` has 36 calls in 7 turns totaling 1,015,461 tokens. Turn 4 has 12 calls and 309,632 carried + 0 cache write + 16,116 fresh + 2,083 output = 327,831 tokens. These are check values only.

## Accounting decisions

- Count each model call once. Codex cached input is part of input and reasoning is part of output. A repeated quota update can carry the same usage.
- Count Codex compactions once using `token_usage_record`. Its `thread_token_usage` includes them even when the `token_count` total stays flat. A standalone compaction occupies its own turn row. Within a prompted turn it appears as a Work step, preserving the prompt.
- Show observed quota changes only when readings are comparable. Concurrent traces can share a quota window.
- **Open discrepancy** — Claude trace `c14eefd6` has 735,568 tokens in distinct assistant calls and 1,386,906 in session usage. Use attributable calls for D5 and D6. Keep the difference unassigned unless the logs establish where it belongs.
