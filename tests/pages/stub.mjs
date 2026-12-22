import assert from 'node:assert/strict'

// Runs app.mjs with its real event handlers on a stand-in page: no browser, network or private
// logs. Back does what the browser does: pop the address, then tell the app.
export async function mount(t,snapshot,{ hash = '', evidence = '<main class="ev"></main>' } = {}) {
  snapshot = { notes:{}, claudeReadings:[], ...snapshot }
  const before = structuredClone(snapshot)
  const listeners = {}, body = {}, stack = ['/'+hash]
  const dialog = { showModal(){ this.open = true } }, panel = {}
  const listen = (name,fn) => { listeners[name] = fn }
  const target = { scrollTop:0, focus(){}, scrollIntoView(){ document.scrolled = true } }
  globalThis.document = {
    body, addEventListener:listen, querySelectorAll:()=>[],
    querySelector:s=>s==='dialog[open]' ? null : target,
    getElementById:id=>id==='inspection' ? dialog : id==='example' ? panel : {},
    defaultView:{ setTimeout(){}, clearTimeout(){}, addEventListener:listen,
      location:{ get hash(){ return stack.at(-1).slice(1) }, assign(url){ document.opened = url } },
      history:{ pushState(a,b,url){ stack.push(url) }, replaceState(a,b,url){ stack[stack.length-1] = url } } }
  }
  // Drawing never changes the numbers it draws.
  t.after(()=>{ delete globalThis.document; assert.deepEqual(snapshot,before) })
  t.mock.method(globalThis,'fetch',async url=>url.startsWith('/evidence') ? { ok:evidence!==null, text:async()=>evidence } : { ok:true, json:async()=>snapshot })
  await import('../../app.mjs?'+encodeURIComponent(t.name))
  const page = () => body.innerHTML
  return { snapshot, stack, page, dialog, panel,
    click(action,value = ''){ listeners.click({ target:{ closest:()=>({ dataset:{ action, value }, hasAttribute:()=>false }) } }); return page() },
    select(value){ listeners.change({ target:{ id:'trace-choice', value } }) },
    back(){ stack.pop(); listeners.popstate(); return page() },
    key(key){ listeners.keydown({ key }); return page() } }
}
