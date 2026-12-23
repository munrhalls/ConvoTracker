# ConvoTracker: ABOUT page design

**This file is the current design for the About page.** It is built in `showAbout()` in `app.mjs`. `01-about.png` / `.html` is the first mock-up, kept for its style; the order below replaces its layout.

The page answers one question per block, in this order:

1. Is it safe? The privacy banner, with a drawing (`about-local.svg`) of the files, the code and the result all on your computer.
2. What is this? One sentence.
3. Where did my tokens go? The last 7 days: total, share of each token type, what each type means, and a button to the ranking in Summaries. Beside it, why cached context grows, from one of the reader’s own turns, which opens.
4. Can I trust it? What the checks found in the reader’s logs, how to check by hand, and what the totals leave out.
5. How is it made? Read the logs, split each AI call, add up. Then the few words not explained above.

## Rules
- Every number comes from the reader’s own logs. The 7 day total equals Summaries → Last 7 days.
- Explain a term where it is first used, once.
- Give the size of anything left out when it is known.
- “Check these numbers” opens with a plain verdict and the sum. Labels, rule names and raw records are folded, and open by themselves when a check failed.
- Words follow `../landing/README.md`: conversation, conversation turn, AI call, AI tool call, tokens used.
