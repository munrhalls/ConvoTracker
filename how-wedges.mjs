// Draws the two wedges that join the anatomy bars. Copied from the design: the
// server blocks inline scripts.
export function wedges(){document.querySelectorAll('.wedge').forEach(w=>{const o=w.getBoundingClientRect(),f=w.previousElementSibling.querySelector(w.dataset.from).getBoundingClientRect(),t=w.nextElementSibling.querySelector('.bar_h').getBoundingClientRect(),h=o.height,u=f.bottom-o.top-3,m=h/2,a=f.left-o.left+3,b=f.right-o.left-3,c=t.left-o.left+2,d=t.right-o.left-2;
w.innerHTML=`<path d="M${a} ${u}V0C${a} ${m} ${c} ${m} ${c} ${h}H${d}C${d} ${m} ${b} ${m} ${b} 0V${u}Z" fill="${w.dataset.fill}"/><path d="M${a} ${u}V0C${a} ${m} ${c} ${m} ${c} ${h}M${b} ${u}V0C${b} ${m} ${d} ${m} ${d} ${h}" fill="none" stroke="${w.dataset.line}" stroke-width="5"/>`});}
wedges();addEventListener("resize",wedges);
