import { readFile } from 'node:fs/promises'
import { CLOSE } from './estimate.mjs'

// The advanced part of both evidence pages: how the app itself is tested. Every claim names
// the test behind it, and tests/pages/evidence-tests.test.mjs fails when that test is gone.
// Measured on 23 Dec 2026. Counts only. How: tests/README.md.
export const MEASURED = {
  compared:{ codex:{ calls:2721, files:157 }, claude:{ calls:10698, files:381 } },
  mistakes:{ planted:100, caught:85, harmless:13, added:2 },
  repeats:{ small:200, zones:4, real:10 },
  // Real logs, 23 Dec 2026: [forecast, real] points of each window, oldest first.
  limit:{
    codex:[[18,24],[18,16],[25,25],[19,30],[13,13],[61,60],[107,100],[98,100],[106,100],[49,47],[90,91],[10,10],[20,20]],
    claude:[[114,100],[118,100],[48,100],[50,100],[45,100],[91,100]]
  }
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
      ['Move one token from new input to cached context','Notice it, although the total is still right.','codex/read.test.mjs','Moving one fresh token to cache keeps the total'],
      ['Write the same call twice','Count it once and say so.',SHARED,'distinguishes replay from conflicting counts'],
      ['Remove the last call','Say that a call it saw before is gone.',OBSERVED,'A lost final Codex call stays missing'],
      ['Stop in the middle of writing a line','Name the damaged line.',SHARED,'shows an interrupted write on its real line'],
      ['Add a kind of token the app does not know','Say so, not hide it.',SHARED,'distinguishes missing identity, missing usage, missing counts and schema drift']],
    dropped:[
      ['Show tokens as if they were usage','On my logs, tokens for one point of the limit differed by 30% between windows. Priced tokens differed by 12%.'],
      ['Work out the real weights from my own limit readings','Quite different weights fitted my readings about equally well. There is no way to tell which is right.'],
      ['Make the range smaller by dropping weights that fit badly','In a simulation with few readings, this often dropped the right one. Settings that kept it made the range hardly smaller.'],
      ['Show how many points of your limit one conversation used','Of 10 conversations that ran alone, 2 missed almost all of the movement. Something outside the logs may have used it.']],
    screen:['','pages/screen-numbers.test.mjs','every screen prints the counts under the right label']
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
    dropped:[
      ['Show tokens as if they were usage','Re-read text was 96% of my tokens but only about 30% of the priced use. Tokens would blame re-reading every time.'],
      ['Work out the real weights from my own limit readings','Of 645 sets of weights I tried, 146 fitted as well as the price list. There is no way to tell which is right.'],
      ['Make the range smaller by dropping weights that fit badly','In a simulation with few readings, this often dropped the right one. Settings that kept it made the range hardly smaller.'],
      ['Show how many points of your limit one conversation used','My logs held the limit at only a few moments, so the movement during one conversation was not there.']],
    screen:[' Background use (step 3) stays out of every total.','pages/screen-numbers.test.mjs','every screen prints the counts under the right label']
  }
}
const MIDNIGHT = ['shared/summary.test.mjs','Day and Summary conserve turn starts across']

// For the test: every [file, test name] this page relies on.
export const sources = provider => {
  const { local, damage, screen } = PROVIDERS[provider]
  const estimate = ESTIMATE.map(row => row.slice(2))
  return [local,[TRUTH,'every call, turn, conversation, day and summary equals the log lines'],[TRUTH,'the raw reader counts what is written, by hand'],[PLANTED,'funnel: each check catches a mistake that no other check catches'],
    ...damage.map(row => row.slice(2)),...estimate,screen.slice(1),MIDNIGHT]
}

const USAGE = 'shared/estimate.test.mjs'
const ESTIMATE = [
  ['Price logged calls by hand and compare','Give the same result, also for a cache kept 5 minutes and for long prompts.',USAGE,'priced use equals the log lines times the published price, by hand'],
  ['Try thousands of other weights between half and twice the price','Never leave the range it shows.',USAGE,'no weights between half and twice the price leave the range'],
  ['Use a model without a published price','Leave it out and say how many tokens are missing.',USAGE,'a model without a price is left out and named'],
  ['Add use that is not in the logs','Count the forecast as a miss.',USAGE,'use outside the logs shows up as a miss'],
  ['Make later windows very different','Forecast from earlier windows only, never from the answer.',USAGE,'a forecast never uses the window it forecasts, nor a later one'],
  ['Change how much the limit allows','Say that the prices do not explain the limit steadily.',USAGE,'a changed limit is admitted, and few windows prove nothing']]

const usagePart = provider => {
  const list = MEASURED.limit[provider], good = list.filter(([f,a]) => Math.abs(f/a-1)<=CLOSE).length, top = Math.max(...list.flat())
  return { list, good, chart:`<div class="est-chart" role="img" aria-label="${good} of ${list.length} forecasts within 10%">${list.map(([f,a]) => `<div title="Forecast ${f}, real ${a}"><i style="height:${Math.round(110*f/top)}px"></i><i class="real" style="height:${Math.round(110*a/top)}px"></i></div>`).join('')}</div><p class="limit">One pair for each 5-hour window. Dotted: forecast. Black: what my limit really did.</p>` }
}

// For every reader: how good is the usage estimate? app.mjs puts the reader's own checks in the empty box.
export function usageProof(provider) {
  const { list, good, chart } = usagePart(provider), claude = provider==='claude', maker = claude ? 'Anthropic' : 'OpenAI', name = PROVIDERS[provider].name
  return `<section class="step" id="usage-proof"><div class="no">≈</div><div class="box"><h2>And how good is the usage estimate?</h2>
<p>Everything above is about tokens, and tokens can be proved. How much of your <b>limit</b> they used cannot: no log says it, and ${maker} does not publish it. So the app shows an estimate, always with a range. It weighs each kind of token by its published price.</p>
<p>Is price a good guide? There is one way to find out. The app uses earlier limit windows to forecast how far your limit will move in the next one. Then it looks at what your limit really did. These are the windows in my own logs on 23 December 2026:</p>
${chart}
<div class="two"><div class="bad"><h3>If price were a bad guide</h3><p>The two bars of a pair would often be far apart.</p></div><div class="good"><h3>What I find</h3><p>${good} of ${list.length} forecasts came within 10%. ${claude
    ? 'That is not good. In November one point of my limit took about twice as much priced use as in mid-December. The logs do not say why. So for Claude Code, trust only big differences.'
    : 'The biggest miss is a window where my limit moved much more than these logs explain. Use outside the logs, such as ChatGPT, could do that. The logs cannot show it.'}</p></div></div>
<h3>Your own logs</h3><div data-estimate="${name}"></div>
<p class="limit">Every step, with all prices: <a href="/how-it-works${claude ? '/claude' : ''}#usage">How it works, part 3</a>. Ideas I tried and dropped are under “Advanced”.</p></div></section>`
}

const box = (letter,title,body,last = '') => `<section class="step adv ${last}"><div class="no">${letter}</div><div class="box"><h2>${title}</h2>${body}</div></section>`
const gives = (without,now) => `<div class="two"><div class="bad"><h3>Without this</h3><p>${without}</p></div><div class="good"><h3>What it gives you</h3><p>${now}</p></div></div>`
const three = list => `<div class="three">${list.map(([title,text]) => `<div><h3>${title}</h3><p>${text}</p></div>`).join('')}</div>`
const files = list => `<p class="limit">For developers: ${[...new Set(list)].map(f => `<code>tests/${f}</code>`).join(' · ')}</p>`

export function advanced(provider) {
  const p = PROVIDERS[provider], { compared, mistakes:m, repeats } = MEASURED, own = compared[provider]
  const cells = [['ok',m.caught],['quiet',m.harmless],['late',m.added]].map(([kind,n]) => `<i class="${kind}"></i>`.repeat(n)).join('')
  return `<details class="fold"><summary><h2 class="big"><span>Advanced</span>How the app itself is tested</h2></summary>
<p class="lead">The steps above prove one conversation. But is the app also right for yours, and does it stay right when I change it? For that there are tests: small programs that try to catch the app making a mistake. The biggest doubt comes first, because every later number depends on it.</p>
<ol class="map" aria-label="What is tested, in order"><li><b>A</b>Read the log</li><li><b>B</b>Notice damage</li><li><b>C</b>Add up and show</li><li class="on"><b>D</b>Do the tests work?</li><li class="on"><b>E</b>Are they steady?</li><li><b>F</b>Is the estimate honest?</li></ol>

${box('A',`Does the app read every ${p.name} log right?`,`<p>If the app misreads the log, everything after it is wrong too. So there is a second small reader that shares no code with the first. Both read the same files, and every AI call must come out the same, in the same turn. This also runs in the app each time you load it, and every conversation page shows the result.</p>
<div class="fork"><div class="src">The log files</div><div class="mid"><div>The app reads them</div><div>The second reader reads them</div></div><div class="end">Same numbers for every AI call?</div></div>
<p>${p.trap}</p>
${gives('The app would be checking itself. One mistake in its reader would look right everywhere.',`On my computer, on 23 December 2026: ${num(own.files)} ${p.name} log files, ${num(own.calls)} AI calls, <b>0 differences</b>. No call missing, none counted twice.${p.extra}</p><p>Later that day the second reader also learned to check turns, times and conversations. ${p.found}`)}
${files([TRUTH,PLANTED,p.local[0]])}`)}
<p class="so">So good logs are read right. Next: what if a log is not good?</p>

${box('B','Does the app notice when a log is damaged?',`<p>A wrong number that looks normal is the worst kind. So the tests take a small real log with all text removed, damage it on purpose, and check what the app does.</p>
<table class="harm"><tr><th>What the test does to the log</th><th>What the app must do</th></tr>${p.damage.map(([harm,must]) => `<tr><td>${harm}</td><td>${must}</td></tr>`).join('')}</table>
${gives('The app could quietly show a wrong number from a broken log.','These same checks run in the app each time you load it. You find the result on each conversation page and under “Check these numbers”, and a failed check is marked on Day.')}
${files(p.damage.map(row => row[2]))}`)}
<p class="so">So damage like this gets noticed. Next: are the numbers still right on your screen?</p>

${box('C','Do the numbers stay right up to your screen?',`<p>You do not see single calls first. You see days and summaries. So the tests follow the numbers up and compare them with the log lines again at each level.</p>
<ol class="climb">${['AI call','Turn','Conversation','Day','Summary'].map(name => `<li>${name}<small>= log lines</small></li>`).join('')}</ol>
<p>Days are tricky, so they get their own tests: work that goes on past midnight, and the two days a year when the clock changes and a day has 23 or 25 hours.${p.screen[0]}</p>
<p>Last, the tests read the main screens themselves: is each main number printed beside its own label?</p>
${gives('Every call could be right and the total for your day still wrong.','At every level, the total equals the sum of its AI calls in the log. Nothing was lost or added on the way up, and the main screens print those same numbers.')}
${files([TRUTH,MIDNIGHT[0],p.screen[1]])}`)}
<p class="so">So the numbers are tested from file to screen. Next: why believe the tests?</p>

${box('D','Would the tests notice a real mistake?',`<p>A test that never fails proves nothing. So I tested the tests. In a throwaway copy, I put ${m.planted} mistakes at random places in the app’s counting code, one at a time. Each time I looked: do the tests raise the alarm? The code that draws the screens was not part of this count.</p>
<div class="grid" role="img" aria-label="${m.caught} of ${m.planted} mistakes caught">${cells}</div>
<ul class="key3"><li><i class="ok"></i><b>${m.caught}</b> caught</li><li><i class="quiet"></i><b>${m.harmless}</b> missed, but no token number in my real logs changed</li><li><i class="late"></i><b>${m.added}</b> missed that did matter. I then added a test for each.</li></ul>
${gives('Passing tests could simply mean that the tests check nothing.','Most mistakes in the counting code set off an alarm. Not all: the tests are strong, not perfect. This was measured once, on 23 December 2026, for Codex and Claude Code together.')}
<p class="limit">The tests do not decide for themselves what is right. The right numbers come from the log lines, and the second reader is checked against numbers counted by hand.</p>`)}
<p class="so">So the tests can find mistakes. Last: do they give the same answer every time?</p>

${box('E','Are the tests steady?',`<p>A test that passes today and fails tomorrow for no reason teaches people to ignore it. Three things usually cause that. Each one is removed.</p>
${three([['Files that change',`${p.name} may write to a log while a test reads it. The test only expects what was there when it began.`],['The clock and the place',`The tests do not depend on today’s date or on where you live. I ran them in ${repeats.zones} time zones.`],['The internet','The tests need no internet and no account. Most use small logs that come with the app. Step A also uses the logs on your computer.']])}
${gives('A red result could be bad luck, and so could a green one.',`I ran the tests with small logs ${repeats.small} times, and the comparison with all my real logs ${repeats.real} times. <b>Every run passed.</b> The tests with small logs also run automatically each time I propose a change to the app.`)}`)}
<p class="so">So the token numbers are tested. Next: what about the part that is only an estimate?</p>

${box('F','Is the usage estimate honest?',`<p>Token counts can be proved. The usage estimate cannot, so these tests ask something else: does it follow the rules it states, and does it admit it when it misses?</p>
<table class="harm"><tr><th>What the test does</th><th>What the app must do</th></tr>${ESTIMATE.map(([what,must]) => `<tr><td>${what}</td><td>${must}</td></tr>`).join('')}</table>
<h3>What I tried and dropped</h3>
<table class="harm"><tr><th>Idea</th><th>Why it is not in the app</th></tr>
${p.dropped.map(([idea,why]) => `<tr><td>${idea}</td><td>${why}</td></tr>`).join('')}</table>
${gives('A guess could look like a fact.','Every estimate shows its range, and your own hits and misses.')}
${files(ESTIMATE.map(row => row[2]))}`)}
<p class="so">One step is left, as before: the limits.</p>

${box('G','What can the tests not tell you?','<p>Tests make mistakes unlikely. They do not make them impossible.</p>'+three([
  ['A call that was never logged','The tests compare the app with the log. They cannot see what the log leaves out.'],
  ['A shared misunderstanding',`The second reader and the app understand the log in the same way. If that idea were wrong, both would be wrong. That is why steps 2 and 3 above compare with ${p.name}’s own numbers.`],
  ['Tomorrow’s log format',`${p.name} can change how it writes logs. The app points out token kinds it does not know, but I would have to update it.`]]),'last')}

<section class="own run"><h2>Run the tests yourself</h2>
<p>Open a terminal in the app’s folder and type this. It takes a few seconds. It also does step A on all your own logs. Nothing leaves your computer.</p>
<pre>node --test</pre><p class="limit">At the end, look for “fail 0”.</p></section></details>`
}

export async function evidenceCodex() {
  const design = await readFile(new URL('design/evidence/01-evidence.html',import.meta.url),'utf8')
  return design.match(/<main[\s\S]*<\/main>/)[0].replace('<section class="own">',own => usageProof('codex')+'\n'+own).replace('</main>',() => advanced('codex')+'\n</main>')
}
