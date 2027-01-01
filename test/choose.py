"""Choosing which ships to name, the eye on identified pieces, and what is marked on coming back to a friend game. Needs the local server."""
import json,os,subprocess
from playwright.sync_api import sync_playwright
HERE=os.path.dirname(os.path.abspath(__file__)); bad=[]; U='http://localhost:8787'
def ok(name,good,more=''): print('ok  ' if good else 'FAIL',name,more); good or bad.append(name)
L=[(0,'F',0,11),(0,'F',14,11),(1,'F',0,0),(1,'F',14,0),(1,'BB',6,5),(0,'DD',6,6),(0,'DD',5,6),(0,'DD',7,6),(0,'DD',8,6),(0,'CR',1,8),(1,'CR',12,2)]
ST=dict(pieces=[dict(id=i,o=q[0],t=q[1],x=q[2],y=q[3],alive=True,moved=False,far=False,known=False,fly=None,beat=0) for i,q in enumerate(L)],turn=1,phase='answer',q=dict(id=4,target=5),winner=None,why=None,quiet=0,n=5,rules=2)
with sync_playwright() as p:
    b=p.chromium.launch(args=['--window-size=1400,1400']); errs=[]
    def page(url=U,w=1280,h=860,t=False):
        c=b.new_context(viewport={'width':w,'height':h},screen={'width':w,'height':h},has_touch=t,is_mobile=t); c.add_init_script("{const W=WebSocket;window.WebSocket=class extends W{constructor(u){super(window.cut?'ws://localhost:1/':u);window.sock=this}}}"); g=c.new_page(); g.on('pageerror',lambda e:errs.append(str(e))); g.goto(url); g.wait_for_timeout(1200); return g
    for n,w,h,t in(('pc',1280,860,False),('phone',844,390,True),('turned',390,844,True)):
        g=page(U,w,h,t); S=lambda:g.evaluate("()=>JSON.parse(localStorage.getItem('sb-game')).state")
        def load(by='BB'):
            st=json.loads(json.dumps(ST)); st['pieces'][4]['t']=by; g.evaluate("s=>localStorage.setItem('sb-game',JSON.stringify({mode:'play',state:s,level:'easy',rec:null,log:[],last:null}))",st); g.reload(); g.wait_for_timeout(900)
            if g.locator('#bPlay').is_visible(): g.locator('#bPlay').tap(); g.wait_for_timeout(300)
        def sq(x,y):
            r=g.locator('#sea').bounding_box(); X,Y=(r['x']+r['width']-(y+.5)*r['width']/12,r['y']+(x+.5)*r['height']/15) if n=='turned' else (r['x']+(x+.5)*r['width']/15,r['y']+(y+.5)*r['height']/12)
            g.touchscreen.tap(X,Y) if t else g.mouse.click(X,Y); g.wait_for_timeout(250)
        hit=lambda l:(l.tap() if t else l.click(),g.wait_for_timeout(300))
        named=lambda:sorted(q['id'] for q in S()['pieces'] if q['o']==0 and q['known'])
        B=lambda i:g.locator('#pop button').nth(i)
        load(); ok(n+': three answers',[x.strip() for x in g.locator('#pop button').all_inner_texts()]==['One destroyer','Two destroyers…','Three destroyers…'])
        hit(B(1)); ok(n+': two: the neighbours flash',g.locator('.pc.tgt').count()==2 and g.locator('.pc.grp').count()==1 and g.inner_text('#sHead')=='Which second ship?'); g.screenshot(path=f'/tmp/choose_{n}.png')
        sq(8,6); ok(n+': a ship that doesn’t fit does nothing',S()['phase']=='answer' or n!='pc') if n=='pc' else None
        hit(g.locator('#acts button',has_text='Back')); ok(n+': back to the three answers',g.locator('#pop button').count()==3 and g.locator('.pc.tgt').count()==0)
        hit(B(1)); sq(7,6); g.wait_for_timeout(2500); ok(n+': named the asked ship and the one on the right',named()==[5,7],named()); load('TB'); hit(B(1)); sq(7,6); g.wait_for_timeout(2500); ok(n+': ships that held carry the eye',g.locator('.pc em').count()==2 and [S()['pieces'][i]['alive'] for i in(4,5,7)]==[False,True,True]); g.screenshot(path=f'/tmp/eye_{n}.png')
        load(); hit(B(2)); sq(8,6); g.wait_for_timeout(2500); ok(n+': three: the far ship takes the middle one along',named()==[5,7,8],named())
        load(); hit(B(2)); sq(7,6); ok(n+': three: asks for the third',g.inner_text('#sHead')=='Which third ship?'); sq(5,6); g.wait_for_timeout(2500); ok(n+': three chosen one by one',named()==[5,6,7],named())
        load(); hit(B(0)); g.wait_for_timeout(2500); ok(n+': one',named()==[5],named())
    # through the server, by both seats, including the choice
    js="""import {createRequire} from 'module';const q=createRequire(import.meta.url),E=q('%s/../public/engine.js'),AI=q('%s/../public/ai.js');const U='http://localhost:8787',wait=ms=>new Promise(r=>setTimeout(r,ms));
let with2=0,wrong=0,moved=false;const {code}=await (await fetch(U+'/api/room',{method:'POST'})).json(),w=[];for(let i=0;i<2;i++){const s=new WebSocket(U.replace('http','ws')+'/api/room/'+code);s.k=0;s.onmessage=e=>{const m=JSON.parse(e.data);if(m.view){s.v=m.view;s.k++}if(m.t==='room')s.key=m.key};await new Promise(r=>s.onopen=r);s.send('{"t":"hello","keys":[]}');while(!s.key)await wait(5);w.push(s)}
for(const s of w)s.send(JSON.stringify({t:'setup',list:AI.arrange(0)}));while(!w[0].v||!w[1].v)await wait(5);const ai=[AI.create('mid'),AI.create('mid')];
for(let k=0;(k<500||w[0].v.actor!==0||w[0].v.phase!=='move'||!moved)&&w[0].v.winner===null;k++){const i=w[0].v.actor===0?0:1,v=w[i].v;let a=ai[i].choose(structuredClone(v)),set=null;if(a.k!=='answer'&&i===0)moved=false;if(a.k==='move'&&i===1)moved=true;if(v.phase==='answer'){const l=E.namings(v,v.pieces[v.q.target]),two=l.filter(x=>x.length>1),c=two[two.length-1]||l[0];a={k:'answer',n:c.length,with:c.map(p=>p.id)};set=a.with;with2++}
const n=w.map(s=>s.k);w[i].send(JSON.stringify({t:'act',a}));const t=Date.now();while(w.some((s,j)=>s.k===n[j])&&Date.now()-t<4000)await wait(1);if(set){const q=w[i].v.pieces,d=set.map(x=>q[x]);if(!(d.every(p=>!p.alive)||d.every(p=>p.known)))wrong++}}
console.log(JSON.stringify({code,keys:w.map(s=>s.key),with2,wrong,winner:w[0].v.winner,pos:w[0].v.pieces.map(p=>p.alive?[p.x,p.y]:0),n:w[0].v.n}));process.exit()"""%(HERE,HERE)
    open('/tmp/choose.mjs','w').write(js); d=json.loads(subprocess.run(['node','/tmp/choose.mjs'],capture_output=True,text=True).stdout.strip().splitlines()[-1])
    ok('friend game: chosen ships are the ones at stake',d['with2']>0 and d['wrong']==0,(d['with2'],d['wrong']))
    if d['winner'] is None:
        g=page(f"{U}/#{d['code']}-{d['keys'][0]}"); fr=g.locator('.mk.new').count(),g.locator('.mk.was').count(),g.locator('.mk.lost').count(); ok('coming back: friend’s moves are marked',sum(fr)>0,fr); print('    ',g.locator('#log li').all_inner_texts()[-1]); g.screenshot(path='/tmp/back.png')
        g.locator('#acts button',has_text='Skip turn').click(); g.wait_for_timeout(900); ok('the marks go when I play',g.locator('.mk.new,.mk.lost').count()==0)
        f=page(f"{U}/#{d['code']}-{d['keys'][1]}"); ok('the friend comes back too',f.inner_text('#sHead')=='Your turn',f.inner_text('#sHead'))
        # the page stays open, but the connection is gone while the friend plays
        end=g.evaluate("()=>{const l=document.getElementById('log');return l.scrollHeight-l.scrollTop-l.clientHeight}"); ok('newest message is in view',end<3,end)
        g.evaluate("()=>{window.cut=true;sock.close()}"); g.wait_for_timeout(500); f.locator('#acts button',has_text='Skip turn').click(); f.wait_for_timeout(600)
        v=page(f"{U}/#{d['code']}-{d['keys'][0]}"); v.locator('#acts button',has_text='Skip turn').click(); f.wait_for_timeout(900)
        done=f.evaluate("()=>{const r=document.getElementById('sea').getBoundingClientRect();return [r.left,r.top,r.width,r.height]}"); mine=f.evaluate("()=>[...document.querySelectorAll('.pc.ship:not(.foe)')].map(e=>[+e.style.getPropertyValue('--x'),+e.style.getPropertyValue('--y')])"); cell=lambda c:f.mouse.click(done[0]+(c[0]+.5)*done[2]/15,done[1]+(c[1]+.5)*done[3]/12)
        for m in mine:
            cell(m); f.wait_for_timeout(100); to=f.evaluate("()=>{const e=document.querySelector('.mk.to');return e&&[+e.style.getPropertyValue('--x'),+e.style.getPropertyValue('--y')]}")
            if to: cell(to); f.wait_for_timeout(900); break
        g.evaluate("()=>{window.cut=false}"); g.wait_for_timeout(9000); ok('open page catches up and marks the move',g.locator('.mk.new').count()==1 and g.locator('.mk.was').count()==1 and g.inner_text('#sHead')!='Reconnecting…',(g.inner_text('#sHead'),g.locator('.mk.new').count()))
    ok('no page errors',not errs,errs); b.close()
print('FAILED: '+', '.join(bad) if bad else 'all fine')
