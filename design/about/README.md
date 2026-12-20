# ConvoTracker: ABOUT page design

**This file is the current design for the About page.** It replaces the old About (the app still shows the old text until this is built).

| File | What it shows |
|---|---|
| `01-about.png` / `.html` | The About page. Static mock-up; the example numbers (turn 4 of Codex conversation `01a2796b`, 327,831 tokens in 12 calls) come from the old About. |

## Rules
- One sentence at the top says what the app does: it adds up the tokens your AI tools used, reads local logs, sends nothing, shows tokens not money.
- Four numbered steps in one row, left to right: 1 Read the logs, 2 Split the tokens in four, 3 Add the calls up, 4 Check it yourself.
- Under them, three equal cards: why cached context is usually the biggest part (bar chart growing per call), what isn't counted, words used here.
- No empty areas: every card in a row has the same height and is filled.
- Words follow `../landing/README.md`: conversation, conversation turn, AI call, AI tool call, tokens used.
