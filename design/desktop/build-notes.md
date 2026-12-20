# Build notes (desktop)

Each note is numbered like the red marker on the matching screen PNG. One note = one element. Each is complete on its own.
Data sources and facts are in `README.md` in this folder. All numbers in the screens are placeholders.

## Screen 1: Day (landing page)
Superseded. The landing page design is `../landing/README.md`. `01-day.html` is kept only because the app serves its CSS.

## Screen 2: Turn (`02-turn.html`, `02-turn.png`)

**T1. Turn pager (top bar).** Arrows go to the previous or next turn of the same entry. "‹ Day" returns to the Day screen with this entry opened. Right side: turn start time and duration.

**T2. Prompt block.** Text of the user message that opens the turn, as typed (Claude: user message content; Codex: user message item). Collapse past 6 lines with "show all". Time = message timestamp.

**T3. Work block: numbered rows.** One numbered row per model call in the turn (an assistant message with its own usage). Label: Think if it has thinking, else the tool name plus its main argument (path, pattern or command), Answer for the final call with no tool. Mini bar = that call's usage by token type, scaled to the turn's largest call. Time = until the next event.

**T4. Result block (terminal).** Final assistant text of the turn, monospace on the dark terminal surface (the only dark area in the app), line breaks kept, as the CLI printed it. Collapse past 24 lines with "show all".

**T5. Cost rows and Total.** The four rows must sum to Total; percentages round to 100. Carried = cache read tokens (Codex: cached input) summed over the turn's calls. New = cache write (Codex: input minus cached). Fresh input = `input_tokens`. Output = output tokens. "Context carried in" = cache read of the turn's first call. Quota = change in readings across the turn.

**T6. Chart: every turn of this entry.** One bar per turn of the entry; height = turn total, split carried (cache read) vs new (everything else). Current turn outlined. Click a bar to jump to that turn. It shows how a turn's cost depends on its position in the conversation.

## Screen 3: Summary
Superseded. The Summaries design is `../summaries/README.md`. `03-summary.html` is kept only because the app serves its CSS.
