"""Saves games to files and opens them again in every way, on the local server."""
import json,time
from playwright.sync_api import sync_playwright
U='http://localhost:8787'; src=open(__file__.replace('files','online')).read(); H=src[src.index('HOOK="""')+8:]; H=H[:H.index('"""')]; errs=[]
with sync_playwright() as p:
    b=p.chromium.launch()
    def person(w=1280,h=860,**k):
        c=b.new_context(viewport={'width':w,'height':h},accept_downloads=True,**k); c.add_init_script(H); g=c.new_page(); g.on('pageerror',lambda e:errs.append(str(e))); return g
    head=lambda g:g.inner_text('#sHead')
    board=lambda g:g.evaluate("(()=>{const v=window.__v;return JSON.stringify([v.phase,v.actor,v.n,v.q,v.pieces])})()")
    A,B=person(),person(); A.goto(U); A.click('#bFriends'); A.click('#invite'); A.wait_for_selector('#roomCode'); code=A.inner_text('#roomCode'); B.goto(U+'/#'+code); B.wait_for_timeout(700)
    for g in(A,B): g.click('text=Place all for me'); g.click('button:has-text("I’m ready")'); g.wait_for_timeout(300)
    STEP="""async max=>{window.H??=AI.create('mid');for(let i=0;i<max;i++){const v=window.__v;if(v.actor!==0||v.winner!==null)return;const a=v.phase==='answer'?{k:'answer',n:1}:H.choose(structuredClone(v));const o=window.__v;__ws.send(JSON.stringify({t:'act',a}));while(window.__v===o)await new Promise(r=>setTimeout(r,1))}}"""
    def play(a,b,n):
        t=time.time()
        while a.evaluate('__v.n')<n and time.time()-t<60: a.evaluate(STEP,30); b.evaluate(STEP,30); a.wait_for_timeout(5)
        a.reload(); b.reload(); a.wait_for_timeout(900)
    play(A,B,90); print('played to turn',A.evaluate('__v.n'),'log lines after reload:',A.locator('#log li').count())
    def export(g,path):
        if not g.evaluate("document.getElementById('room').open"): g.click('#roomName')
        with g.expect_download() as d: g.click('text=Save game to a file')
        d.value.save_as(path); return d.value.suggested_filename
    print('file:',export(B,'/tmp/b.seabattle')); t=open('/tmp/b.seabattle').read(); f=json.loads(t); print('readable part:',{k:v for k,v in f.items() if k!='data'},'size',len(t)); print('leaks:',[w for w in('"BB"','init','acts','token') if w in t])
    mine,his=board(B),board(A)
    def open_(g,path): g.set_input_files('#file',path); g.wait_for_timeout(900)
    # changed file
    x=json.loads(t); x['turn']=5; open('/tmp/x.seabattle','w').write(json.dumps(x)); open_(B,'/tmp/x.seabattle'); print('changed file:',B.inner_text('#loadNote')); B.click('#bLoadClose')
    # look: the preview must not show the friend's hidden pieces
    raw=B.evaluate("async f=>await(await fetch('api/file/look',{method:'POST',body:JSON.stringify({file:f,turn:40})})).json()",t); print('preview turn',raw['turn'],'hidden types shown:',sum(1 for q in raw['view']['pieces'] if q['o']==1 and q['t'] and not q['known']))
    open_(B,'/tmp/b.seabattle'); B.evaluate("()=>{const t=document.getElementById('turn');t.value=30;t.dispatchEvent(new Event('input'))}"); B.wait_for_timeout(600); print(B.inner_text('#turnText')); B.screenshot(path='/tmp/f1.png')
    # new friend while the original runs: needs consent
    B.click('text=Play a friend with an invite link'); B.wait_for_timeout(600); print('someone new:',B.inner_text('#loadNote')[:60]); B.click('#bLoadClose'); A.wait_for_timeout(300); A.screenshot(path='/tmp/f2.png'); print('A is asked:',A.locator('text=Allow it').count()==1)
    # same friend: exact copy, both recognised
    open_(B,'/tmp/b.seabattle'); B.click('text=Continue with the same friend'); B.wait_for_timeout(900); c2=B.url[-5:]; print('SAME  exact for B:',board(B)==mine)
    C=person(); C.goto(U+'/#'+c2); C.wait_for_timeout(700); print('      stranger refused:',C.inner_text('#friendNote'))
    A.goto('about:blank'); A.goto(U+'/#'+c2); A.wait_for_timeout(900); print('      exact for A:',board(A)==his)
    # A agrees, then B opens it with someone new from turn 30
    A.goto('about:blank'); A.goto(U+'/#'+code); A.wait_for_timeout(900); 
    if A.locator('text=Allow it').count()==0: A.click('#roomName')
    A.click('text=Allow it'); A.wait_for_timeout(400)
    open_(B,'/tmp/b.seabattle'); B.evaluate("()=>{const t=document.getElementById('turn');t.value=30;t.dispatchEvent(new Event('input'))}"); B.wait_for_timeout(600); B.click('text=Play a friend with an invite link'); B.wait_for_timeout(900); c3=B.url[-5:]; print('NEW   turn',B.evaluate('__v.n'),head(B),'|',B.inner_text('#roomBody')[-60:].replace(chr(10),' '))
    C.goto('about:blank'); C.goto(U+'/#'+c3); C.wait_for_timeout(900); print('      newcomer plays the other side:',C.evaluate('__v.n'),C.evaluate("__v.pieces.filter(p=>p.o===0&&p.alive).every(p=>p.t)")); play(B,C,45); print('      went on to turn',B.evaluate('__v.n'))
    print('re-saved copy:',export(B,'/tmp/c.seabattle')); r=B.evaluate("async f=>await(await fetch('api/file/look',{method:'POST',body:JSON.stringify({file:f})})).json()",open('/tmp/c.seabattle').read()); print('      identical:',json.dumps(r['view']['pieces'],sort_keys=True)==json.dumps(B.evaluate('__v.pieces'),sort_keys=True))
    # against the computer, then that game back to a friend
    B.click('#bNew'); B.wait_for_timeout(400); open_(B,'/tmp/b.seabattle'); B.click('#with >> text=Play the computer'); B.wait_for_timeout(2500); L=json.loads(B.evaluate("localStorage.getItem('sb-game')")); print('COMPUTER turn',L['state']['n'],head(B),'acts',len(L['rec']['acts']))
    while head(B) not in('Your turn','Ask or end turn','“Who are you?”'): B.wait_for_timeout(200)
    print('      save:',export(B,'/tmp/d.seabattle')); L=json.loads(B.evaluate("localStorage.getItem('sb-game')")); open_(B,'/tmp/d.seabattle'); print('      same friend offered:',B.locator('#withSame').is_visible()); B.click('text=Play a friend with an invite link'); B.wait_for_timeout(900)
    print('      computer game to friend, same position:',[(q['id'],q['x'],q['y'],q['alive']) for q in L['state']['pieces']]==[(q['id'],q['x'],q['y'],q['alive']) for q in B.evaluate('__v.pieces')])
    M=person(390,760,has_touch=True,is_mobile=True,device_scale_factor=2); M.goto(U); M.wait_for_timeout(600); open_(M,'/tmp/b.seabattle'); M.screenshot(path='/tmp/f3.png'); print('phone width ok:',M.evaluate('document.documentElement.scrollWidth'))
    print('errors',errs)
