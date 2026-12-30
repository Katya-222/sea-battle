"""Two browsers play a whole game against each other on the local server (npm run dev first)."""
import json,time,sys
from playwright.sync_api import sync_playwright
U='http://localhost:8787'
HOOK="""(()=>{const W=WebSocket;window.__leak=0;window.WebSocket=class extends W{constructor(...a){super(...a);window.__ws=this;this.addEventListener('message',e=>{const m=JSON.parse(e.data);if(m.view){window.__v=m.view;if(m.view.winner===null&&m.view.pieces.some(p=>p.o===1&&p.t&&!p.known))window.__leak++;if(m.view.q&&'id' in m.view.q)window.__leak++}if(m.ev)for(const e of m.ev)if(e.e==='question'&&Object.keys(e).some(k=>!['e','o','x','y'].includes(k)))window.__leak++})}};
const o=setTimeout;window.SPEED=1;window.setTimeout=(f,ms,...a)=>o(f,(ms||0)*window.SPEED,...a)})()"""
with sync_playwright() as p:
    b=p.chromium.launch(); errs=[]
    def person(w=1280,h=800):
        c=b.new_context(viewport={'width':w,'height':h}); c.add_init_script(HOOK); g=c.new_page(); g.on('pageerror',lambda e:errs.append(str(e))); g.on('console',lambda m:m.type=='error' and 'ERR_' not in m.text and 'Failed to load' not in m.text and errs.append(m.text)); return g
    A,B,C=person(),person(),person()
    head=lambda g:g.inner_text('#sHead')
    A.goto(U); A.wait_for_selector('#invite'); A.screenshot(path='/tmp/o1.png'); A.click('#invite'); A.wait_for_selector('#roomCode'); code=A.inner_text('#roomCode'); A.wait_for_timeout(400); print('room',code,A.inner_text('#friendState')); A.screenshot(path='/tmp/o2.png')
    B.goto(U+'/#'+code); B.wait_for_selector('#friendState'); B.wait_for_timeout(500); print('A sees:',A.inner_text('#friendState'),'| B sees:',B.inner_text('#friendState'))
    C.goto(U); C.wait_for_selector('#code'); C.fill('#code',code.lower()); C.click('text=Join'); C.wait_for_timeout(600); print('third:',head(C),C.inner_text('#sText'))
    C.click('text=OK'); C.fill('#code','ZZZZZ'); C.click('text=Join'); C.wait_for_timeout(600); print('wrong code:',C.inner_text('#sText'))
    def ready(g): g.click('text=Place all for me'); g.click('button:has-text("I’m ready")')
    ready(A); A.wait_for_timeout(300); print('A:',head(A),A.inner_text('#sText')); print('B:',B.inner_text('#friendState')); ready(B); A.wait_for_timeout(500)
    print(head(A),'/',head(B)); A.screenshot(path='/tmp/o3.png')
    def click(g,x,y):
        r=g.locator('#sea').bounding_box(); c=r['width']/15; g.mouse.click(r['x']+(x+.5)*c,r['y']+(y+.5)*c)
    def step(g):
        h=head(g)
        if g.locator('#pop').count():
            if 'Who' in h: g.locator('#pop button').first.click(timeout=800); return 'answer'
            g.locator('#pop button').first.click(timeout=800); return 'ask'
        if h not in('Your turn','Ask or end turn') or not g.locator('#acts button').count(): return
        a=g.evaluate("(()=>{const v=window.__v;if(v.actor!==0||v.phase==='answer')return null;window.H??=AI.create('hard');const a=H.choose(structuredClone(v));return {a,p:v.pieces.map(p=>[p.x,p.y])}})()")
        if not a: return
        a,P=a['a'],a['p']
        if a['k']=='move': click(g,*P[a['id']]); click(g,a['x'],a['y'])
        elif a['k']=='ask': click(g,*P[a['target']])
        elif a['k']=='end': g.locator('#acts button',has_text='turn').last.click(timeout=800)
        elif a['k']=='fire': click(g,*P[a['id']]); g.locator('#acts button',has_text=['up','right','down','left'][a['dir']]).click(timeout=800)
        elif a['k']=='bomb': click(g,*P[a['id']]); g.click('text=Detonate',timeout=800)
        return a['k']
    n=0; t0=time.time(); shot=0
    for g in(A,B): g.evaluate('SPEED=.02')
    while time.time()-t0<float(sys.argv[1] if len(sys.argv)>1 else 240) and A.evaluate("window.__v.winner")is None:
        for g in(A,B):
            try: r=step(g)
            except Exception: r=None
            if r: n+=1
            if r=='answer' and not shot: shot=1
        if n>=60 and shot<2:
            shot=2; B.reload(); B.wait_for_timeout(700); B.evaluate('SPEED=.02'); print('after reload B:',head(B)); 
            if B.evaluate("JSON.stringify(window.__v.pieces.filter(p=>p.alive).map(p=>[14-p.x,11-p.y,1-p.o]).sort())")!=A.evaluate("JSON.stringify(window.__v.pieces.filter(p=>p.alive).map(p=>[p.x,p.y,p.o]).sort())"): print('BOARDS DIFFER')
            A.screenshot(path='/tmp/o4.png')
        A.wait_for_timeout(8)
    A.wait_for_timeout(1500); print('end:',head(A),'/',head(B),'steps',n,'leaks',A.evaluate('__leak'),B.evaluate('__leak'))
    if A.locator('text=Play again').count():
        A.click('text=Play again'); A.wait_for_timeout(200); ready(A); A.wait_for_timeout(300); B.click('text=Play again'); B.wait_for_timeout(200); print('B before rematch:',B.inner_text('#friendState')); ready(B); B.wait_for_timeout(500); print('rematch:',head(A),'/',head(B))
    A.click('#bNew'); A.click('#bNew'); A.wait_for_timeout(400); print('A left; B:',head(B),B.inner_text('#friendState'))
    print('errors',errs[:4])
