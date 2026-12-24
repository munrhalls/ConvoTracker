# ConvoTracker: LANDING PAGE design (Day screen)

The rules of the Day screen, from the first design. The screenshots were removed because they showed real conversations. The current look is in [the top bar rules](../topbar/README.md).

## Decided 24 December 2026, after usage became tokens × price (PR #40)

The question of the page: what used up my limit today? Tested on 30 days of real logs before building.

| Choice | Why |
| --- | --- |
| Starts on **Both**, then Claude Code, Codex | One list answers the question. Dollars are a real shared scale: 25 Codex credits are $1 on every line of OpenAI's lists. With logs of one tool only, there is nothing to choose |
| Conversations first, kinds of token beside them | The top 8 conversations hold 48 to 100% of a day. A kind of token does not name anything you did |
| Sorted by usage, tokens beside it | Tokens gave another top three on 13 of 30 days |
| One list, with "Latest" as another order | The prototype had "Biggest" and "Latest" side by side, with the same conversations in both |
| Opens in place | The list stays the map: turns, checks, limit change and note are one click away |
| Only the tool choice and order are in the address | Reload and Back keep them |
| No "≈", dotted bars or "measured / estimated" | They marked the old range. Now there is one formula, and a link to how it is known |

## The open conversation
1. Change vs previous: the size jump plus the likely cause (cached context, cache write, new input, long output, compaction).
2. Prompt clamps to two lines. Hover shows the full text.
3. Over 15 turns: the first 15, then a quiet "Show N more turns" link. The list scrolls vertically.

## The Day screen
- Date is a button (calendar icon, date, ▾) that opens the month picker. Days with no conversations are grey and unclickable.
- Over 10 conversations: the first 10, then "Show N more" with the usage they hold. An open one is never hidden.
- "Your limits now" lists each chosen tool seen that day. Two tools have two limits, and they are never added up.

## Longer periods
- Weeks and months by usage are on [Summaries](../summaries/README.md), with the same list and tables.
