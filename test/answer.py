"""Two players over plain web sockets: a question with one possible answer comes back at once, one with a choice waits."""
import json,subprocess
from playwright.sync_api import sync_playwright
U='http://localhost:8787'
JS="""async code=>{
 const open=()=>new Promise(r=>{const w=new WebSocket(location.origin.replace('http','ws')+'/api/room/'+code);w.log=[];w.onmessage=e=>{const m=JSON.parse(e.data);w.log.push(m);if(m.view)w.v=m.view};w.onopen=()=>{w.send('{"t":"hello","keys":[]}');setTimeout(()=>r(w),300)}});if(!window.W){window.W=[await open()];return 'first in'}const wait=ms=>new Promise(r=>setTimeout(r,ms));
 const w=window.W;w.push(await open());for(const x of w)x.send(JSON.stringify({t:'setup',list:AI.arrange(0,Math.random,[],1)}));await wait(400);
 const ai=[AI.create('mid'),AI.create('mid')],out={seats:w.map(x=>x.log.length>0),asked:0,auto:0,chosen:0,wrong:0,slow:0,steps:0};
 for(let k=0;k<300&&w[0].v.winner===null;k++){const i=w[0].v.actor===0?0:1,v=w[i].v,a=ai[i].choose(structuredClone(v)),n=w.map(x=>x.log.length),t=performance.now();out.steps++;
  w[i].send(JSON.stringify({t:'act',a}));while(w.some((x,j)=>x.log.length===n[j])&&performance.now()-t<3000)await wait(1);
  const ev=w[i].log.at(-1).ev||[];if(a.k==='ask'){out.asked++;const now=w[i].v.phase==='answer',d=w[1-i].v.pieces[a.target];
   if(now){out.chosen++;const q=w[1-i].v,g=Engine.defGroup(q,q.pieces[q.q.target]).length;if(!(Engine.isShip(d.t)&&g>1))out.wrong++}else{out.auto++;if(!ev.some(e=>e.e==='question')||!ev.some(e=>e.e==='ask'))out.wrong++;if(performance.now()-t>400)out.slow++}}}
 window.V=w.map(x=>x.v);return out}"""
OFF="""async()=>{const w=window.W,wait=ms=>new Promise(r=>setTimeout(r,ms)),ai=[AI.create('mid'),AI.create('mid')];   // now the other player is gone: ask until a lone piece is hit
 for(let k=0;k<900&&w[0].v.winner===null;k++){const i=w[0].v.actor===0?0:1,a=ai[i].choose(structuredClone(w[i].v)),d=a.k==='ask'&&w[1-i].v.pieces[a.target],lone=d&&!(Engine.isShip(d.t)&&Engine.defGroup(w[1-i].v,d).length>1);
  if(lone)w[1-i].close();await wait(lone?200:0);const n=w.map(x=>x.log.length),t=performance.now();w[i].send(JSON.stringify({t:'act',a}));
  while((lone?w[i].log.length===n[i]||!w[i].log.at(-1).ev:w.some((x,j)=>x.log.length===n[j]))&&performance.now()-t<3000)await wait(1);
  if(lone)return 'asked while offline, answered: '+!!w[i].log.at(-1).ev?.some(e=>e.e==='ask')+' after '+Math.round(performance.now()-t)+' ms'}
 return 'no lone piece came up'}"""
with sync_playwright() as p:
    b=p.chromium.launch(); c=b.new_context(); g=c.new_page(); g.goto(U); g.wait_for_timeout(500)
    code=g.evaluate("fetch('api/room',{method:'POST'}).then(r=>r.json()).then(r=>r.code)"); g.evaluate(JS,code); c.clear_cookies(); print(g.evaluate(JS,code)); print(g.evaluate(OFF))
