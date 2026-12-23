# ConvoTracker: LANDING PAGE design (Day screen)

The rules of the Day screen, from the first design. The screenshots were removed because they showed real conversations. The current look is in [the top bar rules](../topbar/README.md).

## An opened conversation card
1. Open state is a light outline button, so the table has the focus. No second heading: the button already names the list.
2. Change vs previous: the size jump plus the likely cause (cached context, cache write, new input, long output, compaction).
3. Prompt clamps to two lines. Hover shows the full text.
4. Over 15 turns: the first 15, then a quiet "Show N more turns" link. The list scrolls vertically.

## The Day screen
- Date is a button (calendar icon, date, ▾) that opens the month picker. Days with no conversations are grey and unclickable. No left/right chevrons. Today pill stays.
- Words: conversations, active AI work, tokens used, AI tool calls, conversation turns. No "entry", no "rep".
- Card order: title and time, meta line, TOKEN USAGE bar (length is the square root of size against the day's biggest), dark "Show N conversation turns" button, "+ done".
- "Usage limits · all AI tools" lists every tool seen that day, with "no limit reading yet" when there is none.

## Not designed yet
- Tokens cost in money (needs a price table).
