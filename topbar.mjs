// The black bar at the top of every page. The server pages and the app share it.
export const BRAND = '<img src="/logo.svg" alt="" width="82" height="82"><div class="brand"><b>TokenCostLens</b><span>For Claude Code &amp; Codex CLI subscription users, in the terminal</span></div>'
export const topbar = (nav = '') => `<header class="appbar">${BRAND}${nav}</header>`
