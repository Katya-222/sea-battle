"""Lost connections, reloads while setting up, confirmations and games finished offline. Needs the local server (see README)."""
import json,os,socket,subprocess,threading
from playwright.sync_api import sync_playwright
HERE=os.path.dirname(os.path.abspath(__file__)); bad=[]
def ok(name,good,more=''): print('ok  ' if good else 'FAIL',name,more); good or bad.append(name)
game=lambda *a:json.loads(subprocess.run(['node',HERE+'/play.mjs',*a],capture_output=True,text=True).stdout.strip().splitlines()[-1])
class Relay:                                                       # stands between browser and server; can cut connections or let them die silently
    def __init__(s,port):
        s.socks=[]; s.dead=set(); l=socket.socket(); l.setsockopt(socket.SOL_SOCKET,socket.SO_REUSEADDR,1); l.bind(('127.0.0.1',port)); l.listen(50); threading.Thread(target=s.loop,args=(l,),daemon=True).start()
    def loop(s,l):
        while True:
            c,_=l.accept(); u=socket.create_connection(('127.0.0.1',8787)); s.socks+=[c,u]
            for x,y in((c,u),(u,c)): threading.Thread(target=s.pump,args=(x,y),daemon=True).start()
    def pump(s,x,y):
        try:
            while d:=x.recv(65536):
                if x not in s.dead: y.sendall(d)
        except OSError: pass
        if x not in s.dead:
            for z in(x,y):
                try: z.shutdown(2)
                except OSError: pass
    def freeze(s): s.dead|=set(s.socks)
    def cut(s):
        for z in s.socks:
            try: z.shutdown(2)
            except OSError: pass
R=Relay(8788); U='http://localhost:8788'
btn=lambda g,t:g.locator('#acts button, #pop button, #extra button',has_text=t).first
FLEET="()=>[...document.querySelectorAll('#sea .pc')].map(e=>e.className.replace(/ sel/,'')+e.style.getPropertyValue('--x')+','+e.style.getPropertyValue('--y')).sort().join()"
placed=lambda g:g.evaluate("()=>[...document.querySelectorAll('#sea .pc')].filter(e=>+e.style.getPropertyValue('--y')>=8).length")
head=lambda g:g.inner_text('#sHead')
def until(g,f,s=15):
    for _ in range(int(s*10)):
        if f(): return True
        g.wait_for_timeout(100)
    return False
with sync_playwright() as p:
    b=p.chromium.launch(args=['--window-size=1400,1400']); errs=[]
    def page(c,url=U):
        g=c.new_page(); g.on('pageerror',lambda e:errs.append(str(e))); g.goto(url); g.wait_for_timeout(1200); return g
    new=lambda **k:b.new_context(viewport={'width':1280,'height':860},**k)
    # placing a fleet for a friend game
    A,B=new(),new(); a=page(A); btn(a,'Place all for me').click(); f0=a.evaluate(FLEET); a.click('#bFriends'); a.click('#invite'); a.wait_for_timeout(1200); code=a.inner_text('#roomCode')
    ok('placed fleet comes along into a new room',a.evaluate(FLEET)==f0)
    a.reload(); a.wait_for_timeout(1500); ok('reload keeps the fleet',a.evaluate(FLEET)==f0)
    btn(a,'I’m ready').click(); a.wait_for_timeout(500); a.reload(); a.wait_for_timeout(1500); ok('reload when ready shows the fleet',a.evaluate(FLEET)==f0 and head(a)=='Fleet ready')
    a.evaluate("localStorage.clear()"); a.reload(); a.wait_for_timeout(1500); ok('also when the browser forgot it',a.evaluate(FLEET)==f0 and head(a)=='Fleet ready')
    f=page(B,f'{U}/#{code}'); btn(f,'Place all for me').click(); f1=f.evaluate(FLEET); f.reload(); f.wait_for_timeout(1500); ok('friend: reload keeps the fleet',f.evaluate(FLEET)==f1)
    got=[]; f.on('websocket',lambda w:w.on('framereceived',lambda d:got.append(d))); f.reload(); f.wait_for_timeout(1500)
    ok('the friend is never sent my fleet',got and not any('"fleet":[' in str(x) for x in got))
    btn(a,'Change my fleet').click(); a.wait_for_timeout(400); ok('changing the fleet keeps it',a.evaluate(FLEET)==f0 and a.locator('#acts button',has_text='I’m ready').count()==1); btn(a,'I’m ready').click(); a.wait_for_timeout(300)
    f1=f.evaluate(FLEET); btn(f,'I’m ready').click(); f.wait_for_timeout(1000); ok('game starts',{head(a),head(f)}=={'Your turn','Friend’s turn'},(head(a),head(f)))
    ok('second player’s fleet is where it was',f1==f.evaluate("()=>[...document.querySelectorAll('#sea .pc:not(.foe)')].map(e=>e.className+e.style.getPropertyValue('--x')+','+e.style.getPropertyValue('--y')).sort().join()"))
    # the connection dies without a word, and comes back
    t=a if head(a)=='Your turn' else f; o=f if t is a else a; R.freeze(); btn(t,'Skip turn').click()
    ok('silent loss is noticed',until(t,lambda:head(t)=='Reconnecting…' or t.locator('#acts button').count(),12),head(t)); ok('and the turn can be played',until(t,lambda:head(t)=='Your turn' and t.locator('#acts button').count(),12),head(t))
    until(o,lambda:head(o)=='Friend’s turn',35); o.wait_for_timeout(24000); btn(t,'Skip turn').click(); ok('the waiting friend reconnected too',until(o,lambda:head(o)=='Your turn',5),head(o))
    # rematch
    d=game(); g=page(new(),f"{U}/#{d['code']}-{d['keys'][0]}"); btn(g,'Play again').click(); R.cut(); g.wait_for_timeout(3500); ok('rematch: a loss before placing stays in setup',head(g).endswith('to place'),head(g))
    btn(g,'Place all for me').click(); f2=g.evaluate(FLEET); R.cut(); g.wait_for_timeout(3500); ok('rematch: a loss keeps the fleet',g.evaluate(FLEET)==f2 and head(g)=='Fleet placed',head(g))
    g.reload(); g.wait_for_timeout(1800); ok('rematch: reload keeps the fleet',g.evaluate(FLEET)==f2 and head(g)=='Fleet placed',head(g))
    btn(g,'I’m ready').click(); g.wait_for_timeout(400); g.reload(); g.wait_for_timeout(1800); ok('rematch: reload when ready',g.evaluate(FLEET)==f2 and head(g)=='Fleet ready',head(g))
    h=page(new(),f"{U}/#{d['code']}-{d['keys'][1]}"); btn(h,'Play again').click(); btn(h,'Place all for me').click(); btn(h,'I’m ready').click(); g.wait_for_timeout(1000); ok('rematch starts',{head(g),head(h)}=={'Your turn','Friend’s turn'}); R.cut(); g.wait_for_timeout(3500); ok('and survives a loss',{head(g),head(h)}=={'Your turn','Friend’s turn'},(head(g),head(h)))
    # confirmations
    L=[(0,'F',0,11),(0,'F',14,11),(1,'F',0,0),(1,'F',14,0),(0,'CR',5,6),(1,'DD',5,5),(1,'SB',9,2),(0,'A',10,9),(0,'FR',11,9),(0,'DD',9,9),(0,'TB',2,8),(0,'T',3,8)]
    st=dict(pieces=[dict(id=i,o=q[0],t=q[1],x=q[2],y=q[3],alive=True,moved=False,far=False,known=False,fly=None,beat=0) for i,q in enumerate(L)],turn=0,phase='move',q=None,winner=None,why=None,quiet=0,n=5,rules=2)
    for touch in(False,True):
        g=page(new(has_touch=touch)); n='touch' if touch else 'mouse'
        def load(c): g.evaluate("([s,c])=>{localStorage.setItem('sb-game',JSON.stringify({mode:'play',state:s,level:'easy',rec:null,log:[],last:null}));localStorage.setItem('sb-confirm',JSON.stringify(c))}",[st,c]); g.reload(); g.wait_for_timeout(900)
        def sq(x,y):
            r=g.locator('#sea').bounding_box(); X,Y=r['x']+(x+.5)*r['width']/15,r['y']+(y+.5)*r['height']/12; g.touchscreen.tap(X,Y) if touch else g.mouse.click(X,Y); g.wait_for_timeout(250)
        bomb=lambda:g.evaluate("()=>JSON.parse(localStorage.getItem('sb-game')).state.pieces[7].alive")
        load(True); sq(5,5); ok(n+': question asks first',g.locator('#pop').count()==1)
        load(True); btn(g,'Skip turn').click(); ok(n+': skipping asks first',head(g)=='Skip your turn?'); g.locator('#acts button',has_text='Cancel').click(); ok(n+': and can be cancelled',head(g)=='Your turn')
        sq(3,8); g.locator('#acts button',has_text='Fire').first.click(); ok(n+': fire button asks first',g.locator('#pop').count()==1)
        load(False); sq(5,5); ok(n+': option off, question goes straight out',g.locator('#pop').count()==0)
        load(False); sq(10,9); btn(g,'Detonate').click(); g.wait_for_timeout(300); ok(n+': bomb always asks, and outlines what it hits',bomb() and g.locator('.pc.grp').count()==3,g.locator('.pc.grp').count()); g.screenshot(path=f'/tmp/bomb_{n}.png')
        g.locator('#pop button',has_text='Cancel').click(); g.wait_for_timeout(100); ok(n+': cancel leaves no outlines',bomb() and g.locator('.pc.grp').count()==0)
        btn(g,'Detonate').click(); g.locator('#pop button',has_text='Detonate').click(); g.wait_for_timeout(2500); ok(n+': confirmed, it goes off',not bomb())
    # a computer game that ends offline
    c=new(); g=page(c); g.evaluate("""()=>{const E=Engine;for(;;){const s=E.newGame(AI.arrange(0),AI.arrange(1),0),rec=E.record(s,'cpu',{level:'easy',ai:7,model:0}),ai=[AI.create('mid'),AI.create('easy')];let prev,o,a;for(let k=0;k<2500&&s.winner===null;k++){prev=JSON.stringify({s,rec});o=E.actor(s);a=ai[o].choose(E.view(s,o));E.apply(s,a);rec.acts.push(a)}
      if(s.winner!==null&&o===0&&a.k==='ask'){const q=JSON.parse(prev);localStorage.setItem('sb-game',JSON.stringify({mode:'play',state:q.s,level:'easy',rec:q.rec,log:[],last:null}));localStorage.setItem('q',JSON.stringify(q.s.pieces[a.target]));return}}}""")
    g.reload(); g.wait_for_timeout(1000); t=g.evaluate("()=>JSON.parse(localStorage.getItem('q'))"); sent=[]; g.on('response',lambda r:r.url.endswith('/api/game') and sent.append(r.status)); g.route('**/api/game',lambda r:r.abort()); r=g.locator('#sea').bounding_box(); g.mouse.click(r['x']+(t['x']+.5)*r['width']/15,r['y']+(t['y']+.5)*r['height']/12); g.wait_for_timeout(300)
    if g.locator('#pop button').count(): g.locator('#pop button').first.click()
    until(g,lambda:head(g)=='You win!'); ok('offline: the finished game waits',not sent and g.evaluate("()=>JSON.parse(localStorage.getItem('sb-unsent')).length")==1)
    text=g.evaluate("()=>JSON.parse(localStorage.getItem('sb-unsent'))[0]"); g.unroute('**/api/game'); g.evaluate("dispatchEvent(new Event('online'))"); g.wait_for_timeout(1200); ok('online again: it is sent once',sent==[200] and g.evaluate("()=>JSON.parse(localStorage.getItem('sb-unsent')).length")==0,sent)
    g.reload(); g.wait_for_timeout(1200); ok('and not again after a reload',sent==[200])
    again=g.evaluate("async t=>(await (await fetch('api/game',{method:'POST',body:t})).json()).saved",text); ok('a second copy is accepted without an error',again is True)
    ok('no page errors',not errs,errs); b.close()
print('FAILED: '+', '.join(bad) if bad else 'all fine')
