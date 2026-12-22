# Conversation detail page design

Approved by the owner on 2026-12-22. Built 2026-12-22: `conversation.mjs` draws the page from the real logs, and `conversation-shell.mjs` serves the styles of the four width files, so edits to those styles change the app. The page opens from a button on each Day card.

## Widths

Same breakpoints as `../how-it-works/`. Smallest supported window is 960px; no phones or tablets.

| Window width | Folder | Layout |
|---|---|---|
| 960–1199 | `960/` | Level names above the anatomy bars, growth chart above its parts |
| 1200–1279 | `1200/` | Level names left of the bars, chart beside its parts |
| 1280–1399 | `1280/` | As 1200, wider |
| 1400 and wider | `1400/` | As 1200, wider; column centred |

Each folder holds `conversation-detail.html`, `.png` (full page at 2x) and `overview.png` (the page cut into columns). Black bars are drawing notes, not part of the page.

## Decisions

- One page per Day card. It shows only that conversation, with its real data; the drawing's numbers are examples.
- URL: `/conversations/{trace id}/{start in ms}`. The id alone is not enough: idle gaps split one trace into several conversations.
- A conversation that crosses midnight opens whole, from either day.
- Two sections: anatomy and growth trends.
- Large conversations: small neighbouring turns or calls merge into grey boxes; growth shows 8 turns, then "Show N more turns".

## Where the page differs from the drawing

- The drawing has two calls of turn 4 off by one. The log says 22,963 (call 1) and 25,444 (call 4), and so does the page.
- Growth bars show each call's real size. The drawing used the average for most turns.
- The caption adds "with a minimum", because narrow boxes are wider than their share.
- Clicking a grey box shows the turns or calls inside it. The drawing did not say what it does.
- A real amount under 0.05% reads "<0.1%", not "0.0%".
- Shown only when needed: a warning if the log failed an accuracy check, dates if the conversation crosses midnight, every model used, and a message if the log has no calls.
