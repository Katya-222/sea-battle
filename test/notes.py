"""Notes about enemy pieces: long press, right-click, keyboard, saving, files, friend games. Needs the local server."""
import json
from playwright.sync_api import sync_playwright
U='http://localhost:8787'; bad=[]
def ok(n,g,m=''): print('ok  ' if g else 'FAIL',n,m if not g else ''); g or bad.append(n)
L=[(0,'F',0,11),(0,'F',14,11),(1,'F',0,0),(1,'F',14,0),(0,'FR',5,6),(1,'CR',5,5),(0,'BB',9,8),(1,'DD',9,3),(0,'CR',2,8),(1,'SB',12,1)]
st=dict(pieces=[dict(id=i,o=p[0],t=p[1],x=p[2],y=p[3],alive=True,moved=False,far=False,known=i==7,fly=None,beat=0) for i,p in enumerate(L)],turn=0,phase='move',q=None,winner=None,why=None,quiet=0,n=5,rules=2)
btn=lambda g,t:g.locator('#acts button, #extra button',has_text=t).first; head=lambda g:g.inner_text('#sHead'); saved=lambda g:g.evaluate("()=>JSON.parse(localStorage.getItem('sb-game')).notes")
with sync_playwright() as p:
    b=p.chromium.launch(); errs=[]
    def page(w=1440,h=920,t=False,url=U,lang='en'):
        c=b.new_context(viewport={'width':w,'height':h},screen={'width':w,'height':h},has_touch=t,is_mobile=t,accept_downloads=True); c.add_init_script("localStorage.getItem('sb-lang')||localStorage.setItem('sb-lang',JSON.stringify('%s'));localStorage.setItem('sb-started','true')"%lang); g=c.new_page(); g.on('pageerror',lambda e:errs.append(str(e))); g.goto(url); g.wait_for_timeout(900); return g
    def at(g,x,y):
        r=g.locator('#sea').bounding_box()
        if g.evaluate("document.documentElement.classList.contains('rot')"): return r['x']+r['width']-(y+.5)*r['height' if 0 else 'width']/12, r['y']+(x+.5)*r['height']/15
        return r['x']+(x+.5)*r['width']/15, r['y']+(y+.5)*r['height']/12
    def load(g,notes): g.evaluate("([s,n])=>localStorage.setItem('sb-game',JSON.stringify({mode:'play',state:s,level:'easy',rec:null,log:[],last:null,notes:n}))",[st,notes]); g.reload(); g.wait_for_timeout(900)
    def hold(g,x,y,ms=750): g.mouse.move(*at(g,x,y)); g.mouse.down(); g.wait_for_timeout(ms); g.mouse.up(); g.wait_for_timeout(200)
    opened=lambda g:g.evaluate("document.getElementById('memo').open"); marks=lambda g:g.locator('.pc.noted').count()
    g=page(); ok('tick box, off at first',g.locator('#notes').count()==1 and not g.locator('#notes').is_checked()); ok('no scroll bar at 920',g.evaluate('document.documentElement.scrollHeight')<=920,g.evaluate('document.documentElement.scrollHeight')); g.screenshot(path='/tmp/n_setup.png')
    g.locator('#notes').check(); g.reload(); g.wait_for_timeout(800); ok('remembered',g.locator('#notes').is_checked()); btn(g,'Place all for me').click(); btn(g,'Start game').click(); g.wait_for_timeout(400); ok('told at the start','Notes are on' in g.inner_text('#log')); s=g.evaluate("()=>JSON.parse(localStorage.getItem('sb-game'))"); ok('on in the game, not in the record',s['notes']=={} and 'notes' not in s['rec'])
    # off: nothing happens
    load(g,None); g.mouse.click(*at(g,9,3),button='right'); g.wait_for_timeout(200); hold(g,0,0); ok('without the tick box nothing opens',not opened(g))
    # mouse
    load(g,{}); g.mouse.click(*at(g,0,0),button='right'); g.wait_for_timeout(250); ok('right-click opens',opened(g) and g.inner_text('#memoOn')=='Hidden piece'); ok('ready to type',g.evaluate("document.activeElement.id")=='memoText'); g.keyboard.type('Never moved, '); g.locator('#memoKinds button').nth(7).click(); g.screenshot(path='/tmp/n_open.png'); ok('picture adds its name',g.input_value('#memoText').endswith('Fort'),g.input_value('#memoText')); g.keyboard.press('Escape'); g.wait_for_timeout(200)
    ok('saved and marked',marks(g)==1 and saved(g)['2']['t']=='Never moved, Fort',saved(g)); g.mouse.move(*at(g,0,0)); g.wait_for_timeout(200); ok('pointing shows it',g.locator('#tip').count()==1 and 'Fort' in g.inner_text('#tip')); g.screenshot(path='/tmp/n_tip.png'); g.mouse.move(*at(g,7,7)); g.wait_for_timeout(100); ok('and hides it',g.locator('#tip').count()==0)
    hold(g,9,3); ok('long click opens, known ship named',opened(g) and g.inner_text('#memoOn').strip()=='Destroyer',g.inner_text('#memoOn')); g.click('#memoDone'); g.wait_for_timeout(150); ok('empty note leaves nothing',marks(g)==1)
    hold(g,2,8); ok('not on my own ships',not opened(g)); hold(g,7,7); ok('not on water',not opened(g)); hold(g,5,5); ok('long click on a target opens the note instead of asking',opened(g) and head(g)=='Your turn',head(g)); g.click('#memoDone'); g.wait_for_timeout(150)
    g.reload(); g.wait_for_timeout(800); ok('still there after a reload',marks(g)==1); g.mouse.click(*at(g,0,0),button='right'); g.wait_for_timeout(200); ok('text is back',g.input_value('#memoText')=='Never moved, Fort'); g.click('#memoDrop'); g.wait_for_timeout(200); ok('delete',marks(g)==0 and saved(g)=={} and not opened(g))
    g.focus('#sea'); g.keyboard.press('ArrowUp'); [g.keyboard.press('ArrowLeft') for _ in range(2)]; [g.keyboard.press('ArrowUp') for _ in range(3)]; g.keyboard.press('n'); g.wait_for_timeout(200); ok('N key',opened(g)); g.keyboard.press('Escape'); g.wait_for_timeout(150)
    # the game goes on while typing; short click still asks
    g.mouse.click(*at(g,2,8)); g.wait_for_timeout(120); g.mouse.click(*at(g,2,7)); g.wait_for_timeout(150)
    if g.locator('#acts button',has_text='End turn').count(): btn(g,'End turn').click()
    g.mouse.click(*at(g,0,0),button='right'); g.wait_for_timeout(150); g.keyboard.type('half a '); g.wait_for_timeout(5000); g.keyboard.type('thought'); ok('typing survives the computer’s move',g.input_value('#memoText')=='half a thought' and saved(g)['2']['t']=='half a thought'); g.keyboard.press('Escape'); g.wait_for_timeout(300)
    load(g,{'5':{'t':'weak?','n':5}}); g.mouse.click(*at(g,5,5)); g.wait_for_timeout(4500); ok('a short click still asks','Your turn' not in head(g) or len(g.inner_text('#log'))>10,head(g))
    # touch, all ways to hold the phone
    for w,h in((844,390),(390,844)):
        g=page(w,h,True); load(g,{}); g.evaluate("document.getElementById('bPlay').click()"); g.wait_for_timeout(500); x,y=at(g,0,0); cd=g.context.new_cdp_session(g); cd.send('Input.dispatchTouchEvent',{'type':'touchStart','touchPoints':[{'x':x,'y':y}]}); g.wait_for_timeout(650); cd.send('Input.dispatchTouchEvent',{'type':'touchEnd','touchPoints':[]}); g.wait_for_timeout(350); ok(f'{w}x{h}: long press opens and stays',opened(g)); ok('keyboard stays away until wanted',g.evaluate("document.activeElement.id")!='memoText')
        g.screenshot(path=f'/tmp/n_{w}.png'); r=g.locator('#memo').bounding_box(); ok('fits on the screen',r['x']>=0 and r['y']>=0 and r['x']+r['width']<=w and r['y']+r['height']<=h,r); g.locator('#memoKinds button').nth(10).tap(); g.locator('#memoDone').tap(); g.wait_for_timeout(250); ok('written with one tap',marks(g)==1 and saved(g)['2']['t']=='Mine' and not opened(g))
        x,y=at(g,9,3); cd.send('Input.dispatchTouchEvent',{'type':'touchStart','touchPoints':[{'x':x,'y':y}]}); cd.send('Input.dispatchTouchEvent',{'type':'touchMove','touchPoints':[{'x':x+25,'y':y+10}]}); g.wait_for_timeout(650); cd.send('Input.dispatchTouchEvent',{'type':'touchEnd','touchPoints':[]}); ok('a swipe opens nothing',not opened(g))
    # friends
    a=page(); a.click('#bFriends'); a.click('#invite'); a.wait_for_timeout(900); code=a.inner_text('#roomCode'); got=[]
    c=b.new_context(viewport={'width':1440,'height':920}); f=c.new_page(); f.on('pageerror',lambda e:errs.append(str(e))); f.on('websocket',lambda w:w.on('framereceived',lambda d:got.append(str(d)))); f.goto(f'{U}/#{code}'); f.wait_for_timeout(1000)
    ok('only the host can tick',a.locator('#notes').is_enabled() and f.locator('#notes').is_disabled()); btn(f,'Place all for me').click(); btn(f,'I’m ready').click(); f.wait_for_timeout(300); a.locator('#notes').check(); f.wait_for_timeout(400); ok('friend agrees again',f.locator('#notes').is_checked() and 'tick boxes' in f.inner_text('#sText'),f.inner_text('#sText'))
    for g in(a,f): btn(g,'Place all for me').click() if g is a else None; btn(g,'I’m ready').click(); g.wait_for_timeout(400)
    ok('both told','Notes are on' in a.inner_text('#log') and 'Notes are on' in f.inner_text('#log'))
    def write(g,x,y,t): g.mouse.click(*at(g,x,y),button='right'); g.wait_for_timeout(150); g.keyboard.type(t); g.keyboard.press('Escape'); g.wait_for_timeout(500)
    write(a,0,0,'SECRET-A'); write(f,1,0,'mine-F'); ok('each sees only their own',marks(a)==1 and marks(f)==1); a.reload(); f.reload(); a.wait_for_timeout(1000); f.wait_for_timeout(1000); ok('kept on the server',marks(a)==1 and marks(f)==1); a.mouse.move(*at(a,0,0)); a.wait_for_timeout(200); ok('right text on the right piece',a.locator('#tip').count()==1 and a.inner_text('#tip')=='SECRET-A')
    ok('never sent to the friend',not any('SECRET-A' in m for m in got) and any('mine-F' in m for m in got))
    a.evaluate("document.getElementById('room').open=true"); a.wait_for_timeout(150); link=a.evaluate("()=>JSON.parse(localStorage.getItem('sb-keys'))"); d2=page(url=f'{U}/#{code}-{link[code]}'); ok('on another device through the return link',marks(d2)==1); write(d2,2,0,'from-D2'); ok('and back at once',marks(a)==2)
    # offline
    a.context.set_offline(True); a.evaluate("()=>{}"); write(a,3,0,'offline'); a.wait_for_timeout(1200); a.context.set_offline(False); a.wait_for_timeout(2500); a.reload(); a.wait_for_timeout(1000); ok('written while the line was bad',marks(a)==3,marks(a))
    # files
    with a.expect_download() as d: a.evaluate("document.getElementById('room').open=true"); a.click('text=Save game to a file')
    d.value.save_as('/tmp/n.seabattle'); ok('not readable in the file','SECRET' not in open('/tmp/n.seabattle').read())
    g=page(); g.locator('#notes').check(); btn(g,'Place all for me').click(); btn(g,'Start game').click(); g.wait_for_timeout(2500); write(g,4,0,'in a file'); g.evaluate("document.getElementById('room').open=true")
    with g.expect_download() as d: g.click('text=Save game to a file')
    d.value.save_as('/tmp/n2.seabattle'); g=page(); g.set_input_files('#file','/tmp/n2.seabattle'); g.wait_for_timeout(900); g.click('#with button[data-with=computer]'); g.wait_for_timeout(1200); ok('back from a file',marks(g)==1 and [v['t'] for v in saved(g).values()]==['in a file'],saved(g))
    for l in('ru','uk'):
        g=page(lang=l); g.screenshot(path=f'/tmp/n_{l}.png'); load(g,{}); g.mouse.click(*at(g,9,3),button='right'); g.wait_for_timeout(200); g.screenshot(path=f'/tmp/n_{l}2.png')
    ok('no page errors',not errs,errs); b.close()
print('FAILED: '+', '.join(bad) if bad else 'all fine')
