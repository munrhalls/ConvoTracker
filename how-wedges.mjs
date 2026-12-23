// Draws the two wedges that join the anatomy bars. Copied from the design: the
// server blocks inline scripts.
export function wedges(){document.querySelectorAll('.wedge').forEach(w=>{const o=w.getBoundingClientRect(),f=w.previousElementSibling.querySelector(w.dataset.from).getBoundingClientRect(),t=w.nextElementSibling.querySelector('.bar_h').getBoundingClientRect(),h=o.height,u=f.bottom-o.top-1,m=h/2,a=f.left-o.left+1,b=f.right-o.left-1,c=t.left-o.left,d=t.right-o.left-1;
w.innerHTML=`<path d="M${a} ${u}V0C${a} ${m} ${c} ${m} ${c} ${h}H${d}C${d} ${m} ${b} ${m} ${b} 0V${u}Z" fill="${w.dataset.fill}"/><path d="M${a} ${u}V0C${a} ${m} ${c} ${m} ${c} ${h}M${b} ${u}V0C${b} ${m} ${d} ${m} ${d} ${h}" fill="none" stroke="${w.dataset.line}" stroke-width="1.5" stroke-linecap="round" stroke-dasharray="0 5"/>`});}
// A link to a field opens the folded raw log it is in.
const reveal = hash => { const fold = hash.length>1 && document.getElementById(hash.slice(1))?.closest('details'); if (fold) fold.open = true };
addEventListener("click",e=>{const link=e.target.closest?.('a[href^="#"]');if(link)reveal(link.hash)});reveal(location.hash);
wedges();addEventListener("resize",wedges);
