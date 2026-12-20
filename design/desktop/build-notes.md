# Build notes (desktop)

Each note is numbered like the red marker on the matching screen PNG. One note = one element. Each is complete on its own.
Data sources and facts are in `README.md` in this folder. All numbers in the screens are placeholders.

## Screen 1: Day (`01-day.html`, `01-day.png`)

**D1. Quota now panel (top right).** Latest quota reading per provider: used % bar plus a countdown to `resets_at` (hours and minutes under a day, otherwise days). Refreshed on open. Same sources and the same absent-data rule as D4.

**D2. Entry card: title and meta line.** Entry = one burst of one trace. Start a new entry when a trace has no message for IDLE_GAP (one constant, default 15 min). A resumed entry shows "resumed after N min" = time since that trace's previous entry ended. Newest first. Claude: `~/.claude/projects/**/*.jsonl` (timestamp, message.model, effort, tool_use). Codex: `~/.codex/sessions/**/rollout-*.jsonl` (turn_context model, effort).

**D3. "rep N" label under the start time.** Rep = faint 30-minute label, clock-aligned (:00 and :30). Rep 1 = first slot with any activity that day. An entry shows the rep of its start. Display only: no timer integration, nothing stored.

**D4. Quota bars inside an entry.** Grey = quota % before the entry, colour = the entry's gain, text = "+gain → % after". Codex: `event_msg` `token_count` `rate_limits`, primary (300 min = 5 h) and secondary (10080 min = week), `used_percent`. Claude: needs a status-line script that logs `rate_limits.five_hour` and `seven_day` `used_percentage` with a timestamp; entries before that log exists show no bars.

**D5. Token split bar of an entry.** Share of the entry's total tokens by type. Tokens only, no money. Claude: input, cache write (`cache_creation_input_tokens`), cache read, output. Codex: input minus cached, cached input, output minus reasoning, reasoning. Entry total = sum over every model call in the entry.

**D6. Turn rows (list of turns).** One row per turn: from one user prompt to the final answer. Cost = sum of usage of every model call in the turn. Tools = tool calls grouped by name. The header row names the columns (Turn, Prompt, Tools, Tokens, Time). Click a row to open the Turn screen. The arrow in the card meta line opens and closes the list.

**D7. "done" note of an entry.** Optional free text. Click to edit, save on blur into one local JSON file in the app's data folder, keyed by entry id (provider + trace id + start time), or by date for the day note ("Done today" panel). Never written into provider logs.

## Screen 2: Turn (`02-turn.html`, `02-turn.png`)

**T1. Turn pager (top bar).** Arrows go to the previous or next turn of the same entry. "‹ Day" returns to the Day screen with this entry opened. Right side: turn start time and duration.

**T2. Prompt block.** Text of the user message that opens the turn, as typed (Claude: user message content; Codex: user message item). Collapse past 6 lines with "show all". Time = message timestamp.

**T3. Work block: numbered rows.** One numbered row per model call in the turn (an assistant message with its own usage). Label: Think if it has thinking, else the tool name plus its main argument (path, pattern or command), Answer for the final call with no tool. Mini bar = that call's usage by token type, scaled to the turn's largest call. Time = until the next event.

**T4. Result block (terminal).** Final assistant text of the turn, monospace on the dark terminal surface (the only dark area in the app), line breaks kept, as the CLI printed it. Collapse past 24 lines with "show all".

**T5. Cost rows and Total.** The four rows must sum to Total; percentages round to 100. Carried = cache read tokens (Codex: cached input) summed over the turn's calls. New = cache write (Codex: input minus cached). Fresh input = `input_tokens`. Output = output tokens. "Context carried in" = cache read of the turn's first call. Quota = change in readings across the turn.

**T6. Chart: every turn of this entry.** One bar per turn of the entry; height = turn total, split carried (cache read) vs new (everything else). Current turn outlined. Click a bar to jump to that turn. It shows how a turn's cost depends on its position in the conversation.

## Screen 3: Summary (`03-summary.html`, `03-summary.png`)

**S1. Window selector (top strip).** Presets: 1 h, 3 h, 6 h, 12 h are relative to now and move with the clock; Today = from 00:00; This week = Monday 00:00 to now; This month = from the 1st; All time = first recorded entry to now (the default). The two fields show the resolved window; editing either one selects a custom window. An entry or turn counts if it started inside the window. The Day | Summary tabs replace Week and Month: they are presets here.

**S2. Summary numbers and provider split.** Totals over the window: entries, active time (sum of entry durations), tokens, tool calls, turns. Provider bar = share of tokens; the peak quota is the highest used % seen in the window for the 5 h window and the week, from the same readings as D4.

**S3. Tokens per day chart.** Stacked by provider. Bucket = day; for windows up to 2 days the bucket is the hour, for windows under 3 hours it is 10 minutes. Axis shows first bucket, last bucket and the peak. Clicking a bar sets the window to that bucket.

**S4. Most expensive traces (ranking).** Rank traces by total tokens in the window, all entries of a trace added together. Top 3 are large rows; "Show N more" expands the list inside the column, which then scrolls vertically; "Show fewer" collapses it. Row: trace, entries, turns, active time, tokens, share of the window, token-type bar. Click a trace to open its own page with all its entries and turns (not designed yet).

**S5. Most expensive turns (ranking).** Rank single turns from every trace by total tokens in the window. Same top 3 and expand behaviour. Row: trace, "Turn n of m", date and time, prompt excerpt, tokens, share, bar split carried context versus new. Click a row to open the Turn screen.

**S6. Most expensive parts of a turn (ranking).** Fixed set of parts, ranked by tokens in the window: accumulated context (cache read), new context (cache write), fresh input, output as work (thinking and tool-call text), output as answer (final text of a turn), reasoning (Codex). Same top 3 and expand behaviour; rows are not clickable.
