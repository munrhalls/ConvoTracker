# ConvoTracker

ConvoTracker reads local Claude Code and Codex conversations. Day and Turn show token usage, tool calls and observed quota changes. Summary ranks traces, turns and the six parts of token usage across both providers.

## Run locally

From this directory with Node 22.23 or later, run `node server.mjs` and open [ConvoTracker](http://127.0.0.1:4317/). No install or import is needed. Opening or reloading the page reads `~/.claude/projects` and `~/.codex/sessions`. Logs stay on this computer. The server reads every log once when it starts (a few seconds). After that a reload reads only the logs that changed. Stop the server with Ctrl+C.

**If Summary does nothing, About is missing or How it works shows an empty page**, stop the old server with Ctrl+C, run `node server.mjs` again and reload the page. The old server kept the UI it loaded at startup. After this one-time restart, reloading picks up UI edits. Restart for server-side changes.

Choose a day, click the entry's metadata line to expand it, then click a turn. Use the arrows or chart to change turns. **‹ Day** returns to the expanded entry.

Open **Summary** for All time. Choose a preset or click a chart bar to narrow the window. Each ranking shows three rows initially. **Show more** expands that column. Click a ranked turn to inspect it. Trace rows and the date fields are read-only.

Choose **Calculation Accuracy Test** on a Day card to inspect the full trace across days. Expand a turn and call to see the source lines and original usage fields. **About** shows the same checks and a trace selector, including records that produced no entry. **Claude Code proof** and **Codex proof** on About open **How do we know?**, which explains step by step why the numbers are right and what they miss. Claude Code makes background calls without leaving token counts, so its totals can be too low. Verified arithmetic alone cannot establish that all calls were logged. Work and answer remain estimates.

Open **How it works**, before About, to see one real trace and where each token count comes from. Its tabs switch between Codex and Claude. It is laid out for windows 960px and wider.

On a Day card, choose **Open conversation anatomy** to open that conversation's own page: its turns, the AI calls in a turn, the token parts of a call, and how accumulated context grows. It covers the whole conversation, even when a card shows only the part after midnight. If the link gives an empty page, restart the server once.

A Claude card can show **background tokens**. Claude Code also calls the AI on its own, for example for recaps and prompt suggestions, and logs only their sum for the whole session. That sum is Claude Code's own count (`cost-state` in the log) minus the calls listed in the log. It has no times, so no total, turn, day or summary includes it. It is known once the session has closed. A session that continues another one starts from that session's count, so the app subtracts it first.

Click **+ done** on an entry or write in **Done today** for the selected date. Click outside the field to save. Clear the text and click outside to delete a note. Notes stay in `data/notes.json`, separate from provider logs and excluded from Git.

Run `node --test` to check accounting, Summary presets, rankings, chart totals and note persistence against local data. The restart test uses a temporary directory.

## Enable Claude quota

Add this top-level property to `~/.claude/settings.json`, with a comma between adjacent properties.

```json
"statusLine": {"type":"command","command":"node /home/jan/work/projects/ConvoTracker/claude-quota.mjs"}
```

Start a Claude Code session, get a response and reload ConvoTracker. The [Claude Code status line](https://code.claude.com/docs/en/statusline) can supply either or both quota windows. The script runs silently and saves only the session ID, timestamp, percentages and reset times in `data/claude-quota.jsonl`. It works while the app is closed.

Quota now shows the latest unexpired reading for each window. Entries and turns need two comparable readings from the same session. A one-second allowance after a turn accommodates delayed updates. Older activity has no Claude bars. Run `node claude.test.mjs` to see how many readings match recorded turns.

Start with the [desktop design](design/desktop/README.md) and [build notes](design/desktop/build-notes.md).

## MVP progress

- [x] Check accounting on six real traces.
- [x] Read Codex logs automatically, expand a Day entry, open a Turn and return. HTTP and navigation checked in memory with real logs.
- [x] Owner verified the Codex views on localhost. UX adjustments deferred.
- [x] Add Claude Code to Day and Turn. Check the combined provider totals and navigation with real logs.
- [x] Add the Claude status-line logger and display comparable changes. Live capture awaits setup.
- [x] Save Done notes for entries and dates. Verify edits and deletion across restarts.
- [x] Complete Summary with All time selected. Verify all eight presets, bucket totals, rankings and turn navigation using real logs.
- [x] Add About and shared navigation buttons. Check navigation between Day, Summary and About in memory with real logs. Verify that one server process serves changed HTML, JavaScript and CSS on refresh.
- [ ] After restarting the old server, check Day → Summary → About → Day in a desktop browser.

**First browser check** — On 15 Dec 2026, Codex trace `01a2796b` has 36 calls in 7 turns totaling 1,015,461 tokens. Turn 4 has 12 calls and 309,632 carried + 0 cache write + 16,116 fresh + 2,083 output = 327,831 tokens. These are check values only.

## Accounting decisions

- Count each model call once. Codex cached input is part of input and reasoning is part of output. A repeated quota update can carry the same usage.
- Combine Claude content blocks with the same message ID. Count shared calls in the earlier trace only. Cache writes and cache reads are separate from fresh input. Thinking is included in output.
- An automatic task or a missing user message can have recorded usage without a typed prompt. Keep those calls and show a dash for the unavailable prompt. The server reports unreadable records by trace ID and line number.
- Count Codex compactions once using `token_usage_record`. Its `thread_token_usage` includes them even when the `token_count` total stays flat. A standalone compaction occupies its own turn row. Within a prompted turn it appears as a Work step, preserving the prompt.
- Show observed quota changes only when readings are comparable. Concurrent traces can share a quota window.
- Summary uses local calendar dates and Monday as the start of the week. Relative presets move each minute over the snapshot taken on page load. Reload for new log records. Entry counts and active time follow entry starts. Tokens, tools and turns follow turn starts. A turn can therefore count when its entry began before the window. Chart bars use the same turn rule.
- In the parts ranking, the answer is the final response's output after removing recorded thinking or reasoning. Other output counts as work, with Codex reasoning listed separately. Five incomplete Claude responses in the checked logs lacked a thinking breakdown. Their 25 output tokens count as work.
- **Open discrepancy** — Claude trace `c14eefd6` has 735,568 tokens in distinct assistant calls and 1,386,906 in session usage. Use attributable calls for D5 and D6. Keep the difference unassigned unless the logs establish where it belongs.
