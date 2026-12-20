# ConvoTracker: LANDING PAGE design (Day screen)

**These files are the current design for the landing page.** If anything else in `design/` conflicts, these win.

## Files (each is one image; numbers are the viewing order)
| File | What it shows |
|---|---|
| `01-landing-day.png` | The Day screen: Conversations feed, Usage limits, Today stats. |
| `02-landing-calendar-open.png` | The same screen with the date picker open. |
| `03-turns-list.png` | One conversation card opened ("Hide 22 conversation turns"), clean, no markers. |
| `03-turns-list-annotated.png` | The same image as `03-turns-list.png` with numbered markers and notes. |

Annotations exist only for `03-turns-list.png`. Notes 1 to 4 below match the markers in `03-turns-list-annotated.png`.

## Notes for 03-turns-list-annotated.png
1. Open state is a light outline button, so the table has the focus. No second heading: the button already names the list.
2. Change vs previous: the size jump plus the likely cause (cached context, cache write, new input, long output, compaction).
3. Prompt clamps to two lines. Hover shows the full text.
4. Over 15 turns: the first 15, then a quiet "Show N more turns" link. The list scrolls vertically.

## Rules shown in 01 and 02
- Date is a button (calendar icon, date, ▾) that opens the month picker. Days with no conversations are grey and unclickable. No left/right chevrons. Today pill stays.
- Words: conversations, active AI work, tokens used, AI tool calls, conversation turns. No "entry", no "rep".
- Card order: title and time, meta line, TOKEN USAGE bar (length is the square root of size against the day's biggest), dark "Show N conversation turns" button, "+ done".
- "Usage limits · all AI tools" lists every tool seen that day, with "no limit reading yet" when there is none.

## Not designed yet
- Tokens cost in money (needs a price table).
