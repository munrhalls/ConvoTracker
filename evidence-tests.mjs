import { readFile } from 'node:fs/promises'
import { load } from './how-parts.mjs'
import { BAR_STYLE, page, tabs } from './how-it-works.mjs'
import { COLORS } from './costs-page.mjs'

// The advanced part of both evidence pages: how the app itself is tested. Every claim names
// the test behind it, and tests/pages/evidence-tests.test.mjs fails when that test is gone.
// Measured on 23 Dec 2026, dollars on 25 Dec. Counts only. How: tests/README.md.
export const MEASURED = {
  compared:{ codex:{ calls:2721, files:157 }, claude:{ calls:10698, files:381 } },
  mistakes:{ planted:100, caught:85, harmless:13, added:2 },
  repeats:{ small:200, zones:4, real:10 },
  dollars:{ codex:3076, claude:17100, planted:40 }
}
const num = n => n.toLocaleString('en-US')

const TRUTH = 'shared/truth.test.mjs', PLANTED = 'shared/disqualify.test.mjs', OBSERVED = 'shared/observed.test.mjs', SHARED = 'helpers.mjs'
const PROVIDERS = {
  codex:{
    name:'Codex', local:['local/codex.test.mjs','every Codex call on this computer equals its log lines'],
    found:'It found one mistake: two logs of helper AIs (subagents) were filed under the session that started them. I fixed that. Their token counts were right.',
    trap:'Codex writes remembered text inside the input. Each reader has to take it out, with its own code.',
    extra:' It also compares every turn with Codex’s own counter.',
    damage:[
      ['Remove an AI call from the middle','Say that Codex’s own counter no longer fits.','codex/read.test.mjs','Codex detects a deleted middle call'],
      ['Move one token from new input to cache read','Notice it, although the total is still right.','codex/read.test.mjs','Moving one fresh token to cache keeps the total'],
      ['Write the same call twice','Count it once and say so.',SHARED,'distinguishes replay from conflicting counts'],
      ['Remove the last call','Say that a call it saw before is gone.',OBSERVED,'A lost final Codex call stays missing'],
      ['Stop in the middle of writing a line','Name the damaged line.',SHARED,'shows an interrupted write on its real line'],
      ['Add a kind of token the app does not know','Say so, not hide it.',SHARED,'distinguishes missing identity, missing usage, missing counts and schema drift']],
    screen:''
  },
  claude:{
    name:'Claude Code', local:['local/claude.test.mjs','every Claude Code call on this computer equals its log lines'],
    found:'It found one mistake: a damaged log line had split one turn into two. I fixed that. No token was lost or added.',
    trap:'Claude Code repeats one note on several lines and can copy old answers into a new file. Each reader has to count every answer once, with its own code.',
    extra:' None of these logs came from a subagent, so that case is tested only with made-up logs.',
    damage:[
      ['Repeat a note with other numbers','Keep the first, add nothing and say so.','claude/read.test.mjs','Claude piece with other counts is reported once'],
      ['Change one token in one of the two copies of the counts','Name the kind of token that no longer fits.','claude/read.test.mjs','Claude single iteration drift disqualifies only the contradictory component'],
      ['Copy an old answer into a new file','Count it once.','claude/read.test.mjs','copied fork history counts once'],
      ['Remove an answer','Say that an answer it saw before is gone.',OBSERVED,'Claude fragments count once across forks and disappear only when all copies are gone'],
      ['Stop in the middle of writing a line','Name the damaged line.',SHARED,'shows an interrupted write on its real line'],
      ['Add a kind of token the app does not know','Say so, not hide it.',SHARED,'distinguishes missing identity, missing usage, missing counts and schema drift']],
    screen:' Background use (step 3) stays out of every total.'
  }
}
const PERIODS = ['shared/costs.test.mjs','a period takes the turn at its start and not the one at its end'], ROWS = ['shared/costs.test.mjs','the screen says what the view says, under the right name, and each row leads to its own item'], SUMS = ['shared/costs.test.mjs','rows, folded rows and rows without a price add up to the total']

// For the test: every [file, test name] this page relies on.
export const sources = provider => {
  const { local, damage } = PROVIDERS[provider]
  const estimate = ESTIMATE.map(row => row.slice(2))
  return [local,[TRUTH,'every call, turn, conversation and period equals the log lines'],[TRUTH,'the raw reader counts what is written, by hand'],[PLANTED,'funnel: each check catches a mistake that no other check catches'],
    ...damage.map(row => row.slice(2)),...estimate,[PRICED,'dollars on this computer'],PERIODS,ROWS,SUMS]
}

const PRICE = 'shared/estimate.test.mjs', PRICED = 'local/costs.test.mjs', RANK = 'shared/costs.test.mjs'
const ESTIMATE = [
  ['Change one price in the app','The test sees that it no longer matches the official list.',PRICE,'every price equals the official list, for every model and kind of token'],
  ['Price logged calls by hand','The app gives the same result, also for a cache kept 5 minutes and for long prompts.',PRICE,'priced use equals the log lines times the published price, by hand'],
  ['Use a model without a published price','The app gives it no dollars and says how many tokens are missing.',PRICE,'a model without a price is left out and named'],
  ['Give one turn many cheap tokens, and another a few dear ones','Costliest puts the dear one first.',RANK,'the costliest turn is not the one with the most tokens'],
  ['Change a number on the Research page','The test sees that it no longer matches the saved results.','pages/research.test.mjs','every figure on the Research page follows from the saved results']]

// Step 6 of both pages: can dollars tell how much of a limit was used? The figures are those of the Research page.
export function limitStep(provider) {
  const { rows } = load('research.json'), row = key => rows.find(r => r.key===key), mean = r => r.samples.reduce((a,b) => a+b,0)/r.samples.length
  const bars = [['Mostly output','text-low','output'],['Almost all cache write','cache-write','write'],['Almost all cache read','cache-read','carried']], most = Math.max(...rows.map(mean))
  return `<section class="step" id="limit"><div class="no">6</div><div class="box"><h2>Can dollars tell how much of your limit was used?</h2>
<p>No. I measured what 1% of my own 5-hour limit cost at list price, for different kinds of work. If a limit counted dollars, each kind would cost the same.</p>
<div class="bars">${bars.map(([name,key,kind]) => `<span>${name}</span><div class="bar"><i style="flex:none;box-sizing:border-box;width:${(100*mean(row(key))/most).toFixed(1)}%;background:${COLORS[kind]};color:${kind==='carried' ? '#000' : '#fff'}">$${mean(row(key)).toFixed(2)}</i></div>`).join('')}</div>
<div class="two"><div class="bad"><h3>If dollars were the limit</h3><p>The three bars would be equally long.</p></div><div class="good"><h3>What you find</h3><p>The longest is about twice the shortest. So two conversations with the same dollars can use up very different parts of a limit.</p></div></div>
<p class="limit">Claude Code, Sonnet 5.6, one evening: 24 December 2026.${provider==='claude' ? '' : ' Codex was not measured.'} <a data-ctl="internal" href="/research">I tried to calculate your limit. Here is what happened.</a></p></div></section>
<p class="so">One step is left, and it matters just as much.</p>`
}
export const OWN = `<section class="own"><h2>Now check your own conversation</h2><p>The app checks every conversation it finds. Open one: the box below its costs shows how many numbers were compared with the log and what was wrong. “Check these numbers” there puts each call next to the original note.</p><a class="cta" data-ctl="internal" href="/">Open my costs</a></section>`

const box = (letter,title,body,last = '') => `<section class="step adv ${last}"><div class="no">${letter}</div><div class="box"><h2>${title}</h2>${body}</div></section>`
const gives = (without,now) => `<div class="two"><div class="bad"><h3>Without this</h3><p>${without}</p></div><div class="good"><h3>What it gives you</h3><p>${now}</p></div></div>`
const three = list => `<div class="three">${list.map(([title,text]) => `<div><h3>${title}</h3><p>${text}</p></div>`).join('')}</div>`
const files = list => `<p class="limit">For developers: ${[...new Set(list)].map(f => `<code>tests/${f}</code>`).join(' · ')}</p>`

export function advanced(provider) {
  const p = PROVIDERS[provider], { compared, mistakes:m, repeats } = MEASURED, own = compared[provider]
  const cells = [['ok',m.caught],['quiet',m.harmless],['late',m.added]].map(([kind,n]) => `<i class="${kind}"></i>`.repeat(n)).join('')
  return `<details class="fold"><summary><h2 class="big"><span>Advanced</span>How the app itself is tested</h2></summary>
<p class="lead">The steps above follow one conversation. But is the app also right for yours, and does it stay right when I change it? For that there are tests: small programs that try to catch the app making a mistake. The biggest doubt comes first, because every later number depends on it.</p>
<ol class="map" aria-label="What is tested, in order"><li><b>A</b>Read the log</li><li><b>B</b>Notice damage</li><li><b>C</b>Add up and show</li><li class="on"><b>D</b>Do the tests work?</li><li class="on"><b>E</b>Are they steady?</li><li><b>F</b>Are the dollars right?</li></ol>

${box('A',`Does the app read every ${p.name} log right?`,`<p>If the app misreads the log, everything after it is wrong too. So there is a second small reader that shares no code with the first. Both read the same files, and every AI call must come out the same, in the same turn. This also runs in the app each time you load it, and every conversation page shows the result.</p>
<div class="fork"><div class="src">The log files</div><div class="mid"><div>The app reads them</div><div>The second reader reads them</div></div><div class="end">Same numbers for every AI call?</div></div>
<p>${p.trap}</p>
${gives('The app would be checking itself. One mistake in its reader would look right everywhere.',`On my computer, on 23 December 2026: ${num(own.files)} ${p.name} log files, ${num(own.calls)} AI calls, <b>0 differences</b>. No call missing, none counted twice.${p.extra}</p><p>Later that day the second reader also learned to check turns, times and conversations. ${p.found}`)}
${files([TRUTH,PLANTED,p.local[0]])}`)}
<p class="so">So good logs are read right. Next: what if a log is not good?</p>

${box('B','Does the app notice when a log is damaged?',`<p>A wrong number that looks normal is the worst kind. So the tests take a small real log with all text removed, damage it on purpose, and check what the app does.</p>
<table class="harm"><tr><th>What the test does to the log</th><th>What the app must do</th></tr>${p.damage.map(([harm,must]) => `<tr><td>${harm}</td><td>${must}</td></tr>`).join('')}</table>
${gives('The app could quietly show a wrong number from a broken log.','These same checks run in the app each time you load it. You find the result on each conversation page and under “Check these numbers”.')}
${files(p.damage.map(row => row[2]))}`)}
<p class="so">So damage like this gets noticed. Next: are the numbers still right on your screen?</p>

${box('C','Do the numbers stay right up to your screen?',`<p>You do not see single calls first. You see whole conversations, for a period you choose. So the tests follow the numbers up and compare them with the log lines again at each level.</p>
<ol class="climb">${['AI call','Turn','Conversation','Period'].map(name => `<li>${name}<small>= log lines</small></li>`).join('')}</ol>
<p>Periods are tricky, so they get their own tests: a turn that starts at the first or the last moment, work that goes on past midnight, and the days when the clock changes.${p.screen}</p>
<p>Last, the tests read the screens themselves: does each row show the amount of its own conversation, turn or call, and does a click open that one?</p>
${gives('Every call could be right and the total for your week still wrong.','At every level, the total equals the sum of its AI calls in the log. Nothing was lost or added on the way up, and the screens print those same numbers.')}
${files([TRUTH,PERIODS[0],'local/costs.test.mjs'])}`)}
<p class="so">So the numbers are tested from file to screen. Next: why believe the tests?</p>

${box('D','Would the tests notice a real mistake?',`<p>A test that never fails proves nothing. So I tested the tests. In a throwaway copy, I put ${m.planted} mistakes at random places in the app’s counting code, one at a time. Each time I looked: do the tests raise the alarm? The code that draws the screens was not part of this count.</p>
<div class="grid" role="img" aria-label="${m.caught} of ${m.planted} mistakes caught">${cells}</div>
<ul class="key3"><li><i class="ok"></i><b>${m.caught}</b> caught</li><li><i class="quiet"></i><b>${m.harmless}</b> missed, but no token number in my real logs changed</li><li><i class="late"></i><b>${m.added}</b> missed that did matter. I then added a test for each.</li></ul>
${gives('Passing tests could simply mean that the tests check nothing.','Most mistakes in the counting code set off an alarm. Not all: the tests are strong, not perfect. This was measured once, on 23 December 2026, for Codex and Claude Code together.')}
<p class="limit">The tests do not decide for themselves what is right. The right numbers come from the log lines, and the second reader is checked against numbers counted by hand.</p>`)}
<p class="so">So the tests can find mistakes. Next: do they give the same answer every time?</p>

${box('E','Are the tests steady?',`<p>A test that passes today and fails tomorrow for no reason teaches people to ignore it. Three things usually cause that. Each one is removed.</p>
${three([['Files that change',`${p.name} may write to a log while a test reads it. The test only expects what was there when it began.`],['The clock and the place',`The tests do not depend on today’s date or on where you live. I ran them in ${repeats.zones} time zones.`],['The internet','The tests need no internet and no account. Most use small logs that come with the app. Step A also uses the logs on your computer.']])}
${gives('A red result could be bad luck, and so could a green one.',`I ran the tests with small logs ${repeats.small} times, and the comparison with all my real logs ${repeats.real} times. <b>Every run passed.</b> The tests with small logs also run automatically each time I propose a change to the app.`)}`)}
<p class="so">So the token numbers are tested. Next: are the dollars worked out from them correctly?</p>

${box('F','Are the dollars worked out right?',`<p>Dollars are tokens × price. A wrong price or a wrong sum would still look normal on the screen. So there is a second calculator. It reads the raw log lines itself, shares no code with the app, and has the official prices typed again${provider==='codex' ? ', from another list of OpenAI: the app uses credits, the second calculator uses dollars' : ''}.</p>
<div class="fork"><div class="src">The log files</div><div class="mid"><div>The app: tokens × its prices</div><div>The second calculator: tokens × prices typed again</div></div><div class="end">Same dollars for every AI call?</div></div>
<table class="harm"><tr><th>What the test does</th><th>What must happen</th></tr>${ESTIMATE.map(([what,must]) => `<tr><td>${what}</td><td>${must}</td></tr>`).join('')}</table>
${gives('One wrong price would quietly change the order of your conversations.',`On my computer, on 25 December 2026: ${num(MEASURED.dollars[provider])} AI calls priced twice, <b>0 differences</b>.</p><p>I also put ${MEASURED.dollars.planted} mistakes in the code that prices, sorts and shows the dollars, one at a time. The tests caught every one of them.`)}
<p class="limit">This proves the arithmetic. It says nothing about your limit: step 6.</p>
${files([PRICED,...ESTIMATE.map(row => row[2])])}`)}
<p class="so">One step is left, as before: the limits.</p>

${box('G','What can the tests not tell you?','<p>Tests make mistakes unlikely. They do not make them impossible.</p>'+three([
  ['A call that was never logged','The tests compare the app with the log. They cannot see what the log leaves out.'],
  ['A shared misunderstanding',`The second reader and the app understand the log in the same way. If that idea were wrong, both would be wrong. That is why steps 2 and 3 above compare with ${p.name}’s own numbers.`],
  ['Tomorrow’s log format',`${p.name} can change how it writes logs. The app points out token kinds it does not know, but I would have to update it.`]]),'last')}

<section class="own run"><h2>Run the tests yourself</h2>
<p>Get <a data-ctl="external" href="https://github.com/munrhalls/TokenCostLens" target="_blank" rel="noreferrer">the source code</a>, open a terminal in its folder and type this. It also does step A on all your own logs, so it can take a minute or two. Nothing leaves your computer.</p>
<pre>node --test</pre><p class="limit">At the end, look for “fail 0”.</p></section></details>`
}

// Both evidence pages: the same frame, the style of the design file, the text of each tool.
const EVIDENCE = `body{margin:0;background:#fafafa}.ev{overflow:visible;max-height:none}.ev .own .cta{display:inline-block;padding:10px 24px;border-radius:99px;background:#000;color:#fff;text-decoration:none}.ev .own .cta:hover{background:#333}.ev a:focus-visible{outline:3px solid #000;outline-offset:2px}
#tabs{display:flex;box-sizing:border-box;max-width:1280px;margin:16px auto 0;padding:0 30px;font-family:Jost,system-ui,sans-serif}#tabs span.on{background:#000}`
export const evidencePage = (provider,body) => page({ title:'how do you know?'+(provider==='Codex' ? '' : ' · '+provider), current:'How it works', head:'<link rel="stylesheet" href="/evidence.css">', style:BAR_STYLE+EVIDENCE,
  body:`${tabs(provider,['/evidence','/evidence/claude'],`<a data-ctl="internal" href="/how-it-works${provider==='Codex' ? '' : '/claude'}">‹ How it works</a>`)}<main class="ev">${body.replace('<summary><h2 class="big">','<summary data-ctl="details"><h2 class="big">')}</main>` })
export async function evidenceCodex() {
  const design = await readFile(new URL('design/evidence/01-evidence.html',import.meta.url),'utf8')
  const body = design.match(/<main[^>]*>([\s\S]*)<\/main>/)[1].replace(/<p class="so">[^<]*<\/p>\s*(?=<section class="step last">)/,so => so+limitStep('codex')+'\n')
  return evidencePage('Codex',body+OWN+advanced('codex'))
}
