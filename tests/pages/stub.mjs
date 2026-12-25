import assert from 'node:assert/strict'
import { entriesFor } from '../../usage.mjs'

export const at = (day,hour,minute=0) => +new Date(2026,11,day,hour,minute)
export const text = page => page.replace(/<[^>]+>/g,' ').replace(/\s+/g,' ')
// Turns with one call each and only the token kinds a test names. The model gives them a price.
export const ask = (time,model,usage) => ({ start:time, end:time+1000, prompt:'p', readings:[], model,
  calls:[{ time, tools:[], usage:{ carried:0, write:0, fresh:0, output:0, reasoning:0, ...usage, total:Object.values(usage).reduce((a,b)=>a+b) } }] })
export const priced = (id,provider,model,time,usage,project = 'shop') => entriesFor({ id, provider, project, title:id },[ask(time,model,usage)])[0]
// Usage differs from tokens on purpose: 'cached' has the most tokens and little usage.
// By hand, in dollars: 2M × 0.2 = 0.4 · 50k × 20 = 1 · 60k × 1,000 credits = 60 credits = 2.4 · 10k × 20 = 0.2. Together 4.
export const both = () => [priced('small','Claude Code','claude-opus-5-6',at(1,20),{ output:10000 }),priced('codex','Codex','gpt-6.3-astra',at(1,15),{ output:60000 }),
  priced('writer','Claude Code','claude-opus-5-6',at(1,12),{ output:50000 }),priced('cached','Claude Code','claude-opus-5-6',at(1,9),{ carried:2000000 })]
// The rows of a list by usage, on Day and on Summaries.
export const names = page => [...page.matchAll(/<b title="shop · (\w+)"/g)].map(m=>m[1])
export const shares = page => [...page.matchAll(/<b class="cv-u">([^<]*)</g)].map(m=>m[1])

// Runs app.mjs with its real event handlers on a stand-in page: no browser, network or private
// logs. Back does what the browser does: pop the address, then tell the app.
export async function mount(t,snapshot,{ hash = '', evidence = '<main class="ev"></main>', scrolled = [] } = {}) {
  snapshot = { notes:{}, claudeReadings:[], ...snapshot }
  const before = structuredClone(snapshot)
  const listeners = {}, body = {}, stack = [hash.startsWith('/') ? hash : '/app'+hash]
  const dialog = { showModal(){ this.open = true } }
  const listen = (name,fn) => { listeners[name] = fn }
  const target = { scrollTop:0, focus(){}, scrollIntoView(){ document.scrolled = true } }
  globalThis.document = {
    body, addEventListener:listen, querySelectorAll:()=>[],
    querySelector:s=>s==='dialog[open]' ? null : target,
    getElementById:id=>id==='inspection' ? dialog : { scrollIntoView(){ scrolled.push(id) } },
    defaultView:{ setTimeout(){}, clearTimeout(){}, addEventListener:listen,
      location:{ get hash(){ return stack.at(-1).replace(/^[^#]*/,'') }, assign(url){ document.opened = url } },
      history:{ pushState(a,b,url){ stack.push(url) }, replaceState(a,b,url){ stack[stack.length-1] = url } } }
  }
  // Drawing never changes the numbers it draws.
  t.after(()=>{ delete globalThis.document; assert.deepEqual(snapshot,before) })
  t.mock.method(globalThis,'fetch',async url=>url.startsWith('/evidence') ? { ok:evidence!==null, text:async()=>evidence } : { ok:true, json:async()=>snapshot })
  await import('../../app.mjs?'+encodeURIComponent(t.name))
  const page = () => body.innerHTML
  return { snapshot, stack, page, dialog,
    click(action,value = ''){ listeners.click({ target:{ closest:()=>({ dataset:{ action, value }, hasAttribute:()=>false }) } }); return page() },
    open(url){ stack.push(url); listeners.popstate(); return page() },
    back(){ stack.pop(); listeners.popstate(); return page() },
    key(key){ listeners.keydown({ key }); return page() } }
}
