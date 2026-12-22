# Fixes for the 22 Dec 2026 UX audit (built in PR #20; the PR lists where the build differs)

Review `review.png` (all ten). Each `NN-*.png` / `.html` is one screen. All conversations and numbers are invented; period comparisons on the cards are illustrative.
Rebuild with the app running: `node design/Fixes/src/build.mjs`.

## Hypotheses (hypothesis protocol)

Design method: **the cheapest way to draw the fixes is to render the real app with invented data and patch each fix on top.** Counterexample: the app fails to render from invented data, or real log text reaches a picture. Survived: all screens render and `/entries` is answered by `src/data.mjs`, never by the server.

| # | Cheapest hypothesis | Smallest counterexample tried | Result |
|---|---|---|---|
| 1 | Ranking only needs drawing; data exists | `summarize` returns no sorted conversations | Survived (`traces`, `turns` sorted). It sorts traces; a build must rank conversations. |
| 2 | Inline setup steps are enough | A user with a status line would overwrite it | Failed alone. Added the second variant. This machine has none set. |
| 3 | Show each token type's limit weight | No official weight exists | Rejected. Only cached-rate reading is published for Claude. Show what is and is not known. |
| 4 | Compare with the same elapsed time | Current code is already fair on steady use | Current code gives 0.54× (Today), 0.22× (week): confirmed wrong. New rule not yet built or tested. |
| 5 | A badge from the trace grade is enough | Failed turns are outside the card shown | Survived today: 4 of 34 cards by either rule. A build should grade the card's own turns. |
| 6 | Claude tab needs a redesign | The link already works | Rejected. It works on the text only (84×36 of a 182×65 tab). CSS fix. |
| 7 | One word list fixes naming | A screen needs a different meaning | Survived. |
| 8 | Tabs plus one address per screen | Turn view has no room for tabs at 1280 | Survived if the turn time leaves the pager (it stays on the prompt). |
| 9 | Native buttons plus one focus ring | Controls are already focusable | Survived: they are `div` / `span`. Focus order and Esc are untested until built. |
| 10 | A word table is enough | Code depends on the grade names | Survived if only the shown text changes. |

## Decisions to make
- Fix 1 reverses the Summaries rule "no rankings or charts". Its Today / week / month switch is for Overview only; with a period chip chosen, the table follows the chip.
- Fix 5: some failing rules may be over-strict (usage with no prompt can be an automatic task). That is an accuracy question, not a design one.

## Seen on the way (not in the audit, not fixed here)
At 1280px the turn table on a Day card squeezes "Your prompt" to nothing. Frame 9 is drawn at 1440px.
