# ConvoTracker: desktop design (read this first)

Desktop only. No mobile. Three screens, one design (there are no older versions to look at).

## How to read it
1. Open a screen's PNG (`01-day.png` etc.). Red numbered dots mark the elements that have a build note.
2. Find the same number in `build-notes.md` (D1.. for Day, T1.. for Turn, S1.. for Summary).
3. For exact sizes, colours and spacing, open the screen's `.html`. It is the visual spec: static markup, no app logic, placeholder data. Build the real app to look the same.

| Screen | Image (with numbered markers) | Source |
|---|---|---|
| 1 Day: entries of one day, one entry opened to show its turns | `01-day.png` | `01-day.html` |
| 2 Turn: one turn (prompt, work, result, cost) | `02-turn.png` | `02-turn.html` |
| 3 Summary: any time window, three rankings | `03-summary.png` | `03-summary.html` |

Navigation: Day | Summary tabs. A turn row (Day or Summary) opens Turn. "‹ Day" goes back. Frame size 1280x800. Click behaviour and collapsed/expanded states are described in the notes, not drawn.

## Not designed yet
Trace page (opened from a trace in the Summary ranking), empty and error states, how a custom window is typed in, the Claude quota logging script, settings.

## Decisions in force
- Entry = one activity burst of one trace, split by an idle gap (default 15 min). Newest first.
- Reps = faint clock-aligned 30-minute labels only.
- Tokens only, never money (both providers are flat subscriptions).
- Quota = rolling 5 h window + weekly window, per provider, with time to reset. There is no daily quota.
- Week and Month are presets of the Summary window, not tabs. Default window = all time.
- Top 3 shown large in every ranking; the rest on "Show more", scrolling vertically.
- The app reads provider logs automatically on open. The only typed input is the optional "done" notes.
- Look: bg `#fafaf8`, ink `#1a1a1a`, Claude `#c4572b`, Codex `#1f7a5c`; token types: input `#2f6db5`, cache write `#8d6bc8`, cache read / cached `#c9ced6`, output `#e0891e`, reasoning `#a8610a`. Turn screen blocks: prompt `#f4efe3`, work white, result terminal `#14161a`. No other colours.

## Data facts (checked on the owner's machine, 2026-12-20)
- **Claude Code** transcripts: `~/.claude/projects/<project>/<session>.jsonl`. Assistant lines have `timestamp`, `effort`, `perTurnEffort`, `message.model`, `message.usage` (`input_tokens`, `cache_creation_input_tokens`, `cache_read_input_tokens`, `output_tokens`, `output_tokens_details.thinking_tokens`). Tool calls are `tool_use` blocks in `message.content`.
- **Codex** logs: `~/.codex/sessions/YYYY/MM/DD/rollout-*.jsonl`. `turn_context` has `model` and `effort`. `event_msg` / `token_count` has `info.total_token_usage` (running total) and `info.last_token_usage` (`input_tokens`, `cached_input_tokens`, `output_tokens`, `reasoning_output_tokens`; output includes reasoning), plus `rate_limits.primary` (`window_minutes` 300) and `rate_limits.secondary` (10080), each with `used_percent` and `resets_at` (Unix seconds).
- **Claude quota is not in the transcripts.** Claude Code passes `rate_limits.five_hour` and `rate_limits.seven_day` (`used_percentage`, `resets_at`) to the status-line command on stdin, for Pro/Max subscribers only, after the session's first API response, and each window may be missing. The owner's status line is currently unset, so a small status-line script must append each reading with a timestamp to a local log. Entries from before that log exists have no Claude quota bars.
- ChatGPT web chat has no usable data; Codex is the only ChatGPT source.
