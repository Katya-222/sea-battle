/* Sparring partner that plays like the people in the saved games: ships stand in blocks of three of a kind,
   one block at a time walks forward side by side, answers with the whole block, and asks when that looks good. */
const E=require('../public/engine.js'),V=require('../public/ai.js');const{W,H}=E;
const FLEET=['.S.......m.CCCC','TSSBmSSSAttTDDC','tMmBDDFFTttMmmC','tQMFDDFFFTMQMmM'];              // an example of such a fleet, front row first
const MAP={S:'SB',m:'MS',C:'CR',T:'T',B:'BB',A:'A',t:'TB',D:'DD',M:'M',F:'FR',Q:'F'};
function fleet(o,rnd=Math.random){
  if(rnd()<.35){const flip=rnd()<.5,out=[];FLEET.forEach((r,d)=>[...r].forEach((c,x)=>{if(c!=='.')out.push({t:MAP[c],x:flip?W-1-x:x,y:o===0?8+d:3-d})}));return out}
  let best=null,bs=-1e9;const s=V.arrange(o,rnd,[],1);                                                                    // otherwise the usual fleet with ships of a kind pulled together
  const cell={},key=(x,y)=>y*W+x;s.forEach(p=>cell[key(p.x,p.y)]=p.t);const rows=o===0?[8,9,10,11]:[0,1,2,3],ks=[];for(const y of rows)for(let x=0;x<W;x++)ks.push([x,y]);
  const near=(x,y,t)=>[[1,0],[-1,0],[0,1],[0,-1]].filter(([a,b])=>rows.includes(y+b)&&x+a>=0&&x+a<W&&cell[key(x+a,y+b)]===t).length,back=o===0?11:0;
  const sc=(x,y)=>{const t=cell[key(x,y)];if(!t)return Math.abs(y-back)*.6;if(t==='F')return y===back?12:-9;if(t==='M')return(3-Math.abs(y-back))*1;return E.isShip(t)?2.2*Math.min(2,near(x,y,t)):near(x,y,'TB')?2:0};
  for(let k=0;k<5000;k++){const a=ks[Math.floor(rnd()*60)],b=ks[Math.floor(rnd()*60)],A=key(...a),B=key(...b);if(cell[A]===cell[B])continue;const zone=[a,b,...[a,b].flatMap(([x,y])=>[[x+1,y],[x-1,y],[x,y+1],[x,y-1]].filter(([u,v])=>rows.includes(v)&&u>=0&&u<W))],uniq=[...new Map(zone.map(z=>[key(...z),z])).values()],s0=uniq.reduce((n,z)=>n+sc(...z),0);[cell[A],cell[B]]=[cell[B],cell[A]];if(uniq.reduce((n,z)=>n+sc(...z),0)<s0)[cell[A],cell[B]]=[cell[B],cell[A]]}
  return ks.filter(([x,y])=>cell[key(x,y)]).map(([x,y])=>({t:cell[key(x,y)],x,y}))}
function create(){
  const ai=V.create('hard');let team=null,since=0,convoy=null;
  return{choose(v){
    if(v.phase==='answer')return{k:'answer',n:v.q.max};
    const a=ai.choose(v);if(v.phase==='ask'||a.k==='ask'||a.k==='fire'||a.k==='bomb')return a;
    const s={pieces:v.pieces},mine=E.side(s,v.me),foes=E.side(s,1-v.me),up=v.me===0?-1:1,occ=new Set(v.pieces.filter(p=>p.alive).map(p=>p.y*W+p.x));
    if(a.k==='move'){const p=v.pieces[a.id];if(foes.some(q=>Math.abs(q.x-a.x)+Math.abs(q.y-a.y)===1)||(foes.some(q=>q.known&&Math.abs(q.x-p.x)+Math.abs(q.y-p.y)<=2)))return a}   // contact: let judgement decide
    if(Math.random()<.12)return a;
    const ring=(q,c)=>Math.max(Math.abs(q.x-c.x),Math.abs(q.y-c.y))===1;                                  // a boat walks forward and its mine or torpedo follows
    if(convoy&&!(v.pieces[convoy[0]].alive&&v.pieces[convoy[1]].alive&&!v.pieces[convoy[1]].fly))convoy=null;
    if(!convoy&&Math.random()<.02){const c=[];for(const p of mine)if(p.t==='MS'||p.t==='TB')for(const q of mine)if(q.t===(p.t==='MS'?'M':'T')&&!q.fly&&ring(p,q))c.push([p.id,q.id]);if(c.length)convoy=c[Math.floor(Math.random()*c.length)]}
    if(convoy&&Math.random()<.6){const[b,l]=convoy.map(i=>v.pieces[i]),fwd=(p,c)=>(c.y-p.y)*up,ahead=(l.y-b.y)*up;let m=null;
      if(ahead>0){const c=E.movesFor(s,b).filter(c=>ring(c,l)&&fwd(b,c)>0)[0];if(c)m={k:'move',id:b.id,x:c.x,y:c.y}}
      else{const c=E.movesFor(s,l).filter(c=>ring(c,b)&&fwd(l,c)>0)[0];if(c)m={k:'move',id:l.id,x:c.x,y:c.y};else{const d=E.movesFor(s,b).filter(c=>ring(c,l)&&fwd(b,c)>0)[0];if(d)m={k:'move',id:b.id,x:d.x,y:d.y}}}
      if(m)return m}
    if(team)team=team.filter(id=>v.pieces[id].alive);
    if(!team||team.length<2||++since>45){since=0;const c=[];for(const p of mine)if(E.isShip(p.t)&&p.t!=='BB'&&p.t!=='MS'){const g=E.defGroup(s,p);if(g.length===3)c.push(g.map(q=>q.id))}
      const w=c.map(g=>{const p=v.pieces[g[0]];return{SB:.3,TB:.5,FR:1,DD:1.5,CR:1.5}[p.t]*(1+Math.max(0,g.reduce((n,i)=>n+(v.me===0?11-v.pieces[i].y:v.pieces[i].y),0)/3-2)*.4)});let r=Math.random()*w.reduce((x,y)=>x+y,0);team=c.length?c[w.findIndex(x=>(r-=x)<=0)]||c[0]:null}
    if(!team)return a;
    const T=team.map(id=>v.pieces[id]),cx=T.reduce((n,p)=>n+p.x,0)/T.length,cy=T.reduce((n,p)=>n+p.y,0)/T.length;
    const goal=foes.filter(q=>!q.fly).sort((p,q)=>Math.abs(p.x-cx)+Math.abs(p.y-cy)-Math.abs(q.x-cx)-Math.abs(q.y-cy))[0];if(!goal)return a;
    let best=null;for(const p of T)for(const c of E.movesFor(s,p)){if(Math.abs(c.x-p.x)+Math.abs(c.y-p.y)>1)continue;const o=T.filter(q=>q!==p),link=o.filter(q=>Math.abs(q.x-c.x)+Math.abs(q.y-c.y)===1).length;
      const gain=Math.abs(p.x-goal.x)+Math.abs(p.y-goal.y)-Math.abs(c.x-goal.x)-Math.abs(c.y-goal.y),lag=(p.y-cy)*-up;const z=gain*1.2+lag*gain*.9+link*.7+Math.random()*.3;if(gain>0&&(link||lag>-.2)&&(!best||z>best.z))best={z,a:{k:'move',id:p.id,x:c.x,y:c.y}}}
    return best?best.a:a}}}
module.exports={create,fleet};
