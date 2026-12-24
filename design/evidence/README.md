# ConvoTracker: HOW DO YOU KNOW? page design

Shows a reader with no technical background why the token numbers are right, one step at a time. The files here are the Codex proof. The Claude Code proof uses the same styles and steps, but `claude-pages.mjs` draws it: its example numbers are worked out from `claude-example.json` (token counts only), and it refuses to draw if a call is lost, repeated or altered.

| File | Use |
|---|---|
| `01-evidence.html` | The page. The app serves its first `<style>` and its `<main>`, so the design and the built page cannot drift apart, and adds the advanced part. The top bar is drawing only. |
| `01-evidence.png` | The page at 1280px. |

## How a reader gets here
- **About**: a card at the top. This works today.
- **Calculation Accuracy Test** of a Codex conversation: a link at the top. This is where a doubt about a number starts.
- **How it works**: a link next to the title, once that page is built.
- It is not a tab: it answers a question about another page. "‹ About" goes back.
- It ends with a button to the accuracy test, where readers check their own conversations.

## The steps
1 the note Codex writes → 2 one call adds up → 3 all calls are there → 4 why the total is big → 5 why re-reading is cheaper → 6 does the limit follow the price → 7 what cannot be proven.
Step 6 is drawn by `usageProof` in `evidence-tests.mjs` for both tools, from the measured windows in `estimate.mjs`. It comes before the limits of the proof, never after them.
Steps 1 to 6 each show a picture, what we would see if it were wrong, and what we found. Step 7 stays: without it the page claims too much.

## Advanced: how the app itself is tested
Below the simple steps and their button, on both pages, drawn by `evidence-tests.mjs`. Order: biggest doubt first, because later numbers depend on earlier ones.
A reads the log right → B notices damage → C adds up to the screen → D would the tests notice a mistake → E same result every time → F usage is worked out right → G what tests cannot tell. It ends with the command to run the tests.
Same boxes as the simple steps, with black letters instead of green numbers. Say what was missed, not only what was caught. Every claim names an existing test.

## Rules
- Plain words first, the app's own term in brackets once.
- Every number must follow from `tests/fixtures/example-calls.json` (token counts of the 36 calls, no text or IDs) or be listed as an outside fact in `tests/pages/codex-pages.test.mjs`. The test fails on any other number.
- Bar widths follow tokens. Only Output is widened, to fit its label.
- One layout from 960px up, at most 1220px wide. Colours follow `../how-it-works/README.md`.
- Never show prompt text, replies, paths or IDs.
