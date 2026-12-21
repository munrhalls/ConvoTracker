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

## Claude component checks

The reader checks the first accepted usage per message and keeps all matching fragment lines. The one-hour and five-minute cache counts must sum to cache creation when both are present. A partial sum can still prove an excess. All 9,792 distinct calls in a local sample had both fields and matched. This supports the rule for the observed schema only. Missing cache counts or details raise `missing-count`. A default zero is not evidence of zero.

Thinking is part of output. An excess raises `invalid-split` and stays in raw evidence only. Missing thinking raises `missing-count`. Neither case changes reported output or proves an answer count. Even measured thinking leaves an inferred split between tool use and answers. These checks cover message usage, without assuming that iterations are additive or issuing grades.

## Independent fixture comparison

One-time replay with ccusage 20.1.4 on Node 22.23.2. CI checks the [frozen Claude differences](reference.test.mjs) without installing a CLI. Run from the repository root in Bash to refresh the comparison. Each offline process sees a temporary home populated only with sanitized fixtures.

```bash
set -eu
d=$(mktemp -d)
npm install --prefix "$d/cli" --ignore-scripts --no-audit --no-fund ccusage@20.1.4
f=tests/disqualifying-process/fixtures
mkdir -p "$d/.claude/projects/sample" "$d/.codex/sessions/2020/01/01" "$d/unique/.claude/projects/sample"
cp "$f"/claude/{stream,fork}.jsonl "$d/.claude/projects/sample/"
head -2 "$f/claude/stream.jsonl" > "$d/unique/.claude/projects/sample/stream.jsonl"
for name in single tools; do
  cp "$f/$name.jsonl" "$d/.codex/sessions/2020/01/01/rollout-$name.jsonl"
done
cd "$d"
replay_usage() {
  env -i HOME="$1" PATH="$PATH" "$d/cli/node_modules/.bin/ccusage" "$2" daily --offline --timezone UTC --json
}
replay_usage "$d/unique" claude
replay_usage "$d" claude
replay_usage "$d" codex
```

Claude values below are fresh input, cache creation, cache read, output and total. Differences subtract ConvoTracker from the CLI.

| Sample | CLI | ConvoTracker | Difference |
| --- | --- | --- | --- |
| Stream lines 1–2 alone | 2 / 51160 / 9248 / 46961 / 107371 | 2 / 51160 / 9248 / 46961 / 107371 | 0 / 0 / 0 / 0 / 0 |
| Jan 1 stream | 4 / 102320 / 18496 / 93922 / 214742 | 2 / 51160 / 9248 / 46961 / 107371 | +2 / +51160 / +9248 / +46961 / +107371 |
| Jan 2 fork | 6 / 51371 / 227067 / 54557 / 333001 | 4 / 211 / 217819 / 7596 / 225630 | +2 / +51160 / +9248 / +46961 / +107371 |

The full CLI total is 547743 versus 333001 (+214742). Each excess equals one repeated message. ConvoTracker merges the stream fragments and excludes the copied fork history by message ID. The sanitized rows lack request IDs. This difference cannot establish behavior on original logs.

Codex returned an empty daily array for both modern `token_usage_record` files. ConvoTracker reads 13484 and 272312 respectively. A separate ten-token legacy `event_msg` / `token_count` control in the same directory returned ten. Modern Codex parity remains unresolved. Empty output supplies no comparable measurement. Neither comparison establishes completeness, thinking or answer attribution, or monetary cost.

## Token conservation and grades

Run `node tests/disqualifying-process/conservation.test.mjs` for the Warsaw midnight and DST probes, navigation, all 120 balanced one-token transfers, aggregate mutations, missing evidence and output splits. The Day test uses a stub document and sanitized data. Day and Summary assign calls and tools to the start of their turn, including the lower bound and excluding the upper bound. Day ends at the next local midnight. Entry counts and full active durations belong to the day the entry started. A continuation shares the original entry note and turn numbers.

The local `/entries` snapshot includes `accuracy` grouped by provider and trace ID. Each turn points to `entries[entryIndex].turns[index]` in that snapshot. Its lines refer to the original call evidence, including merged fragments. `passed` records successful checks and `issues` retains exceptions. Check `readFindings` for the full reader diagnostics, including records without an entry.

- `arithmetic` compares accepted totals with raw usage, exclusive sums and rollups. `components` grades each displayed bucket against source fields. Codex fresh input excludes reads and writes. Claude adds them to input. Reasoning and thinking are subsets of output.
- `Verified` applies only to a supported check. `Partial` indicates insufficient evidence. `Disqualified` indicates a failed check. An individual component can agree while another fails.
- `coverage` stays partial even with clean history. Trace-wide coverage failures affect all turns. `total` combines coverage and arithmetic. `anatomy` also requires the components. Work and answer remain estimates, so neither top-level claim can currently earn Verified. Token counts do not establish monetary cost.

## Comparing repeated counts

Run `node tests/disqualifying-process/redundancy.test.mjs` to exercise both readers.

For Claude Code, a single complete `message` iteration and its enclosing usage describe the same message. A difference in input, output, cache read or cache creation raises `iteration-component-mismatch` on the first accepted fragment. Inspect both values in Original usage. The affected component and anatomy are Disqualified. The tracker keeps the enclosing counts and grades arithmetic separately. Missing, unfamiliar or multiple iterations supply no comparison. Existing count validation still applies.

For modern Codex, an immediately following `event_msg` of type `token_count` may be a quota update. Its `info.last_token_usage` has no proven link to the response. When both sides have complete input, cached input, output, reasoning and total counts, the call proof shows any differing event values and their line. This diagnostic never changes grades or usage. The tests insert synthetic events into a sanitized trace.

Silence can mean equal counts or no eligible comparison. A shared error can survive both checks. A final call missing before the first scan can still go undetected.
