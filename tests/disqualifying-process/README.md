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

A cumulative mismatch can indicate missing history or a truncated extract. A missing final call with no surviving counter and a wholly absent Claude response can escape detection. These checks cover source reading only. They cannot establish billing accuracy or provider completeness.
