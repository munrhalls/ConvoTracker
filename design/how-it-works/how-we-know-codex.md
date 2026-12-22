# How do you know: the Codex "How it works" page

Basis for the "How do you know?" page (`../evidence/`). Checked 2026-12-22, adversarially: each claim was attacked with the smallest test that could prove it wrong.
Example trace: Codex conversation `01a2796b`, 282 lines. Every check prints counts and field names only, never trace text.
Re-run from the repo root: `node _project/working-memory/how-it-works-evidence/check-page.mjs <page-text>` and `check-probes.mjs`.

## Verdict

Every number on the page is correct. Every record and field shown exists in the trace. One claim was misleading (cache write 0) and four labels were slightly off. All five were corrected in the design in PR #10.

## Confirmed

| Claim on the page | How it was tested | Result |
|---|---|---|
| 282 trace lines, model `gpt-6.3-astra` | Count lines; collect every `model` value | 282; one model only |
| Section 1 shows every record type in the trace | List all 17 record kinds in the trace; compare with the page's 17 skeletons | No kind missing, none invented |
| Field skeletons are real | Union of key paths per record kind, compared both ways with the page | 17 of 17 exact: no field invented, none left out |
| Turn table, AI call counts, all totals | Run the app's `parseCodex` on the trace | All 7 turns, 36 calls and 1,015,461 tokens match; 0 parser findings |
| Turn 4 calls, their % and tool labels | Same | 12 of 12 match (exec ×9, ask the user, sleep ×2; call 12 has no tool) |
| AI call 12: 30,780 + 0 + 7,590 + 1,013 = 39,383; reasoning 42 | Same | Match; `total_tokens` equals the sum of the parts |
| "Calls 4–11" 216,167; "so far" and growth percentages | Recomputed | All match |
| 95.6 / 3.8 / 0.6 % token shares | Recomputed | 95.61 / 3.76 / 0.63 |
| Credit shares 40.9 / 32.1 / 27.0 % | cached×10 + new×200 + output×1,000 | 40.87 / 32.13 / 27.01 |
| Rates 200 / 10 / 1,000 credits per 1M; "1/20" | OpenAI Codex rate card, read 2026-12-22: "GPT-6.3 Astra … 200 credits, 10 credits, 1,000 credits" | Confirmed |
| Reasoning is inside output, never added again | OpenAI reasoning guide: reasoning tokens "are billed as output tokens"; reasoning ≤ output in all records | Confirmed |
| Our sums equal Codex's own running total (`thread_token_usage`) | Compared after every call, all six fields | 36 of 36 calls here; 2,721 of 2,721 in all local traces |
| Cached context is the earlier conversation, read again | Cached input of each call against the full input of the call before it | 35 of 35 follow-up calls re-read all but 3 to 19 tokens |
| "14×" | 309,632 / 21,562 | 14.36 |
| The cache was not lost between turns | Cached share of each turn's first call; gaps between turns | Turns 2–7 start ≥96.6% cached; longest gap 3.6 min |
| Cached context includes the instructions | Attack: the OpenAI caching guide says top-level `instructions` are not cached on GPT-6.2+. If true here, every call would pay the ~4,500-token base instructions as new input | Smallest new input of any call is 58 tokens, so the instructions are inside the cached part |
| A repeated call ID is counted once | Duplicate `response_id` across all 157 local Codex traces | 0 duplicates in 2,721 records; the code skips repeats |
| "Phase skips progress notes" | Assistant message phases in all traces | Only `commentary` (538) and `final_answer` (530); the code skips `commentary` |
| Turn end = `task_complete` time | Parsed end compared with `task_complete` timestamp | Equal in 7 of 7 |
| Quota reading: 5-hour and weekly | `rate_limits` windows | Only `codex`, 300 and 10,080 minutes |
| One conversation (no 15-minute gap) | Gaps between turns | Longest gap 3.6 min |

## Wrong or misleading (as found; corrected in PR #10)

| # | Page says | The truth | Weight |
|---|---|---|---|
| 1 | "Cache write 0", shown as a fact from the trace; New input = input − cached − write | Codex writes 0 in all 2,721 local records, in every conversation. OpenAI says GPT-5.6+ models do write caches and report them "when available". The Codex rate card says "Codex does not charge for cache writes." Each call re-reads what the previous call sent, so that text was stored. The 0 means "not reported", and the stored tokens sit inside New input | Medium |
| 2 | `task_started` timestamp → "When the turn started" | The app uses your prompt's time when there is one. `task_started` is only the fallback. In this trace they differ by 0.1 s at most | Low |
| 3 | Reasoning record: "Data: Only that it happened" | The record holds encrypted reasoning (15 of 15) and an empty summary (15 of 15). Only the app's reading is "that it happened" | Low |
| 4 | `function_call` arguments → "The command or path, first line only" | Here the 3 function calls are ask-the-user and sleep. Their arguments hold questions and a duration, which the app does not show. Only `exec` (a custom tool call) carries a command | Low |
| 5 | "A cached token counts 20 times less than a new input token" | The rate card prices credits. For plans without credits, "your plan limits still apply", and their weighting is not published. It is 20× fewer credits | Low |

## Accurate, with limits worth knowing

- Turn 1's settings record has no `effort` field (6 of 7 do). The app shows no effort for that turn.
- Turn 4 holds two prompts (the second answers the ask-the-user call). The app shows the first only.
- `token_count` is not counted. The app does compare its `last_token_usage` with the usage record just before it (7 adjacent pairs, all equal).
- The first call of the conversation is already 72% cached: the instructions and tools were cached by earlier sessions.

## Still unknown

- Whether Codex would ever record a non-zero cache write. Whether "does not charge for cache writes" means free or charged at the input rate. If free, the credit estimate counts New input too high.
