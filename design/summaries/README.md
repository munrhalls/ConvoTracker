# Summaries: what used up the limit over a week or a month

The record of the decisions. The look follows [the top bar rules](../topbar/README.md), and the list follows [Day](../landing/README.md). **The mock-ups in this folder (`01` to `03`) show the first version, from 20 December 2026. This page replaces them.**

## Decided 24 December 2026

Measured on the author's logs, for the last 7 days.

| Choice | Why |
| --- | --- |
| Usage = tokens × price, with Day's own list, tables and words | The same day must give the same answer on both screens. Summaries ranked by tokens, and Day already ranked by usage |
| One period at a time, opens on Last 7 days | The three cards of the old Overview answered no question about a limit. A week is the length of the weekly limit |
| "See what used it" beside a current weekly limit | It opens the exact window: from 7 days before its reset until now. Last 7 days starts at midnight, so it can miss the first hours of the window |
| Project first, right after the limits | The top 5 conversations held 14% of the usage, the top 3 projects 60% (73% when measured again the same day). Over a long period no single conversation explains much |
| Project: five rows, then "Other projects" | A week had 92 project names, most of them tiny |
| Advice counts only the re-read context of calls over 150k tokens, per tool, from 10% | The old advice said 48% of tokens, where re-reading was 17% of Claude Code's usage. A new conversation saves a part of that, so it says "part of that". One sentence names each tool that qualifies |
| No "Limit moved" | Sessions side by side each claim the same movement. In one window the rows summed to 228% |
| No comparison with earlier periods, no "highest weekly limit used" | Neither says what used the limit, or what to do |
| No redraw each minute | It scrolled the page to the top. Reload for new logs |
| Rows are links to the conversation's page | A period holds hundreds of conversations. Back returns to the same rows and place |

## Rules
- Both tools share one scale, but each has its own limit. A share is never called a percentage of a limit.
- A turn belongs to the period it starts in. Rows say "2 of 5 turns in this period".
- Rows of one paused session say so, with their usage together.
- A model without a price shows "no price", and its tokens are named as not in usage.
- A table with one row is left out. Only tools and kinds of token have a color.
- Period and tool are in the address: `#summaries/this-month?claude`. `#summaries` alone is Last 7 days with both tools.
- Ten rows first, then twenty more at a time. The button says what is left.
- An empty period has no zeros and no tables. A period from before the first log says when the logs start.
- Custom range opens as a strip under the periods, so it never covers the list.
