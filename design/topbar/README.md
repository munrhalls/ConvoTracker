# The look: top bar, logo and every page under it

`approved.png` is the chosen design of the bar (23 Dec 2026): black and white, figure 2, with the bar in Jost Light. The rest of the app follows it.

- `logo.svg`: the definitive logo (26 Dec 2026), used in the bar, the site and the film. It replaces the mark drawn in `approved.png`.
- `icon.svg`: the tab icon: the same ring greys, drawn plain so it reads at 16px.
- `jost.woff2`: Jost, weights 300 to 500, SIL Open Font License (`OFL.txt`). Served locally, nothing is fetched online.

The bar is `topbar.mjs`. The shared look is `topbar.css` in the project root. Every page loads it last.

## Rules

1. **Black, white and greys.** The one color is red, and it marks a failed check or a coverage warning.
2. **Data uses the greys of the ring in the logo**, the same on every page: cache read `#d0d0d0`, new input `#8c8c8c`, cache write `#4d4d4d`, output `#000`. Claude Code is `#000` and Codex `#8c8c8c`, always with the name beside it.
3. **One font, Jost.** Titles and large numbers are Light (300), text is 400, emphasis is 500. Log text and commands stay monospace.
4. **Lines are 1px.** The chosen box has 2px.
5. **Buttons, menus and tabs are pills**, like the menu in the bar. The chosen one is filled black.
6. **Dotted means not solid fact**: what would be wrong, what is missing, an empty field. The dotted wedges on the anatomy pages are the beam in the logo: a part, enlarged.

`tests/browser/browser.test.mjs` opens every screen and fails on any other color or font. The images in the other design folders are older than this look. Their HTML files are current.
