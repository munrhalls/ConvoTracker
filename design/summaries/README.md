# ConvoTracker: SUMMARIES design

**These files are the current design for the Summaries view (the tab is called "Summaries").** The HTML files are static mock-ups; the numbers are real totals from the design day (20 Dec 2026), not live.

| File | What it shows |
|---|---|
| `01-summaries-default.png` / `.html` | Default: Today, This week and This month as three cards. Statistics only. |
| `02-summaries-period-selected.png` / `.html` | One period chip picked (Last 7 days): one card, same layout. |
| `03-summaries-custom-range.png` / `.html` | Custom range popover open over the default view. |

## Rules
- Tab label is "Summaries". Order: Day, Summaries, About.
- Period chips, one click each: Overview (default), Today, Last 2 days, Last 7 days, This week, Last month, Last 6 months. Then "Custom range" at the right.
- Custom range opens as a strip under the chip row, pushing the cards down, so it never covers them. Overview stays highlighted; the Custom range chip gets an outline and ▴. From and To, each a date plus a time to the minute; quick links Last hour, Last 6 hours, Last 24 hours; shows the length; Cancel and Apply. Spans from minutes to months or more.
- Each period card, top to bottom: name and dates; total tokens used; four stats (conversations, active AI work, AI tool calls, conversation turns); a trend line (how many times a usual day, week or the same days last month; "no earlier data" if there is none); a quota line (peak weekly quota seen in the period, per AI tool, or "no reading"); then "Where the tokens go", upstream to downstream: all AI tools, then each AI tool, then its token types (cached context, cache write, new input, output). Each % is the share of the line above it. Statistics only, no rankings or charts.
- Words follow `../landing/README.md`.

## Not designed yet
- Cost in money. It needs a price per million tokens for each model; the trend line and quota line cover the question until then.

## Not built yet
The app still has the old Summary screen. Building this design replaces it. The tab already reads "Summaries"; its internal action name is still `summary`.
