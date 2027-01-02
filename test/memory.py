"""Play from memory, and the card of a sunk ship. Needs the local server."""
import json,os,re,subprocess
from playwright.sync_api import sync_playwright
HERE=os.path.dirname(os.path.abspath(__file__)); U='http://localhost:8787'; bad=[]
def ok(name,good,more=''): print('ok  ' if good else 'FAIL',name,more); good or bad.append(name)
L=[(0,'F',0,11),(0,'F',14,11),(1,'F',0,0),(1,'F',14,0),(0,'FR',5,6),(1,'CR',5,5),(0,'BB',9,6),(1,'DD',9,5),(0,'CR',2,8),(1,'SB',12,1)]
def state(mem): return dict(pieces=[dict(id=i,o=p[0],t=p[1],x=p[2],y=p[3],alive=True,moved=i in(5,9),far=False,known=i==8,fly=None,beat=0) for i,p in enumerate(L)],turn=0,phase='move',q=None,winner=None,why=None,quiet=0,n=5,rules=2,**({'memory':True} if mem else {}))
head=lambda g:g.inner_text('#sHead'); btn=lambda g,t:g.locator('#acts button, #extra button',has_text=t).first
with sync_playwright() as p:
    b=p.chromium.launch(args=['--window-size=1400,1400']); errs=[]
    def page(url=U,w=1280,h=860,t=False,pref=None):
        c=b.new_context(viewport={'width':w,'height':h},screen={'width':w,'height':h},has_touch=t,is_mobile=t); g=c.new_page(); g.on('pageerror',lambda e:errs.append(str(e))); g.goto(url); g.wait_for_timeout(1000); return g
    def sq(g,x,y): r=g.locator('#sea').bounding_box(); g.mouse.click(r['x']+(x+.5)*r['width']/15,r['y']+(y+.5)*r['height']/12)
    def load(g,mem): g.evaluate("s=>localStorage.setItem('sb-game',JSON.stringify({mode:'play',state:s,level:'easy',rec:null,log:[['Old','']],last:null}))",state(mem)); g.reload(); g.wait_for_timeout(800)
    # against the computer
    g=page(); ok('tick box while placing',g.locator('#memory').count()==1 and not g.locator('#memory').is_checked()); g.screenshot(path='/tmp/mem_setup.png'); g.locator('#memory').check(); g.reload(); g.wait_for_timeout(900); ok('remembered',g.locator('#memory').is_checked())
    btn(g,'Place all for me').click(); btn(g,'Start game').click(); g.wait_for_timeout(300); s=g.evaluate("()=>JSON.parse(localStorage.getItem('sb-game'))"); ok('game and its record know it',s['state'].get('memory') is True and s['rec'].get('memory') is True); ok('says so at the start','from memory' in g.inner_text('#log'))
    for mem in(True,False):
        n='from memory' if mem else 'normal'; load(g,mem); ok(f'{n}: eye on my seen ship',g.locator('.pc em').count()==(0 if mem else 1)); ok(f'{n}: mark on ships that moved',g.locator('.pc.foe.mv').count()==(0 if mem else 2),g.locator('.pc.foe.mv').count())
        sq(g,5,5); g.wait_for_timeout(1400); ok(f'{n}: the answer is said',g.locator('.say',has_text='One cruiser').count()==1); g.wait_for_timeout(7000)
        for _ in range(40):
            if head(g) in('Your turn','Ask or end turn','“Who are you?”'): break
            g.wait_for_timeout(300)
        ok(f'{n}: afterwards the ship is '+('face down again' if mem else 'face up'),g.locator('.pc.foe.t-CR').count()==(0 if mem else 1)); ok(f'{n}: answer still in the messages until I move','One cruiser' in g.inner_text('#log'),g.inner_text('#log').replace('\n',' | '))
        load(g,mem); sq(g,2,8); g.wait_for_timeout(150); sq(g,2,7); g.wait_for_timeout(300); ok(f'{n}: old messages '+('go' if mem else 'stay')+' when I move',('Old' in g.inner_text('#log'))==(not mem)); g.wait_for_timeout(3500)
    # the card of a sunk ship
    load(g,False); sq(g,9,5); g.wait_for_timeout(200); t0=None; seen=0; big=0
    for i in range(70):
        r=g.evaluate("()=>{const e=document.querySelector('.pc.foe.sunk.t-DD');if(!e)return null;const c=document.getElementById('sea').getBoundingClientRect().width/15;return [e.getBoundingClientRect().width/c,document.querySelectorAll('.say').length,document.getElementById('sHead').textContent]}")
        if r: seen+=1; big+=r[0]>1.3 and r[1]>0
        if seen==8 and r: g.screenshot(path='/tmp/mem_sunk.png')
        g.wait_for_timeout(50)
    g.wait_for_timeout(1500)
    ok('sunk ship lies open, large and named, for about two seconds',big*.05>1.4,f'{big} of {seen} looks'); ok('then it is gone and I go again',g.locator('.sunk').count()==0 and head(g)=='Your turn',head(g))
    # friend game: the host chooses, the friend has to agree again
    a=page(); a.click('#bFriends'); a.click('#invite'); a.wait_for_timeout(900); code=a.inner_text('#roomCode'); got=[]; f=b.new_context(viewport={'width':1280,'height':860}).new_page(); f.on('pageerror',lambda e:errs.append(str(e))); f.on('websocket',lambda w:w.on('framereceived',lambda d:got.append(d if isinstance(d,str) else str(d)))); f.goto(f'{U}/#{code}'); f.wait_for_timeout(1100)
    ok('only the host can tick',a.locator('#memory').is_enabled() and f.locator('#memory').is_disabled() and 'Your friend chooses this' in f.inner_text('#acts label:has(#memory),#extra label:has(#memory)')); f.screenshot(path='/tmp/mem_friend.png')
    btn(f,'Place all for me').click(); btn(f,'I’m ready').click(); f.wait_for_timeout(400); a.locator('#memory').check(); f.wait_for_timeout(500); ok('friend sees the change and has to agree',f.locator('#memory').is_checked() and btn(f,'I’m ready').count()==1 and 'changed the tick boxes' in f.inner_text('#sText'),f.inner_text('#sText'))
    f.evaluate("()=>sessionStorage.x=1"); btn(a,'Place all for me').click(); btn(a,'I’m ready').click(); a.wait_for_timeout(300); ok('nothing starts without them',head(a)=='Fleet ready' and a.locator('#memory').is_disabled()); btn(f,'I’m ready').click(); f.wait_for_timeout(700); ok('starts',{head(a),head(f)}=={'Your turn','Friend’s turn'} and 'from memory' in f.inner_text('#log'),(head(a),head(f)))
    js="""import {createRequire} from 'module';const q=createRequire(import.meta.url),E=q('%s/../public/engine.js'),AI=q('%s/../public/ai.js');const U='http://localhost:8787',wait=ms=>new Promise(r=>setTimeout(r,ms));const mem=process.argv[2]==='1';
const {code}=await (await fetch(U+'/api/room',{method:'POST',body:JSON.stringify({memory:mem})})).json(),w=[];let leaks=0,held=0,views=0;for(let i=0;i<2;i++){const s=new WebSocket(U.replace('http','ws')+'/api/room/'+code);s.k=0;s.onmessage=e=>{const m=JSON.parse(e.data);if(m.view){s.v=m.view;s.k++;views++;if(m.view.winner===null)for(const p of m.view.pieces)if(p.alive&&!p.fly&&((p.o===1&&(p.t||p.known||p.moved||p.far||p.beat))||(p.o===0&&p.known)))leaks++}if(m.ev)for(const e of m.ev)if(e.r==='lose')held++;if(m.t==='room')s.key=m.key};await new Promise(r=>s.onopen=r);s.send('{"t":"hello","keys":[]}');while(!s.key)await wait(5);w.push(s)}
for(const s of w)s.send(JSON.stringify({t:'setup',list:AI.arrange(0)}));while(!w[0].v||!w[1].v)await wait(5);const ai=[AI.create('mid'),AI.create('mid')];
for(let k=0;k<260&&w[0].v.winner===null;k++){const i=w[0].v.actor===0?0:1,n=w.map(s=>s.k);w[i].send(JSON.stringify({t:'act',a:ai[i].choose(structuredClone(w[i].v))}));const t=Date.now();while(w.some((s,j)=>s.k===n[j])&&Date.now()-t<4000)await wait(1)}
w[0].send('{"t":"export"}');const f=await new Promise(r=>{w[0].addEventListener('message',e=>{const m=JSON.parse(e.data);if(m.t==='file')r(m.file)})});const post=async(p,b)=>(await fetch(U+'/api/file/'+p,{method:'POST',body:JSON.stringify(b)})).json();const look=await post('look',{file:f});const lk=look.view.pieces.filter(p=>p.alive&&!p.fly&&p.o===1&&p.t).length;
const again=await new Promise(async r=>{const s=new WebSocket(U.replace('http','ws')+'/api/room/'+code);s.onmessage=e=>{const m=JSON.parse(e.data);if(m.t==='sync')r(m)};s.onopen=()=>s.send(JSON.stringify({t:'hello',keys:[w[0].key]}))});
console.log(JSON.stringify({views,held,leaks,file:lk,story:again.story.length,since:again.since.length}));process.exit()"""%(HERE,HERE)
    open('/tmp/mem.mjs','w').write(js)
    for m in('1','0'):
        d=json.loads(subprocess.run(['node','/tmp/mem.mjs',m],capture_output=True,text=True).stdout.strip().splitlines()[-1]); ok(('from memory: the server sends nothing that was forgotten' if m=='1' else 'normal game: reminders are still sent'),(d['leaks']==0 and d['file']==0 and d['story']==d['since'] and d['held']>3) if m=='1' else d['leaks']>50,d)
    for w,h in((844,390),(390,844)):
        g=page(w=w,h=h,t=True); g.evaluate("document.getElementById('bPlay')?.click();document.getElementById('bMore').click()"); g.wait_for_timeout(500); ok(f'{w}x{h}: tick box in the drawer',g.locator('#drawer #memory').count()==1); g.locator('#drawer label:has(#memory)').tap(); g.wait_for_timeout(150); ok('tap works, drawer stays',g.locator('#memory').is_checked() and g.evaluate("document.querySelector('aside').classList.contains('open')")); g.screenshot(path=f'/tmp/mem_{w}.png')
    ok('no page errors',not errs,errs); b.close()
print('FAILED: '+', '.join(bad) if bad else 'all fine')
