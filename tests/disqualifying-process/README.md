# Checking the readers

Run `node tests/disqualifying-process/read.test.mjs` from the repository root with Node 22.23 or later. Each test names the failure it detects. No account, dependencies or private logs are required.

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

Run `node tests/disqualifying-process/observed.test.mjs` to exercise deletion, replacement, recovery, copied history and invalid storage in temporary directories. The tests leave your logs and call history alone.

After a successful scan, ConvoTracker remembers the provider, trace ID and call ID in `data/observed-calls.json` on this computer. The file is outside Git and contains no prompts, answers or token counts. Claude message IDs are checked across copies. Codex response IDs are checked within their trace.

A missing ID produces a `missing-observed-call` finding until it returns, including after restarts. Open the warning on Day or Summaries to inspect the IDs on About. The warning covers all logs. Removing old logs or rejecting a malformed record can also trigger it. Totals always use the current scan.

Coverage is partial. The first scan establishes a baseline. Calls never seen, legacy calls without stable IDs and changes that preserve an ID are outside this comparison. An unreadable history produces a warning. Removing the history file starts a new baseline and loses prior evidence.

## Codex component counters

Run `node tests/disqualifying-process/read.test.mjs`. In [the one-token test](read.test.mjs#L153-L162), the total stays at 13,484 and two findings identify the disputed cached input. The frozen [source line](fixtures/single.jsonl#L3) stays unchanged.

For each matched modern record, the reader accumulates accepted calls in two scopes. A new task resets the turn. The thread continues across tasks. Each scope compares input (fresh + cached + cache writes), cached input, cache writes, output, reasoning and total against the corresponding provider counters. Reasoning is included in output.

The local `/entries` response keeps both counter snapshots in `call.evidence.turn` and `call.evidence.thread`. A disagreement in `readFindings` names the scope, field, physical line, calculated value and reported value. A mismatch can reflect an earlier missing record. Missing or invalid counters and unfamiliar token fields have separate findings. An absent optional source count is flagged even if its display default of zero agrees with the counters.

These counters share a source with the calls. Consistent errors in both can escape detection. Legacy quota events keep their weaker total-only comparison and legacy finding. This check issues no verification grade.
