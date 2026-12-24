# Which check would catch a wrong number

The app tries to prove its own numbers wrong. Claude Code and Codex each have their own funnel: a second reader ([log-claude.mjs](../log-claude.mjs), [log-codex.mjs](../log-codex.mjs)) reads the same bytes as the app, with other code and another way to find turns. [accuracy.mjs](../accuracy.mjs) compares the two on every load, and [page-check.mjs](../page-check.mjs) reads the conversation page back.

| Stage | Claude Code finds it by | Codex finds it by | Checks |
| --- | --- | --- | --- |
| Log line → AI call | message ID, first piece | response ID | `call-count`, `source-*`, `tool-count`, `wrong-session` |
| AI call → turn | prompt ID on user records | turn ID on every usage record | `wrong-turn`, `turn-*`, `turn-time` |
| Turn → conversation | 15 minutes without a record | the same | `wrong-conversation`, `entry-*`, `entry-time` |
| Conversation → Day | calendar date of the turn's start | the same | `day-*`, `day-sum` |
| Day → Summaries | the turn's start in each of the seven presets | the same | `summary-*`, `summary-sum` |
| Number on the page | the page's text | the same | `page` |

`-*` is one check of the total and the four token types. Each check catches a mistake that no other check catches. [disqualify.test.mjs](shared/disqualify.test.mjs) plants those mistakes, for both tools.

## Every number on the conversation page

| Number | A mistake is caught by |
| --- | --- |
| Tokens of an AI call: total, cached context, cache write, new input, output | `source-*`, then `page` |
| Tokens of a turn, its box and its growth block | `turn-*`, then `page` |
| Tokens of the conversation, "so far" sums, first and last call | `entry-*`, then `page` |
| Every percentage | `page`, which divides the log's own counts |
| Number of AI calls | `call-count`, `wrong-turn`, then `page` |
| Number of AI tool calls | `tool-count`, then `page` |
| Number of turns, and "Show n more turns" | `wrong-turn` and `page` for turns with AI calls. A turn without any AI call is shown as the app read it: the second reader does not list those. |
| Start and end time | `turn-time`, `entry-time`. How the clock text is written is covered by tests only. |
| Thinking (not on this page, used on Day and Turn) | `source-component` |
| Box widths and bars | Not numbers. Covered by tests only. |

## What cannot be checked

- **Background use.** Claude Code logs one sum per session. There is no second record, so only its arithmetic is tested.
- **Work and answer split.** The log does not say what output was for. It is an estimate, and marked as one.
- **A call that was never logged.** Both readers use one log. Two witnesses help: Codex's running totals show a call missing between two others, and the saved call history shows one that was there before.
- **A shared misunderstanding of a field.** Other records in the same log reduce this risk: Codex's counters, and the copy of the counts that Claude Code keeps in `iterations`. Agreement inside one log is consistency, not proof.
- **A file the app never opened.** On the page nothing would show. `tests/local/` lists the files itself.
- **Old Codex logs** without a record per call. The page says that they could not be checked.
- **After a damaged line** the turn can be uncertain. The conversation is marked.
- **Custom ranges and the other screens** are covered by tests, not on each load.
- **Usage, shares, projects and models.** On each load only their tokens are checked. Usage is covered by tests, with a second calculator ([usage-by-hand.mjs](usage-by-hand.mjs)).

## Tried and rejected

- Comparing with `call.evidence`: the app's own reader supplies it, so a misread passes.
- Reading each log again when a page opens: a growing log then differs, and Day and Summaries would have no result.
- A separate endpoint for the page: the counts add 0.4 MB to a 23 MB answer, so it is not worth a second request.
- Ranking Day by tokens. Tokens and usage (tokens × price) gave a different top three on 13 of 30 days, and full limit windows follow usage. Day and Summaries rank by usage since 24 December 2026.
- Ranking both tools by each one's share of its own tool. A $1.90 Codex conversation then stood above a $9.90 Claude Code one, because Codex had little use that day. Dollars are the shared scale: 25 Codex credits are $1 on every line of OpenAI's lists.
