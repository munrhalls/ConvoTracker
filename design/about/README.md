# ConvoTracker: ABOUT page design

**This file is the current design for the About page.** It is built. The app adds the privacy notice above the first sentence, adds How it works to the tabs, draws the numbers and chart from the reader’s own newest turn, and links step 4 to Day and to the two proofs.

| File | What it shows |
|---|---|
| `01-about.png` / `.html` | The About page. Static mock-up; the example numbers (turn 4 of Codex conversation `01a2796b`, 327,831 tokens in 12 calls) come from the old About. |

## Rules
- One sentence at the top says what the app does: it adds up the tokens your AI tools used, reads local logs, sends nothing, shows tokens not money.
- Four numbered steps in one row, left to right: 1 Read the logs, 2 Split the tokens in four, 3 Add the calls up, 4 Check it yourself.
- Under them, three equal cards: why cached context is usually the biggest part (bar chart growing per call), what isn't counted, words used here.
- No empty areas: every card in a row has the same height and is filled.
- Words follow `../landing/README.md`: conversation, conversation turn, AI call, AI tool call, tokens used.
