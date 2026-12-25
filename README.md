# TokenCostLens

**See what each Claude Code and Codex CLI conversation cost at list price, down to the turn, the AI call and the kind of token. On Windows, macOS and Linux, and only on your computer.**

![The Costs screen: a total of the last 7 days split into four kinds of token, and the costliest conversations below it, each with a bar and its dollars](docs/screenshot.png)

The Costs screen with made-up logs. Click a conversation, a turn or an AI call to see where its dollars came from.

- **Start with one command.** `node server.mjs`, with Node 22.23 or later. No install, account or Docker.
- **Private.** It reads the logs the two tools already keep. Nothing leaves your computer, and it works offline.
- **Tested on Windows, macOS and Linux**: [what that covers](#windows-macos-and-linux).
- **Works in your browser.** Chrome, Safari, Edge, Firefox, Opera, Brave and Vivaldi, back to 2022 versions: [how that is tested](#browsers).
- **Tries to prove itself wrong.** A second reader with its own code reads each log too, and every conversation page shows how many numbers were compared and which were wrong.

The dollars are tokens × published price. They are not your bill and not your limit: [why dollars](#why-dollars).

## Run locally

```bash
git clone https://github.com/munrhalls/TokenCostLens.git
cd TokenCostLens
node server.mjs
```

It works the same on Windows, macOS and Linux. From this directory with Node 22.23 or later, run `node server.mjs` and open [TokenCostLens](http://127.0.0.1:4317/). No install or import is needed. Opening or reloading the page reads `~/.claude/projects` and `~/.codex/sessions`. Logs stay on this computer. The server reads every log once when it starts (a few seconds). After that a reload reads only the logs that changed. Stop the server with Ctrl+C.

**If a page stays on “Reading your logs…” after an update**, stop the old server with Ctrl+C, run `node server.mjs` again and reload the page.

**Costs** opens first: the last 7 days, the costliest conversation on top. Choose **Costliest**, **Cheapest** or **Chronological**, then conversations, turns, AI calls or kinds of token. Choose another period, your own dates, or one tool. Runs that a program started, for example with `claude -p`, are folded into one row per project.

**Breakdowns** under the list group the same AI calls by tool, model, project, effort, typed or scripted, and main or subagent. Every AI call is in exactly one group, so the groups add up to the total. A breakdown with only one group is hidden.

**Click a row** to open its conversation on exactly that item: the dollars of the conversation, its turns, the AI calls of a turn, and the four kinds of token of a call. Below them, tokens × price is written out. **Open this turn** shows what was asked, what the AI did and what each step cost.

**Check these numbers** puts each AI call beside its unchanged record in the log. A conversation with a failed check is marked ⚠ in the list and says why.

**How it works** follows one real conversation of each tool from the log to the dollars. **How do you know?** there explains step by step why the numbers are right and what they miss. **Research** shows what happened when I tried to calculate the limit. **About** shows what the checks found in your logs, what the dollars leave out, and which logs could not be read.

Every view has its own address, so reload and Back keep your place. Everything also works from the keyboard.

Claude Code also calls the AI on its own, for example for recaps, and logs only a sum per session. That **background use** has no times and is in no total. The conversation page shows it when the log has it.

The screenshot above uses made-up logs. [`docs/made-logs.mjs`](docs/made-logs.mjs) writes them and says how to open them.

Run `node --test` for all checks. The logs are the source of truth: [the tests](tests/README.md) compare what the app shows with the raw log lines, on small examples and on every log on this computer. Without local logs that last part is skipped.

## Windows, macOS and Linux

- **Other folders.** If you moved your logs with `CLAUDE_CONFIG_DIR` or `CODEX_HOME`, start the server with the same variable. About shows the folders it reads. One tool is enough.
- **Difficult paths work.** Spaces, accents, apostrophes and paths longer than 260 characters.
- **One bad file never hides the rest.** A log that is locked, deleted, damaged or not yours to read is skipped, and the page says so.
- **Port in use.** Add another one: `node server.mjs 4318`.
- **WSL.** Claude Code and Codex keep their logs where they run. If you use them inside WSL, run TokenCostLens inside WSL too, and open the address in your Windows browser.
- **No Docker.** A container would still need your log folders. It would also count days in its own time zone. Node is the only thing to install.

| | Windows | macOS | Linux |
| --- | --- | --- | --- |
| Claude Code logs | `%USERPROFILE%\.claude\projects` | `~/.claude/projects` | `~/.claude/projects` |
| Codex logs | `%USERPROFILE%\.codex\sessions` | `~/.codex/sessions` | `~/.codex/sessions` |

CI can run every test on all three systems: it starts the real app from a folder with spaces and accents and reads logs that are still being written. Every change is tested on Linux. The Windows and macOS runs are started by hand.

## The website and the start command

`site/` holds the page for tokencostlens.com, which is not online yet, and the start commands, which need no Node or Git: `site/run.sh` for macOS and Linux, `site/run.ps1` for Windows. `node site/build.mjs <new folder>` builds the website: the page, the scripts and the app archive with its SHA-256. With a start command, the app's own data is in `~/.tokencostlens/data`.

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

Chromium is checked before every change is merged. The other browsers are checked in runs started by hand. The checks open every screen and fail if one does not fit the window. In every browser except Safari they also fail on any script error. They check that Back returns to the same place, the numbers of an AI call open, and dates apply. Edge, Opera, Brave and Vivaldi are built on Chromium, so their oldest versions are the ones based on Chromium 106, which is tested.

**Good to know**

- It is made for desktop windows 960px and wider. Phones are not supported.
- Every screen works from the keyboard, and Windows high contrast mode keeps the bars and their colors.
- Internet Explorer does not work. Other browsers based on Chromium 106 or later should work, but are not tested.
- The checks of Edge, Opera and Brave run on Linux. The check of Safari itself is shorter than the others.

[How to run these checks](tests/README.md#browsers).

## Why dollars

Claude Code and Codex show a limit as a percentage, and how it is worked out is not published. I measured it for one evening with Claude Code on one model: 1% of the 5-hour limit cost between $0.37 and $0.73 at list price, depending on the kind of token. So a percentage for one conversation would be a guess. Dollars at list price can be worked out from the log, and anyone can check them. The **Research** page has the measurements.

## Accounting decisions

- Count each model call once. Codex cached input is part of input and reasoning is part of output. A repeated quota update can carry the same usage.
- Combine Claude content blocks with the same message ID. Count shared calls in the earlier trace only. Cache writes and cache reads are separate from fresh input. Thinking is included in output.
- An automatic task or a missing user message can have calls without a typed prompt. They are counted, and the page says that there is no prompt.
- Count Codex compactions once using `token_usage_record`. Its `thread_token_usage` includes them even when the `token_count` total stays flat.
- Periods use local calendar dates, and Monday starts the week. A turn belongs to the period in which it started. A conversation shows only its turns inside the period.
- A conversation ends when nothing happens for 15 minutes. What comes after is another conversation, even in the same log.
- A model without a published price gets no dollars. Its tokens are named, and are in no dollar amount.
- OpenAI gives Codex prices in credits. 25 credits are 1 dollar on every line of OpenAI's own price lists.
- **Open discrepancy** — Claude trace `c14eefd6` has 735,568 tokens in distinct assistant calls and 1,386,906 in session usage. The difference is not assigned to any turn.

## License

[MIT](LICENSE): free to use, change and share, also in paid work, if the copyright notice stays. There is no warranty. The font Jost has its own free license, the [SIL Open Font License](design/topbar/OFL.txt).

TokenCostLens is an independent project. It is not made or endorsed by Anthropic or OpenAI.
