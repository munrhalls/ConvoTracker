# TokenCostLens

**See where your Claude Code and Codex CLI tokens go: by conversation, turn and AI call. On Windows, macOS and Linux, and only on your computer.**

![One turn of a conversation: its prompt, nine AI calls, and 813,773 tokens, 95% of them cached context that was read again](docs/screenshot.png)

One turn of a made-up conversation. Its nine AI calls used 813,773 tokens, and 95% of them were earlier context, read again on every call. TokenCostLens shows this for every turn in your own logs.

- **Start with one command.** `node server.mjs`, with Node 22.23 or later. No install, account or Docker.
- **Private.** It reads the logs the two tools already keep. Nothing leaves your computer, and it works offline.
- **Tested on real Windows, macOS and Linux machines** for every change: [what that covers](#windows-macos-and-linux).
- **Works in your browser.** Chrome, Safari, Edge, Firefox, Opera, Brave and Vivaldi, back to 2022 versions: [how that is tested](#browsers).
- **Tries to prove itself wrong.** A second reader with its own code reads each log too, and every conversation page shows how many numbers were compared and which were wrong.

Day and Turn show token usage, tool calls and observed limit changes. Summaries shows what used the most over a week, a month or any other period, by conversation, project and model.

## Run locally

```bash
git clone https://github.com/munrhalls/TokenCostLens.git
cd TokenCostLens
node server.mjs
```

It works the same on Windows, macOS and Linux. From this directory with Node 22.23 or later, run `node server.mjs` and open [TokenCostLens](http://127.0.0.1:4317/). No install or import is needed. Opening or reloading the page reads `~/.claude/projects` and `~/.codex/sessions`. Logs stay on this computer. The server reads every log once when it starts (a few seconds). After that a reload reads only the logs that changed. Stop the server with Ctrl+C.

**If Summaries does nothing, About is missing or How it works shows an empty page**, stop the old server with Ctrl+C, run `node server.mjs` again and reload the page. The old server kept the UI it loaded at startup. After this one-time restart, reloading picks up UI edits. Restart for server-side changes.

**Day** opens on **Both**: every conversation of the day from Claude Code and Codex in one list, the biggest usage first. Usage is tokens × published price, so both tools share one scale. Choose **Claude Code** or **Codex** to see one tool alone, or **Latest** to sort by time. Click a conversation to open its turns. The arrows beside the date go to the nearest day with conversations.

Choose a day, click a conversation, then click a turn. Use the arrows or chart to change turns. **‹ Day** or the browser's Back button returns to the open conversation. Every screen has its own address, so reload keeps you where you are. Everything also works from the keyboard.

Open **Summaries** to see what used up your limit over a longer time. It opens on the last 7 days. Choose another period, a custom range, or one tool. **Where your usage went** is the same list as on Day, and one day gives the same numbers on both. It counts only turns that start inside the period. Rows that are parts of one paused session say so and give their share together. When re-reading long conversations takes 10% or more of a tool's usage, a note says how to use less. Beside the list are your limits now, and the usage by project, AI tool, model and kind of token. **See what used it** beside a weekly limit opens exactly the time that this limit has been counting. Click a row to open that conversation. Back returns to the same place in the list.

A conversation with a failed check is marked ⚠ in the list and shows the reason when open. Choose **Check these numbers** in an open conversation to inspect the full trace across days. Expand a turn and call to see the source lines and original usage fields. **About** shows where your tokens went in the last 7 days, what the checks found in your logs, what the totals leave out, and any record that could not be read. The **Claude Code** and **Codex** examples on About open **How do you know?**, which starts with the checks of your own logs and then explains step by step why the numbers are right and what they miss. Claude Code makes background calls without leaving token counts, so its totals can be too low. Verified arithmetic alone cannot establish that all calls were logged. Work and answer remain estimates.

Open **How it works**, before About, to see one real trace and where each token count comes from. It opens on the tool you used last. The anatomy comes first, and the raw log is folded at the end. Its tabs switch between Codex and Claude Code. It is laid out for windows 960px and wider.

In an open conversation on Day, choose **Open conversation cost anatomy** to open that conversation's own page: its turns, the AI calls in a turn, the token parts of a call, and how accumulated context grows. It covers the whole conversation, even when a card shows only the part after midnight. If the link gives an empty page, restart the server once.

A Claude card can show **background tokens**. Claude Code also calls the AI on its own, for example for recaps and prompt suggestions, and logs only their sum for the whole session. That sum is Claude Code's own count (`cost-state` in the log) minus the calls listed in the log. It has no times, so no total, turn, day or summary includes it. It is known once the session has closed. A session that continues another one starts from that session's count, so the app subtracts it first.

Click **+ done** on an entry or write in **Done today** (**Done on …** for an earlier day). Click outside the field to save. Clear the text and click outside to delete a note. Notes stay in `data/notes.json`, separate from provider logs and excluded from Git.

The screenshot above uses made-up logs. [`docs/made-logs.mjs`](docs/made-logs.mjs) writes them and says how to open them.

Run `node --test` for all checks. The logs are the source of truth: [the tests](tests/README.md) compare what the app shows with the raw log lines, on small examples and on every log on this computer. Without local logs that last part is skipped.

## Windows, macOS and Linux

- **Other folders.** If you moved your logs with `CLAUDE_CONFIG_DIR` or `CODEX_HOME`, start the server with the same variable. About shows the folders it reads. One tool is enough.
- **Difficult paths work.** Spaces, accents, apostrophes and paths longer than 260 characters.
- **One bad file never hides the rest.** A log that is locked, deleted, damaged or not yours to read is skipped, and the page says so.
- **Port in use.** Add another one: `node server.mjs 4318`.
- **WSL.** Claude Code and Codex keep their logs where they run. If you use them inside WSL, run TokenCostLens inside WSL too, and open the address in your Windows browser.
- **No Docker.** A container would still need your log folders, and the status line runs outside it. It would also count days in its own time zone. Node is the only thing to install.

| | Windows | macOS | Linux |
| --- | --- | --- | --- |
| Claude Code logs | `%USERPROFILE%\.claude\projects` | `~/.claude/projects` | `~/.claude/projects` |
| Codex logs | `%USERPROFILE%\.codex\sessions` | `~/.codex/sessions` | `~/.codex/sessions` |
| Status line runs in | Git Bash or PowerShell | your shell | your shell |

CI runs every test on all three systems. It starts the real app from a folder with spaces and accents, reads logs that are still being written, and pastes the status line commands from the page into Bash, and on Windows also into PowerShell.

## Browsers

Use the browser you already have. TokenCostLens needs no extension and no particular browser.

| Browser | Oldest version | What is tested |
|---|---|---|
| Google Chrome | 106 | the browser itself, and Chromium 106 |
| Safari | 16 | the browser itself on a Mac, and its engine at version 16.0 |
| Microsoft Edge | 106 | the browser itself |
| Mozilla Firefox | 104 | its engine, current and version 104 |
| Opera | 92 | the browser itself |
| Brave | 1.44 | the browser itself |
| Vivaldi | 5.5 | the browser itself, by hand on 23 December 2026 |

Except for Vivaldi, these checks run automatically before every change is merged. They open every screen and fail if one does not fit the window. In every browser except Safari they also fail on any script error. They check that Back returns to the same place, notes are saved and date ranges apply. Edge, Opera, Brave and Vivaldi are built on Chromium, so their oldest versions are the ones based on Chromium 106, which is tested.

**Good to know**

- It is made for desktop windows 960px and wider. Phones are not supported.
- Every screen works from the keyboard, and Windows high contrast mode keeps the bars and their colors.
- Internet Explorer does not work. Other browsers based on Chromium 106 or later should work, but are not tested.
- The checks of Edge, Opera and Brave run on Linux. The check of Safari itself is shorter than the others.

[How to run these checks](tests/README.md#browsers).

## Turn on the Claude Code limit

Day shows these steps with your own file path and a copy button. If you already have a status line, it shows the line to add to your script instead. To do it by hand, add this top-level property to `~/.claude/settings.json`, with a comma between adjacent properties.

```json
"statusLine": {"type":"command","command":"node /path/to/TokenCostLens/claude-quota.mjs"}
```

On Windows write the path with forward slashes, such as `C:/Users/you/TokenCostLens/claude-quota.mjs`, in `%USERPROFILE%\.claude\settings.json`.

Start a Claude Code session, get a response and reload TokenCostLens. The [Claude Code status line](https://code.claude.com/docs/en/statusline) can supply either or both quota windows. The script runs silently and saves only the session ID, timestamp, percentages and reset times in `data/claude-quota.jsonl`. It works while the app is closed.

Usage limits shows the latest unexpired reading for each window. Entries and turns need two comparable readings from the same session. A one-second allowance after a turn accommodates delayed updates. Older activity has no Claude bars.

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
- Summary uses local calendar dates and Monday as the start of the week. Presets end at the moment the page is drawn. Reload for new log records. Entry counts and active time follow entry starts. Tokens, tools and turns follow turn starts. A turn can therefore count when its entry began before the window.
- In the parts ranking, the answer is the final response's output after removing recorded thinking or reasoning. Other output counts as work, with Codex reasoning listed separately. Five incomplete Claude responses in the checked logs lacked a thinking breakdown. Their 25 output tokens count as work.
- **Open discrepancy** — Claude trace `c14eefd6` has 735,568 tokens in distinct assistant calls and 1,386,906 in session usage. Use attributable calls for D5 and D6. Keep the difference unassigned unless the logs establish where it belongs.

## License

[MIT](LICENSE): free to use, change and share, also in paid work, if the copyright notice stays. There is no warranty. The font Jost has its own free license, the [SIL Open Font License](design/topbar/OFL.txt).

TokenCostLens is an independent project. It is not made or endorsed by Anthropic or OpenAI.
