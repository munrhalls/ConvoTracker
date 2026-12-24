# Tests

**The trace is the source of truth.** Every expected number comes from the raw log lines. The second readers, [log-claude.mjs](../log-claude.mjs) and [log-codex.mjs](../log-codex.mjs), read them on their own and share no code with the app's readers, so the app never checks itself. They also run in the app: [which check guards which number](disqualification.md). Official docs and other tools can confirm what a log field means. They never supply an expected number.

Run `node --test` from the repository root with Node 22.23 or later. No dependencies or account are needed.

| Folder | What it checks |
| --- | --- |
| `claude/`, `codex/` | How each provider's log lines are read: calls, turns, tools, limits, damaged records. Each provider has its own log format. |
| `shared/` | [truth](shared/truth.test.mjs): every call, turn, conversation, day and summary equals the log lines. [disqualify](shared/disqualify.test.mjs): one planted mistake per check, for each tool. [estimate](shared/estimate.test.mjs): usage. Also grades, summaries, notes, call history and reload. |
| `pages/` | What each page shows, and who may ask the server for it. |
| `os/` | The real app as a process on this system: folders, difficult names, open and locked files, a used port, and the status line commands in each shell. |
| `browser/` | Every screen in real browser engines. Skipped unless you name the browsers. CI always runs it. |
| `local/` | The same comparison over every log on this computer. Skipped without logs, so CI skips it. Safe while a session is writing its log. |

A new log shape gets a small made-up trace in `claude/` or `codex/`, never a copy of private text.

## Usage: tokens × price

[usage-by-hand.mjs](usage-by-hand.mjs) is the second calculator. It works from the raw log lines, shares no code with `estimate.mjs`, and has the official prices typed again. For Codex it uses another official list than the app: OpenAI's API prices in dollars, which are 1/25 of the credits on every line.

- `shared/estimate.test.mjs` compares every price, and the usage of the fixtures. It also holds the published proof to what the pages say about it.
- `pages/summaries.test.mjs` shows one day on Day and on Summaries and expects the same rows, shares and tables. The shares, tables and advice of longer periods are calculated by hand beside each test.
- `local/summaries.test.mjs` does the same for every day in the logs on this computer, for both tools and for each, and compares order and shares with the raw log lines. On 24 December 2026: 31 days, 1,766 rows, 0 differences.
- `local/usage.test.mjs` compares every call on this computer. Where the author's logs are, it also finds every window of the published proof again.

On 24 December 2026: 11,569 Claude Code calls and 2,590 Codex calls, 0 differences, all 11 windows found. 34 mistakes were planted in `estimate.mjs`, one at a time. The tests before this missed 14, these miss none.

These tests prove the arithmetic and the prices. That price is the right guide to a limit is shown by the windows, and can only be shown by a real limit.

## Browsers

These tests need Playwright. It is not a dependency of the app, and `node_modules/` stays out of Git.

```bash
npm install --no-save --prefix . playwright
npx playwright install chromium firefox webkit
BROWSERS="chromium firefox webkit" node --test tests/browser/browser.test.mjs
```

An installed browser based on Chromium, such as Opera, runs the same tests:

```bash
BROWSERS=chromium BROWSER_PATH=/usr/bin/opera node --test tests/browser/browser.test.mjs
```

Playwright cannot open Safari itself. On a Mac, Safari's own driver runs a shorter check, without Playwright:

```bash
sudo safaridriver --enable
DRIVER=safaridriver node --test tests/browser/webdriver.test.mjs
```

Vivaldi does not start under Playwright either. Use the ChromeDriver of its Chromium version, name the browser in `CAPABILITIES`, and add `--disable-vivaldi` so that the driver sees the page.

They use made-up logs and write nothing to disk. They check that every screen fits at 960, 1024, 1280 and 1920px without errors, and that Back, notes, the keyboard, date and time fields and Windows high contrast work. On Linux, `npx playwright install-deps` adds the system libraries WebKit needs.

## What the evidence pages say about the tests

The advanced part of both “How do you know?” pages is drawn by `evidence-tests.mjs`. Each claim names its test, and `pages/evidence-tests.test.mjs` fails when that test is gone, skipped or checks nothing. The measured figures are from 23 Dec 2026 and do not update themselves:

- **Mistakes:** 100 single changes at random places (such as `+` to `-`, or a skipped `continue`) in the six files that make the numbers, each in a temporary copy. 85 failed a test or never finished. For the other 15, all token numbers of a frozen copy of the real logs were compared: 13 changed none, 2 did. Those two now have tests.
- **Repeats:** 200 runs of all tests except `local/`, 50 in each of four time zones, and 10 runs of `local/`. All passed. They also pass with the date moved by -200, 45, 100 and 400 days, and without internet.

Measure again before changing a figure. `node tests/plant.mjs` plants the listed wrong numbers on the screens and must catch all. `node tests/plant.mjs 99 40 app.mjs conversation.mjs` tries 40 random places. The comparison of missed mistakes with real logs was a separate script.

## Fixtures

The four JSONL files are reduced extracts of local CLI sessions. The extraction kept the original usage objects and available Codex counters, replaced identifiers consistently, shifted timestamps, removed unrelated events and stripped prompts, replies, paths, tool names and arguments. Line numbers refer to the files being parsed, starting at 1. Mutations exist only in memory.

| Check | Inspect |
| --- | --- |
| Single Codex call | [Line 3](fixtures/single.jsonl#L3) has a response ID, usage and a cumulative counter. |
| Missing Codex call | In [the tool loop](fixtures/tools.jsonl#L6-L8), deleting line 6 leaves the next counter ahead of the accepted calls. |
| Claude streaming | [Lines 2–3](fixtures/claude/stream.jsonl#L2-L3) share a message ID but have distinct fragment UUIDs. Both lines contribute content to one call. |
| Copied history | [Fork line 2](fixtures/claude/fork.jsonl#L2-L3) repeats the stream message. Line 3 introduces a new one. Only the new call adds usage. |

The local `/entries` response includes each accepted call's `evidence` and a separate `readFindings` list so that rejected lines remain visible even if no entry survives. Usage is the original parsed JSON value. Whitespace and source byte formatting are not preserved. Findings are observations, not verification grades.

A Claude call without a prompt can be legitimate automation. It is counted with an orphan finding. A Codex record for another turn is excluded. Unknown token fields keep the recognized counts and raise a finding. Conflicting identities retain the first accepted usage. Zero Claude records are flagged and excluded as before.

A cumulative mismatch can indicate missing history or a truncated extract. The history check below can flag a missing final call even when no later counter survives. These checks cover source reading only. They cannot establish billing accuracy or provider completeness.

## Missing calls across reloads

Run `node tests/shared/observed.test.mjs` to exercise deletion, replacement, recovery, copied history and invalid storage in temporary directories. The tests leave your logs and call history alone.

After a successful scan, TokenCostLens remembers the provider, trace ID and call ID in `data/observed-calls.json` on this computer. The file is outside Git and contains no prompts, answers or token counts. Claude message IDs are checked across copies. Codex response IDs are checked within their trace.

A missing ID produces a `missing-observed-call` finding until it returns, including after restarts. Open the warning on Day or Summaries to inspect the IDs on About. The warning covers all logs. Removing old logs or rejecting a malformed record can also trigger it. Totals always use the current scan.

Coverage is partial. The first scan establishes a baseline. Calls never seen, legacy calls without stable IDs and changes that preserve an ID are outside this comparison. An unreadable history produces a warning. Removing the history file starts a new baseline and loses prior evidence.

## Codex component counters

Run `node tests/codex/read.test.mjs`. In [the one-token test](codex/read.test.mjs), the total stays at 13,484 and two findings identify the disputed cached input. The frozen [source line](fixtures/single.jsonl#L3) stays unchanged.

For each matched modern record, the reader accumulates accepted calls in two scopes. A new task resets the turn. The thread continues across tasks. Each scope compares input (fresh + cached + cache writes), cached input, cache writes, output, reasoning and total against the corresponding provider counters. Reasoning is included in output.

The local `/entries` response keeps both counter snapshots in `call.evidence.turn` and `call.evidence.thread`. A disagreement in `readFindings` names the scope, field, physical line, calculated value and reported value. A mismatch can reflect an earlier missing record. Missing or invalid counters and unfamiliar token fields have separate findings. An absent optional source count is flagged even if its display default of zero agrees with the counters.

These counters share a source with the calls. Consistent errors in both can escape detection. Legacy quota events keep their weaker total-only comparison and legacy finding. This check issues no verification grade.

## Claude component checks

The reader checks the first accepted usage per message and keeps all matching fragment lines. The one-hour and five-minute cache counts must sum to cache creation when both are present. A partial sum can still prove an excess. All 9,792 distinct calls in a local sample had both fields and matched. This supports the rule for the observed schema only. Missing cache counts or details raise `missing-count`. A default zero is not evidence of zero.

Thinking is part of output. An excess raises `invalid-split` and stays in raw evidence only. Missing thinking raises `missing-count`. Neither case changes reported output or proves an answer count. Even measured thinking leaves an inferred split between tool use and answers. These checks cover message usage, without assuming that iterations are additive or issuing grades.

## Confirmation from another tool

On 21 Dec 2026 ccusage 20.1.4 read the same Claude fixtures. It agreed on a single message and counted a repeated one twice (+107,371 tokens per copy). It returned nothing for modern Codex records. This confirms how the fields are read. No test depends on it.

## Token conservation and grades

Run `node tests/shared/grades.test.mjs` for all 120 balanced one-token transfers, aggregate mutations, missing evidence and output splits, and `node tests/shared/summary.test.mjs` for midnight, clock changes, presets and rankings. Day and Summary assign calls and tools to the start of their turn, including the lower bound and excluding the upper bound. Day ends at the next local midnight. Entry counts and full active durations belong to the day the entry started. A continuation shares the original entry note and turn numbers.

The local `/entries` snapshot includes `accuracy` grouped by provider and trace ID. Each turn points to `entries[entryIndex].turns[index]` in that snapshot. Its lines refer to the original call evidence, including merged fragments. `passed` records successful checks and `issues` retains exceptions. Check `readFindings` for the full reader diagnostics, including records without an entry.

- `arithmetic` compares totals with the second reader's counts at each level. `components` grades each displayed bucket the same way. Codex fresh input excludes reads and writes. Claude adds them to input. Reasoning and thinking are subsets of output.
- `Verified` applies only to a supported check. `Partial` indicates insufficient evidence. `Disqualified` indicates a failed check. An individual component can agree while another fails.
- `coverage` stays partial even with clean history. Trace-wide coverage failures affect all turns. `total` combines coverage and arithmetic. `anatomy` also requires the components. Work and answer remain estimates, so neither top-level claim can currently earn Verified. Token counts do not establish monetary cost.

## Comparing repeated counts

See the iteration tests in `claude/read.test.mjs` and the adjacent-event tests in `codex/read.test.mjs`.

For Claude Code, a single complete `message` iteration and its enclosing usage describe the same message. A difference in input, output, cache read or cache creation raises `iteration-component-mismatch` on the first accepted fragment. Inspect both values in Original usage. The affected component and anatomy are Disqualified. The tracker keeps the enclosing counts and grades arithmetic separately. Missing, unfamiliar or multiple iterations supply no comparison. Existing count validation still applies.

For modern Codex, an immediately following `event_msg` of type `token_count` may be a quota update. Its `info.last_token_usage` has no proven link to the response. When both sides have complete input, cached input, output, reasoning and total counts, the call proof shows any differing event values and their line. This diagnostic never changes grades or usage. The tests insert synthetic events into a sanitized trace.

Silence can mean equal counts or no eligible comparison. A shared error can survive both checks. A final call missing before the first scan can still go undetected.
