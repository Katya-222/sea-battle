// node test/play.mjs [actions]: plays a friend game over plain sockets on the local server and prints the room with both return links
import {createRequire} from 'module'; const q=createRequire(import.meta.url),E=q('../public/engine.js'),AI=q('../public/ai.js');
const U='http://localhost:8787',wait=ms=>new Promise(r=>setTimeout(r,ms));const {code}=await (await fetch(U+'/api/room',{method:'POST'})).json();
const w=[];for(let i=0;i<2;i++){const s=new WebSocket(U.replace('http','ws')+'/api/room/'+code);s.onmessage=e=>{const m=JSON.parse(e.data);if(m.view){s.v=m.view;s.k=(s.k||0)+1}if(m.t==='room')s.key=m.key};await new Promise(r=>s.onopen=r);s.send('{"t":"hello","keys":[]}');while(!s.key)await wait(5);w.push(s)}
for(const s of w)s.send(JSON.stringify({t:'setup',list:AI.arrange(0,Math.random,[],1)}));while(!w[0].v||!w[1].v)await wait(5);
const ai=[AI.create('mid'),AI.create('easy')];const limit=+process.argv[2]||1e9;let k=0;for(;k<limit&&w[0].v.winner===null;k++){const i=w[0].v.actor===0?0:1,n=w.map(s=>s.k);w[i].send(JSON.stringify({t:'act',a:ai[i].choose(structuredClone(w[i].v))}));const t=Date.now();while(w.some((s,j)=>s.k===n[j])&&Date.now()-t<4000)await wait(1)}
console.log(JSON.stringify({code,keys:w.map(s=>s.key),winner:w[0].v.winner,actions:k,turns:w[0].v.n}));w.forEach(s=>s.close());process.exit()
