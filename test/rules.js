const E=require('../public/engine.js'),A=require('../public/ai.js'),as=require('assert');
// rules table
const c=E.compare;
as.equal(c('DD',1,'DD',1),0);as.equal(c('CR',1,'DD',1),1);as.equal(c('SB',1,'BB',1),1);as.equal(c('SB',2,'BB',2),1);as.equal(c('SB',1,'BB',2),-1);as.equal(c('BB',1,'SB',1),-1);as.equal(c('BB',2,'SB',1),1);
const o=['SB','MS','TB','FR','DD','CR','BB'];
for(let i=0;i<7;i++){ if(i<6&&!(i==0&&0)){as.equal(c(o[i],2,o[i+1],1),1);as.equal(c(o[i+1],2,o[i],3),1);as.equal(c(o[i],3,o[i+1],2),-1);} if(i<5){as.equal(c(o[i],3,o[i+2],1),1);as.equal(c(o[i],2,o[i+2],1),-1)} if(i<4&&!(i==3&&0)&&!(o[i]=='SB'&&o[i+3]=='BB'))as.equal(c(o[i],3,o[i+3],1),-1)}
// scenarios
function mk(list,turn=0){return{pieces:list.map((p,id)=>({id,o:p[0],t:p[1],x:p[2],y:p[3],alive:true,moved:false,far:false,known:false,fly:null,beat:0})),turn,phase:'move',winner:null,why:null,quiet:0,n:1}}
const F=[[0,'F',0,11],[0,'F',14,11],[1,'F',0,0],[1,'F',14,0],[1,'CR',14,2],[0,'CR',14,9]];
let s=mk([...F,[0,'DD',5,5],[1,'FR',5,4]]);E.apply(s,{k:'ask',id:6,target:7});as(!s.pieces[7].alive&&s.turn===0&&s.phase==='move');
s=mk([...F,[0,'DD',5,5],[1,'M',5,4]]);E.apply(s,{k:'ask',id:6,target:7});as(!s.pieces[7].alive&&!s.pieces[6].alive&&s.turn===1);
s=mk([...F,[0,'MS',5,5],[1,'M',5,4]]);E.apply(s,{k:'ask',id:6,target:7});as(!s.pieces[7].alive&&s.pieces[6].alive&&s.turn===0);
s=mk([...F,[0,'DD',5,5],[1,'A',5,4],[1,'BB',7,2],[1,'DD',8,4]]);E.apply(s,{k:'ask',id:6,target:7});as(!s.pieces[8].alive&&s.pieces[9].alive&&!s.pieces[6].alive&&s.turn===1);
s=mk([...F,[0,'DD',5,5],[0,'DD',6,5],[1,'CR',5,4]]);E.apply(s,{k:'ask',id:6,target:8});as(!s.pieces[8].alive);
s=mk([...F,[0,'DD',5,5],[1,'CR',5,4],[1,'CR',5,3]]);let ev=E.apply(s,{k:'ask',id:6,target:7});as(s.phase==='answer'&&E.actor(s)===1&&E.view(s,0).q.max===null&&E.view(s,1).q.max===2&&E.view(s,1).q.id===undefined);as.throws(()=>E.apply(s,{k:'end'}));as.throws(()=>E.apply(s,{k:'answer',n:3}));ev=E.apply(s,{k:'answer',n:2});as(ev[0].n===2&&s.pieces[8].known&&!s.pieces[6].alive&&s.turn===1);
s=mk([...F,[0,'BB',5,5],[1,'CR',5,4],[1,'CR',5,3]]);E.apply(s,{k:'ask',id:6,target:7});E.apply(s,{k:'answer',n:1});as(!s.pieces[7].alive&&s.pieces[8].alive&&!s.pieces[8].known&&s.turn===0&&s.phase==='move');
// torpedo: 4 squares, then continues on own next turn
s=mk([...F,[0,'TB',5,9],[0,'T',5,8],[1,'BB',5,2]]);as.deepEqual(E.fireDirs(s,s.pieces[7]),[0,1,3]);E.apply(s,{k:'fire',id:7,dir:0});as.equal(s.pieces[7].y,4);E.apply(s,{k:'end'});as.equal(s.turn,1);as(s.pieces[8].alive);E.apply(s,{k:'end'});as(!s.pieces[8].alive&&!s.pieces[7].alive);
// escort
s=mk([...F,[0,'TB',5,8],[0,'T',5,9],[0,'M',9,9]]);as.equal(E.movesFor(s,s.pieces[8]).length,0);E.apply(s,{k:'move',id:6,x:5,y:7});as.equal(E.movesFor(s,s.pieces[7]).length,0);/* the boat left it behind */as.throws(()=>{s.phase='move';E.apply(s,{k:'move',id:7,x:5,y:8})});s.phase='ask';
as.throws(()=>E.apply(s,{k:'move',id:6,x:5,y:6}));
s=mk([...F,[0,'MS',0,1],[0,'MS',14,1]]);E.apply(s,{k:'ask',id:6,target:2});E.apply(s,{k:'ask',id:7,target:3});as.equal(s.winner,0);
// diagonal escort
s=mk([...F,[0,'TB',5,6],[0,'T',5,7]]);as.deepEqual(E.movesFor(s,s.pieces[7]).map(c=>c.x+','+c.y).sort(),['4,7','6,7']);
// beside one boat, a square around only another boat is not allowed; a diagonal start is fine
s=mk([...F,[0,'MS',5,6],[0,'M',6,7],[0,'MS',8,8]]);as.deepEqual(E.movesFor(s,s.pieces[7]).map(c=>c.x+','+c.y).sort(),['5,7','6,6']);
// a game recorded under the old rule still replays, and carries on under the new one
{const a=A.arrange(0),b=A.arrange(1),at=(l,t,x,y)=>{const p=l.find(p=>p.t===t),q=l.find(q=>q.x===x&&q.y===y);if(q){q.x=p.x;q.y=p.y}p.x=x;p.y=y;return p};const w=a.filter(p=>p.t!=='TB'&&p.t!=='T'&&p.t!=='SB'),g=[];
const cells=[];for(let y=11;y>7;y--)for(let x=14;x>=0;x--)if(!(x<3))cells.push([x,y]);const rest=a.filter(p=>!(p.t==='TB'||p.t==='T'));const tb=a.filter(p=>p.t==='TB'),to=a.filter(p=>p.t==='T');[tb[0].x,tb[0].y]=[0,8];[to[0].x,to[0].y]=[0,9];[...rest,...tb.slice(1),...to.slice(1)].forEach((p,i)=>{if(i<cells.length)[p.x,p.y]=cells[i];else[p.x,p.y]=[1+(i-cells.length)%2,11-((i-cells.length)>>1)]});
const s=E.newGame(a,b,0),rec=E.record(s,'pvp',{}),T=s.pieces.find(p=>p.o===0&&p.x===0&&p.y===9).id,B=s.pieces.find(p=>p.o===0&&p.x===0&&p.y===8).id;rec.acts=[{k:'move',id:B,x:0,y:7},{k:'end'},{k:'end'},{k:'move',id:T,x:0,y:8},{k:'end'}];
const r=E.rebuild(rec).state;as.equal(r.pieces[T].y,8);as(!('old' in r));s.polite=true;E.apply(s,rec.acts[0]);E.apply(s,rec.acts[1]);E.apply(s,rec.acts[2]);as.throws(()=>E.apply(s,rec.acts[3]))}
// torpedo asked: explodes; minesweeper safe; running one can't be asked
s=mk([...F,[0,'DD',5,5],[1,'T',5,4]]);E.apply(s,{k:'ask',id:6,target:7});as(!s.pieces[6].alive&&!s.pieces[7].alive&&s.turn===1);
s=mk([...F,[0,'MS',5,5],[1,'T',5,4]]);E.apply(s,{k:'ask',id:6,target:7});as(s.pieces[6].alive&&!s.pieces[7].alive&&s.turn===0);
s=mk([...F,[0,'DD',5,5],[1,'T',5,4]]);s.pieces[7].fly=2;as.throws(()=>E.apply(s,{k:'ask',id:6,target:7}));as.equal(E.targets(s,0).length,0);
// group backs the asker, only the asker is lost, equal groups both go
s=mk([...F,[0,'DD',5,5],[0,'DD',6,5],[0,'DD',7,5],[1,'BB',5,4]]);E.apply(s,{k:'ask',id:6,target:9});as(!s.pieces[9].alive&&s.turn===0);
s=mk([...F,[0,'FR',5,5],[0,'FR',6,5],[0,'FR',7,5],[1,'BB',5,4]]);E.apply(s,{k:'ask',id:6,target:9});as(!s.pieces[6].alive&&s.pieces[7].alive&&s.pieces[8].alive&&s.turn===1);
s=mk([...F,[0,'FR',5,5],[0,'FR',6,5],[1,'FR',5,4],[1,'FR',5,3]]);E.apply(s,{k:'ask',id:6,target:8});E.apply(s,{k:'answer',n:2});as([6,7,8,9].every(i=>!s.pieces[i].alive)&&s.turn===1);
// the owner chooses which touching ships to name; they must form one group with the asked ship
{const m=()=>{const s=mk([...F,[0,'BB',5,5],[1,'CR',5,4],[1,'CR',4,4],[1,'CR',6,4],[1,'CR',7,4]]);E.apply(s,{k:'ask',id:6,target:7});return s};s=m();
as.deepEqual(E.namings(s,s.pieces[7]).map(l=>l.map(p=>p.id).sort().join()),['7','7,8','7,9','7,8,9','10,7,9']);
for(const w of [[7,10],[8,9],[7],[7,8,9],[7,7],'x',[7,6]])as.throws(()=>E.apply(s,{k:'answer',n:2,with:w}));as.equal(s.phase,'answer');
E.apply(s,{k:'answer',n:2,with:[9,7]});as(!s.pieces[6].alive||!s.pieces[7].alive);s=m();E.apply(s,{k:'answer',n:3,with:[7,9,10]});as(!s.pieces[6].alive&&[7,9,10].every(i=>s.pieces[i].known&&s.pieces[i].alive)&&!s.pieces[8].known);
s=m();s.pieces[6].t='SB';E.apply(s,{k:'answer',n:2,with:[7,8]});as(!s.pieces[6].alive&&s.pieces[8].known&&!s.pieces[9].known)}
// from memory: nothing known is passed on to a person, and the setting survives saving
{const s=mk([...F,[0,'CR',5,5],[1,'DD',5,4],[1,'T',9,4]]);Object.assign(s.pieces[7],{known:true,moved:true,far:true,beat:3});s.pieces[6].known=true;s.pieces[8].fly=1;s.pieces[8].known=true;
let v=E.shown(s,0);as(v.pieces[7].t==='DD'&&v.pieces[6].known);s.memory=true;v=E.shown(s,0);as.deepEqual([v.pieces[7].t,v.pieces[7].known,v.pieces[7].moved,v.pieces[7].far,v.pieces[7].beat,v.pieces[6].known,v.pieces[6].t,v.pieces[8].t],[null,false,false,false,0,false,'CR','T']);
as(E.view(s,0).pieces[7].t==='DD'&&s.pieces[7].known);s.pieces[7].alive=false;as.equal(E.shown(s,0).pieces[7].t,'DD');s.winner=0;as(E.shown(s,0).pieces[6].known)}
// view hides
s=E.newGame(A.arrange(0),A.arrange(1));as(E.view(s,0).pieces.filter(p=>p.o===1).every(p=>p.t===null));

// the other side of the board: flipping twice changes nothing, and a flipped action means the same move
for(let g=0;g<3;g++){const s=E.newGame(A.arrange(0),A.arrange(1),g%2),rec=E.record(s,'pvp',{});s.polite=true;const ai=[A.create('mid'),A.create('mid')];let k=0;
while(s.winner===null&&k++<700){const o=E.actor(s),v=E.view(s,o);as.deepEqual(E.flipView(E.flipView(v)),v);if(o===1){const f=E.flipView(v);as.equal(f.me,0);as(f.pieces.every(p=>p.alive===false||p.o===1||p.t))}
const a=ai[o].choose(v);as.deepEqual(E.flipAction(E.flipAction(a)),a);E.apply(s,a);rec.acts.push(a)}
rec.winner=s.winner;as.equal(JSON.stringify(E.replay(JSON.parse(JSON.stringify(rec))).pieces),JSON.stringify(s.pieces));}
// a saved game is rebuilt exactly, at every single action, and from both sides
for(const kind of ['cpu','pvp']){const s=E.newGame(A.arrange(0),A.arrange(1),0),rec=E.record(s,kind,{});s.polite=kind==='pvp'?true:undefined;if(kind==='cpu')delete s.polite;const ai=[A.create('mid'),A.create('mid')],seen=[];let k=0;
while(s.winner===null&&k++<500){seen.push([rec.acts.length,JSON.stringify(s)]);const o=E.actor(s),a=ai[o].choose(E.view(s,o));E.apply(s,a);rec.acts.push(a)}
const file=JSON.parse(JSON.stringify(rec));for(const [i,j] of seen.filter((_,i)=>i%7===0))as.equal(JSON.stringify(E.rebuild(file,i).state),j);as.equal(JSON.stringify(E.rebuild(file).state),JSON.stringify(s));
const cut={...file,acts:file.acts.slice(0,300)},f=E.rebuild(E.flipRecord(cut)).state;as.deepEqual(E.view(f,0),E.flipView(E.view(E.rebuild(cut).state,1)));
// switch between friend and computer and keep playing, then rebuild that too
const c={...cut,winner:null,acts:[...cut.acts,{k:'mode',polite:kind==='cpu'}]},g=E.rebuild(c).state;for(let q=0;q<150&&g.winner===null;q++){const o=E.actor(g),a=ai[o].choose(E.view(g,o));E.apply(g,a);c.acts.push(a)}as.equal(JSON.stringify(E.rebuild(c).state),JSON.stringify(g))}
// a bomb goes off when the other bomb's blast reaches it, or when a torpedo hits it (also your own)
const B2=(l,x={})=>Object.assign(mk([...F,...l]),{rules:2},x);
s=B2([[0,'A',5,6],[1,'A',7,6],[0,'DD',9,6],[1,'DD',10,6]]);let bv=E.apply(s,{k:'bomb',id:6});as.equal(bv.filter(e=>e.e==='boom').length,2);as(!s.pieces[6].alive&&!s.pieces[7].alive&&!s.pieces[8].alive&&s.pieces[9].alive&&bv[1].chain&&bv[1].o===1);
s=B2([[0,'A',5,6],[1,'A',8,6],[0,'DD',9,6]]);bv=E.apply(s,{k:'bomb',id:6});as(bv.length===1&&s.pieces[7].alive);
for(const owner of [0,1]){s=B2([[0,'T',5,8],[0,'TB',5,9],[owner,'A',5,5],[0,'DD',7,5],[1,'DD',4,4],[1,'FR',5,2]]);bv=E.apply(s,{k:'fire',id:6,dir:0});as(bv.some(e=>e.e==='torphit')&&bv.some(e=>e.e==='boom'&&e.o===owner));as(!s.pieces[8].alive&&!s.pieces[9].alive&&!s.pieces[10].alive&&s.pieces[11].alive&&s.pieces[7].alive)}
s=B2([[0,'A',12,1],[1,'A',2,1],[0,'T',2,3],[0,'TB',2,4]]);s.pieces[2].alive=true;bv=E.apply(s,{k:'fire',id:8,dir:0});as(!s.pieces[2].alive&&s.pieces[3].alive);   // the chain can take a fort
// games recorded before this rule still replay the old way, and a running one is brought up to date
s=B2([[0,'A',5,6],[1,'A',7,6],[0,'DD',9,6]],{rules:1});E.apply(s,{k:'bomb',id:6});as(s.pieces[8].alive);
{const o=E.newGame(A.arrange(0),A.arrange(1),0);o.rules=undefined;delete o.rules;const r=E.record(o,'cpu',{});as.equal(r.rules,1);const ai=[A.create('mid'),A.create('mid')];const go=n=>{for(let i=0;i<n&&o.winner===null;i++){const q=E.actor(o),a=ai[q].choose(E.view(o,q));E.apply(o,a);r.acts.push(a)}};go(60);E.upgrade(o,r);as.equal(o.rules,2);go(400);const b=E.rebuild(JSON.parse(JSON.stringify(r))).state;as.equal(JSON.stringify(b.pieces),JSON.stringify(o.pieces));as.equal(b.rules,2);as.equal(E.upgrade(o,r).rules,2)}
// between two people a question with only one possible answer needs nobody's answer
for(const [T,near,want] of [['DD',false,true],['DD',true,false],['F',true,true],['M',false,true],['A',false,true]]){s=mk([...F,[0,'CR',5,6],[1,T,5,5],...(near?[[1,'DD',6,5]]:[])]);s.polite=true;s.phase='ask';E.apply(s,{k:'ask',id:6,target:7});as.equal(s.phase,'answer');const a=E.onlyAnswer(s);as.equal(!!a,want,T);if(a){const ev=E.apply(s,a);as(ev[0].e==='ask'&&s.phase!=='answer');as.equal(E.onlyAnswer(s),null)}}
// the computer never asks a group it has already seen to be too strong, on any level, but still takes one it can beat
for(const level of ['easy','mid','hard'])for(const [n,ask] of [[3,false],[2,true]]){const L=[...F.slice(0,4),[0,'TB',3,4],[1,'SB',2,4],[1,'SB',2,3],[1,'SB',3,3]].slice(0,5+n);
for(let i=0;i<60;i++){s=mk(L);s.phase='ask';s.pieces.slice(5).forEach(p=>{p.known=p.moved=true});const a=A.create(level).choose(E.view(s,0));if(!ask)as.equal(a.k,'end',level);else if(level==='hard')as.equal(a.k,'ask')}}
// a piece that travelled with a boat is approached with care; one that moved alone can't be a mine
{let big=0,n=0;for(let g=0;g<60;g++){const L=[...F.slice(0,2),[1,'F',0,0],[1,'F',14,0],[0,'CR',5,8],[0,'DD',6,9],[0,'CR',12,9],[1,'MS',5,3],[1,'M',6,3]];s=mk(L,1);const ai=A.create('hard');
for(let i=0;i<4;i++)for(const id of [7,8]){const p=s.pieces[id];E.apply(s,{k:'move',id,x:p.x,y:p.y+1});E.apply(s,{k:'end'});ai.choose(E.view(s,0));if(i<3||id<8)E.apply(s,{k:'end'})}
E.apply(s,{k:'ask',id:4,target:7});as(!s.pieces[7].alive&&s.turn===0);const a=ai.choose(E.view(s,0));n++;if(a.k==='ask'&&a.target===8)big++}as(big<n*.6,'asked the mine '+big+' of '+n)}
// the last submarine is kept back while the enemy has battleships, and used freely once they are gone
{const asks=gone=>{let n=0;for(let i=0;i<150;i++){s=mk([...F.slice(0,2),[1,'F',0,0],[1,'F',14,0],[0,'SB',5,6],[1,'SB',5,5],[1,'DD',9,2],[1,'BB',12,2],[1,'BB',13,2],...Array.from({length:5},(_,k)=>[0,'SB',k,8])]);s.phase='ask';
for(const p of s.pieces)if((p.o===0&&p.t==='SB'&&p.id>4)||(gone&&p.t==='BB')){p.alive=false;p.known=true}s.pieces[5].moved=s.pieces[5].known=true;if(A.create('hard').choose(E.view(s,0)).k==='ask')n++}return n},a=asks(false),b=asks(true);console.log('last submarine traded for another: '+a+' of 150 with battleships about, '+b+' without');as(a<15&&b>100)}
// thinking ahead: always a legal move, never sees hidden types, and takes a fort that is there for the taking
{let d=0;for(let g=0;g<3;g++){const s=E.newGame(A.arrange(0,Math.random,[],1),A.arrange(1,Math.random,[],1),g&1);s.polite=false;const ai=[A.create('hard'),A.deep('hard',Math.random,null,{games:120})];
for(let k=0;k<150&&s.winner===null;k++){const o=E.actor(s),v=E.view(s,o),c=JSON.stringify(v);const a=ai[o].choose(v);as.equal(JSON.stringify(v),c,'the view is left alone');E.apply(s,a);if(o)d++}}as(d>100);
s=mk([[0,'F',0,11],[0,'F',14,11],[1,'F',0,0],[1,'F',14,0],[0,'DD',0,2],[1,'CR',8,3]]);s.pieces[2].known=true;let hit=0;for(let i=0;i<20;i++){const a=A.deep('hard',Math.random,null,{games:200}).choose(E.view(s,0));if(a.k==='move'&&a.id===4&&a.y===1)hit++}as(hit>=18,'goes for the fort '+hit+' of 20')}
console.log('rules, flipped view, replay and saved games ok');
