"""Plays and photographs the game on phone, sideways phone, tablet and PC screens. Needs the local server."""
import json
from playwright.sync_api import sync_playwright
U='http://localhost:8787'; errs=[]
with sync_playwright() as p:
    b=p.chromium.launch()
    def page(w,h,touch=True,**k):
        c=b.new_context(viewport={'width':w,'height':h},has_touch=touch,is_mobile=touch,device_scale_factor=2 if touch else 1,**k); g=c.new_page(); g.on('pageerror',lambda e:errs.append(str(e))); c.add_init_script("localStorage.setItem('sb-started','true');localStorage.setItem('sb-upright','true')") if touch else None; g.goto(U); g.locator('#bPlay').tap() if touch and g.locator('#bPlay').is_visible() else None; g.wait_for_selector('#bFriends:not([hidden])',state='attached'); return g
    g=page(390,760); box=lambda:g.locator('#sea').bounding_box()
    def pos(x,y): r=box(); return r['x']+x*r['width']/15,r['y']+y*r['height']/12
    tap=lambda x,y:(g.touchscreen.tap(*pos(x,y)),g.wait_for_timeout(60))
    S=lambda:json.loads(g.evaluate("localStorage.getItem('sb-game')"))
    g.screenshot(path='/tmp/m1.png')
    tap(2.5,1.5); [tap(x+.5,10.5) for x in range(6)]; print('six cruisers placed by tapping:',sum(q['y']==10 for q in S()['setup']))
    g.locator('#acts button',has_text='Place the rest').tap(); g.locator('#acts button',has_text='Start game').tap(); g.wait_for_timeout(1500)
    while g.inner_text('#sHead')!='Your turn': g.wait_for_timeout(200)
    print('page fits:',g.evaluate('[document.documentElement.scrollWidth,document.documentElement.scrollHeight,innerHeight]'))
    # sloppy tap: choose a front ship with free water ahead, tap near the marked square, not on it
    st=S()['state']; al={(q['x'],q['y']) for q in st['pieces'] if q['alive']}
    q=next(q for y in(8,9) for q in st['pieces'] if q['alive'] and q['o']==0 and q['y']==y and q['t'] in('BB','CR','DD','FR','MS') and (q['x'],y-1) not in al)
    tap(q['x']+.5,q['y']+.5); g.screenshot(path='/tmp/m2.png'); tap(q['x']+.6,q['y']-.95-.15); g.wait_for_timeout(500)
    print('sloppy tap moved it:',(lambda n:(n['x'],n['y'])==(q['x'],q['y']-1))(S()['state']['pieces'][q['id']]))
    while g.inner_text('#sHead') not in('Your turn','Ask or end turn'): g.wait_for_timeout(200)
    g.locator('#bZoom').tap(); g.wait_for_timeout(500); g.screenshot(path='/tmp/m3.png'); print('zoomed square:',round(box()['width']/15),'px; page width',g.evaluate('document.documentElement.scrollWidth'))
    # one-finger pan on water, then drag of a piece, through real touch events
    cdp=g.context.new_cdp_session(g); T=lambda t,pts:cdp.send('Input.dispatchTouchEvent',{'type':t,'touchPoints':[{'x':x,'y':y,'id':i} for i,(x,y) in enumerate(pts)]})
    a=g.evaluate("document.getElementById('view').scrollLeft"); T('touchStart',[(200,200)]); [T('touchMove',[(200+i*12,200)]) for i in range(1,8)]; T('touchEnd',[]); print('pan moved:',a,'->',g.evaluate("document.getElementById('view').scrollLeft"))
    T('touchStart',[(150,300),(250,300)]); [T('touchMove',[(150+i*4,300),(250-i*4,300)]) for i in range(1,11)]; T('touchEnd',[]); print('pinched to:',round(box()['width']/15),'px')
    g.locator('#bZoom').tap() if g.inner_text('#bZoom')=='Whole board' else None; g.wait_for_timeout(300)
    while g.inner_text('#sHead') not in('Your turn','Ask or end turn'): g.wait_for_timeout(200)
    if g.inner_text('#sHead')=='Your turn':
        st=S()['state']; al={(q['x'],q['y']) for q in st['pieces'] if q['alive']}
        q=next(q for y in(7,8,9) for q in st['pieces'] if q['alive'] and q['o']==0 and q['y']==y and q['t'] in('BB','CR','DD','FR','MS') and (q['x'],y-1) not in al)
        x,y=pos(q['x']+.5,q['y']+.5); c=box()['width']/15; T('touchStart',[(x,y)]); [T('touchMove',[(x+1,y-c*i/6)]) for i in range(1,7)]; g.wait_for_timeout(50); g.screenshot(path='/tmp/m4.png'); T('touchEnd',[]); g.wait_for_timeout(500)
        n=S()['state']['pieces'][q['id']]; print('drag moved it:',(n['x'],n['y'])==(q['x'],q['y']-1))
    g.locator('#bRules').tap(); g.wait_for_timeout(200); g.screenshot(path='/tmp/m5.png'); g.locator('#bClose').tap(); g.locator('#bFriends').tap(); g.wait_for_timeout(400); g.screenshot(path='/tmp/m6.png')
    s=json.dumps(S())
    for n,w,h,t in(('land',844,390,1),('small',360,640,1),('tab',820,1180,1),('pc',1440,900,0)):
        g=page(w,h,bool(t)); g.evaluate("s=>localStorage.setItem('sb-game',s)",s); g.reload(); g.wait_for_timeout(700); g.screenshot(path=f'/tmp/{n}.png'); print(n,g.evaluate('[document.documentElement.scrollWidth,innerWidth,document.documentElement.scrollHeight,innerHeight]'))
    print('errors',errs)
