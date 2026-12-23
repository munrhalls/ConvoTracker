# ConvoTracker: HOW IT WORKS page design

The app shows part 1, the raw log, last and folded (`answerFirst` in `how-it-works.mjs`). These files keep the drawing order.

**This file and `01-how-it-works.html` are the design for the How It Works page.** The owner approved the drawing on 2026-12-22. Built 2026-12-22: `how-it-works.mjs` serves the four width files as `/how-it-works`, so edits to them change the app.

Page brief (owner): show one real trace and how the app reads it, from the whole trace, to its turns, to one turn's parts. Token counts link back to the trace fields they come from, and the page marks which numbers the trace reports and which the app estimates.

## Files

| File | Use |
|---|---|
| `01-how-it-works.html` | The approved drawing at 3640px: exact text, numbers, colours. Layout and sizes come from the width folders below. |
| `01-how-it-works.png` | The whole page at 2x (7280×25474). Too tall to read in one go: use `sections/`. |
| `sections/1…6-*.png` | The page cut into six readable pieces, top to bottom. |

If an image and the HTML differ, the HTML wins. Headless Chrome cuts off a single screenshot of a page this tall: render it in strips and join them.

## Widths: build these

`01-how-it-works.html` is the approved drawing at 3640px. It stays the source for content, numbers and colours. **Lay the page out as in the folder for the window width.** The smallest supported window is 960px: no phones or tablets.

| Window width | Folder | Content column | Why this width |
|---|---|---|---|
| 960–1199 | `960/` | 900px | Floor. Bootstrap `lg` content width, half of a 1920 screen. |
| 1200–1279 | `1200/` | 1140px | Bootstrap `xl` |
| 1280–1399 | `1280/` | 1220px | Common small laptop |
| 1400 and wider | `1400/` | 1320px | Bootstrap `xxl`. Wider screens keep this column, centred. |

Each folder holds `how-it-works.html` (that width's spec), `how-it-works.png` (full page at 2x) and `overview.png` (the page cut into columns, easy to read). Below 960px nothing is designed.

What differs:

- **960:** one column: chunk A's source, what it gives, where it lands; then B; then C; then the side panel. Step names are small tags. Level names sit above the anatomy bars, "= result" under its sum, each growth chart above its parts.
- **1200 to 1400:** each chunk's source sits beside what it gives and where it lands. Level names sit left of the bars, results beside their sums, growth charts beside their parts. The two contiguous parts get their rotated side labels back.
- All four: trace text is 13px (11px in the 3640 drawing), and the wedge script redraws on window resize.

One page with media queries at 1200, 1280 and 1400 is enough: the four files share their content and class names.

## Build first: three traps

1. **The server blocks inline scripts.** `server.mjs` sends `Content-Security-Policy: default-src 'self'`. The mock's `<script>` (draws the two `.wedge` shapes) must live in an `.mjs` file, and a new file needs a `routes` entry. Inline `style=` is allowed. The `dataset.h` line in that script only sizes screenshots: drop it.
2. **The mocks' CSS uses global names** (`body`, `h1`, `h2`, `main`, `section`, `.row`, `.tl`, `.tr`, `.bar_h`, `.sec`, `.top`, `.total`). Scope it to this page so other screens do not change.
3. **Never show trace values from section 1.** The record blocks hold field names and `…` only: no prompt text, replies, paths or IDs. Keep it that way.

## Page, top to bottom

| Part | Content | Main classes |
|---|---|---|
| Header | Codex tab (active), Claude tab (inactive), page title | `#tabs`, `h1` |
| 1 Source of data | Three record chunks: conversation, conversation turn, AI call. Each record has a description on its left. The fields the app reads are underlined. | `#source`, `.chunk`, `.rec` |
| Side panel | "Also in the trace, not part of the cost anatomy": plan quota record, then six grayed unused records, clipped to a few lines. Right of parts 1 and 2 only. | `aside` |
| 2 Extracting data we need | What each chunk gives | `#extract`, `.trans`, `.pk` |
| 3 Where each item lands | One row per field: record + field → meaning, under a "Lands in" heading | `#flow`, `.col`, `.land`, `.it` |
| Conversation anatomy | Three horizontal bars: conversation → turn 4 → AI call 12. A wedge runs from the chosen segment to the next bar. | `#derived`, `.lvl`, `.seg`, `.wedge` |
| How the total is calculated | Three sums. The two result boxes are the same size, in one column. | `.calc`, `.eq`, `.res`, `.total` |
| Growth trends | One row per turn: chart of calls so far, that turn's parts, running total | `#growth`, `.turn`, `.tl`, `.tr`, `.cum` |
| Cheap or expensive | Three fact cards and two share bars | `.three`, `.weigh` |

Each part has a tall rotated label on its left (`.side`) that starts level with its first block, not with its heading. Full-width curly braces separate the parts. Only the two anatomy drill-downs use wedges.

Words: conversation, conversation turn, AI call, tool call, tokens (`../landing/README.md`).

## The numbers

Example: Codex conversation `01a2796b`, model `gpt-6.3-astra`, 282 trace lines. Checked on 2026-12-22 against `parseCodex` in `codex.mjs`: one conversation, no findings, every turn and part total matches.

| Turn | AI calls | Total | Cached context | Cache write | New input | Output |
|---|---|---|---|---|---|---|
| 1 | 8 | 127,899 | 118,943 | 0 | 8,039 | 917 |
| 2 | 5 | 96,619 | 91,568 | 0 | 4,090 | 961 |
| 3 | 1 | 22,829 | 21,562 | 0 | 757 | 510 |
| 4 | 12 | 327,831 | 309,632 | 0 | 16,116 | 2,083 |
| 5 | 6 | 255,148 | 247,825 | 0 | 6,430 | 893 |
| 6 | 2 | 91,005 | 89,878 | 0 | 861 | 266 |
| 7 | 2 | 94,130 | 91,474 | 0 | 1,869 | 787 |
| All | 36 | 1,015,461 | 970,882 | 0 | 38,162 | 6,417 |

AI call 12 of turn 4: 30,780 cached + 0 write + 7,590 new + 1,013 output = 39,383. Reasoning 42 is inside output, never added again.

| Shown | Comes from |
|---|---|
| Cached context, "Accumulated context (cached)" | `cached_input_tokens`. Includes instructions and tool definitions, not only earlier turns. |
| Cache write | `cache_write_input_tokens`. Codex records 0 in all 2,721 local records checked: likely not reported, so any writes sit inside New input. The page says so (see how-we-know-codex.md). |
| New input | **App computes:** `input_tokens − cached_input_tokens − cache_write_input_tokens` |
| Output, Reasoning | `output_tokens`, `reasoning_output_tokens` |
| Call total | `total_tokens`, checked against the parts |
| Turn and conversation totals, "so far", percentages | **App computes** (sums). One decimal. |
| Credit shares (40.9 / 32.1 / 27.0 %) | **Estimate:** credits = cached×10 + new×200 + output×1,000, per 1M tokens |

Percent base: conversation bar and turn 4 calls use the conversation total; call parts use the call; growth panels use the turn.

Already in the app's parsed data: turns, calls, the four parts, reasoning, tool names, model, effort, quota readings (`codex.mjs`, `usage.mjs`). Not provided by the parser: the field-name skeletons of section 1. Keep those as static text.

## Where a number comes from (on the page, all five files)

Decided 2026-12-22. "Reported / estimated" did not cover the page: most numbers are exact sums or subtractions.

- A key above the anatomy bars: **From the trace** = the app reads the number as it is. **Worked out** = the app adds, subtracts or divides trace numbers (exact, not estimated). Every percentage is worked out.
- One caption (`.from`) under each anatomy bar, under each of the three sums, once above the growth rows, and on the three fact cards. No marks inside boxes.
- **Estimate** is used for one thing only: the credit shares.
- The trace also holds running turn and conversation counters. The app does not show them: it sums the AI calls and checks against them, so those totals are "worked out".
- The wedges start at the selected box and run past the caption (`u` in the wedge script).

### Links from counts to trace fields

- The captions name the fields, spelled as record → `usage.` field. Each name is a link (`<a href="#f-…">`) to its row in part 3, "Lands in: the AI call's token parts". Six targets: `f-input`, `f-cached`, `f-write`, `f-output`, `f-reasoning`, `f-total`. The row you land on is highlighted (`:target`). No script.
- Numbers themselves and the boxes around them are not links. A worked-out number has no single field, so its caption links the fields it is added or subtracted from.
- The Back button must return the reader to where they clicked. Let this page scroll as a whole: no inner scrolling box like the Day screen's `.col`. **Not tested: check it in the build.**

## Drawing rules

- **Anatomy bars:** width follows tokens. Minimum widths: turn 200px, Cache write 250px, Output 330px. The page says small parts are widened.
- **Wedges:** from the bottom edges of the selected segment to the two ends of the next bar; filled with the segment's tint, 5px edge in the level colour.
- **Growth charts:** every row has the same 36 call slots and the same height scale (largest call = 260px). Current turn full colour, earlier turns at 0.2 opacity, later turns absent. Stack from the bottom: cached, write, new, output.
- **Running-total bar:** its length is (tokens so far ÷ conversation total) of the box width.
- **Tool labels:** `exec` → "Tool call: exec"; `sleep` → "Tool call: sleep"; `request_user_input_async` → "Tool call: ask the user"; none → "No tool call".

## Colours

`../desktop/README.md` colours, plus these, approved in this drawing (that file says "no other colours"; this page is the exception):

| Colour | Use |
|---|---|
| `#0f4a37` | Active Codex tab only |
| `#1a1a1a` | Cached context in the growth section, so accumulated context stands out. Light `#c9ced6` elsewhere. |
| `#aab3c1` | Cache write in the anatomy and sums (close to cached on purpose). The growth legend uses `#8d6bc8`. |
| `#c4572b` | AI call level and field underlines on this Codex page |
| `#d9ebe4`, `#f6ddd2`, `#f4efe1`, `#f2f0e2` | Tints of selected turn, selected call, call boxes, call sum terms |
| `#6b6b6b`, `#9a9a9a`, `#e9e9e7`, `#dcdcda` | Side panel and unused records |

## Outside facts used on the page

- Rates: [OpenAI Codex rate card](https://help.openai.com/en/articles/20001106-codex-rate-card), read 2026-12-22. `gpt-6.3-astra`, credits per 1M tokens: input 200, cached 10, output 1,000. Rates are per model and change; show the model and rates beside the estimate, as drawn.
- Cache lifetime: [OpenAI prompt caching guide](https://developers.openai.com/api/docs/guides/prompt-caching), read 2026-12-22. For GPT-5.6 and later the API keeps an entry at least 30 minutes by default, not indefinitely. That is the API; Codex's own setting was not checked. The page therefore says only "after a long enough break" and gives no minutes.

## Not settled by the drawing

The drawing does not decide these. Each has a **default so the build can start**. The defaults are the designer's, not owner-approved: list them in the PR.

| Question | Default |
|---|---|
| Fixed example, or the user's own trace? | Fixed example, as `../about/` does. Several texts only fit this trace (turn 4 selected, turn 3 vs 4 "14×", "did not happen between the turns"). |
| Where the page sits in the app's navigation | Owner, 2026-12-22: a "How it works" tab before About. |
| Link to the evidence page | "How do you know?" next to the page title, opening `../evidence/` (`data-action="evidence"`). Not in the drawing. |
| Claude tab content | Built 2026-12-22: `claude-pages.mjs` draws `/how-it-works/claude` from `claude-example.json` with these styles. One markup for all widths; under 1200px its columns stack. |
| "Conversation" means one activity burst split by a 15-minute gap (`../desktop/README.md`); the page calls the trace's conversation by that name. | Same thing for this example (one burst). |
| Credits bar vs the "tokens only, never money" rule | Keep: credits are not money, and it is marked as an estimate. |

## Done when

- Every field name in a caption jumps to its highlighted row in part 3, and Back returns to the same place.
- At 960, 1200, 1280 and 1400px the page matches that folder's `how-it-works.html`, with no sideways scroll, also with a 15px scrollbar.
- Every number equals the tables above.
- No console CSP errors, and both wedges are drawn.
- Day, Turn, Summaries and About look unchanged.
