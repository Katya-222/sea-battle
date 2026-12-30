"""The sideways phone screen: the sea fills it, swipes open the drawer, taps and drags work on the wide squares."""
import json
from playwright.sync_api import sync_playwright
U='http://localhost:8787'; errs=[]
with sync_playwright() as p:
    b=p.chromium.launch()
    def page(w,h):
        c=b.new_context(viewport={'width':w,'height':h},has_touch=True,is_mobile=True,device_scale_factor=2); g=c.new_page(); g.on('pageerror',lambda e:errs.append(str(e))); g.goto(U); g.wait_for_selector('#bFriends:not([hidden])',state='attached'); g.wait_for_timeout(400); return g
    for w,h in((844,390),(844,340),(667,331),(932,430)):
        g=page(w,h); r=g.locator('#sea').bounding_box(); print(f'{w}x{h}: sea {r["width"]:.0f}x{r["height"]:.0f} = {100*r["width"]*r["height"]/w/h:.0f}% of the screen, square {r["width"]/15:.0f}x{r["height"]/12:.0f}; scrolls:',g.evaluate('[document.documentElement.scrollWidth>innerWidth,document.documentElement.scrollHeight>innerHeight]'))
        if (w,h)!=(844,390): g.close()
        if (w,h)==(844,390): G=g
    g=G; g.screenshot(path='/tmp/l1.png'); box=lambda:g.locator('#sea').bounding_box()
    pos=lambda x,y:(box()['x']+x*box()['width']/15,box()['y']+y*box()['height']/12)
    tap=lambda x,y:(g.touchscreen.tap(*pos(x,y)),g.wait_for_timeout(70)); S=lambda:json.loads(g.evaluate("localStorage.getItem('sb-game')"))
    print('buttons on the strip:',[t for t in g.locator('aside button:visible').all_inner_texts()])
    tap(9.5,.5); [tap(x+.5,9.5) for x in range(6)]; print('destroyers placed by tapping:',sum(q['y']==9 for q in S()['setup']))
    cdp=g.context.new_cdp_session(g); T=lambda t,pts:cdp.send('Input.dispatchTouchEvent',{'type':t,'touchPoints':[{'x':x,'y':y,'id':i} for i,(x,y) in enumerate(pts)]})
    def swipe(a,z): T('touchStart',[a]); [T('touchMove',[(a[0]+(z[0]-a[0])*i/8,a[1])]) for i in range(1,9)]; T('touchEnd',[]); g.wait_for_timeout(350)
    isopen=lambda:g.evaluate("document.querySelector('aside').classList.contains('open')")
    swipe((820,150),(700,150)); print('swipe opens the drawer:',isopen()); g.screenshot(path='/tmp/l2.png'); swipe((600,200),(760,200)); print('swipe closes it:',not isopen())
    g.locator('#acts button',has_text='Place the rest').tap(); g.wait_for_timeout(300); g.screenshot(path='/tmp/l8.png'); print(g.inner_text('#sHead'),g.locator('#acts button').all_inner_texts(),g.evaluate("JSON.parse(localStorage.getItem('sb-game')).setup.filter(p=>p.y<8).length")); g.locator('#acts button',has_text='Start game').tap(); g.wait_for_timeout(1200)
    ready=lambda:[g.wait_for_timeout(200) for _ in range(60) if g.inner_text('#sHead') not in('Your turn','Ask or end turn')]
    ready(); st=S()['state']; al={(q['x'],q['y']) for q in st['pieces'] if q['alive']}
    q=next(q for y in(8,9) for q in st['pieces'] if q['alive'] and q['o']==0 and q['y']==y and q['t'] in('BB','CR','DD','FR','MS') and (q['x'],y-1) not in al)
    tap(q['x']+.5,q['y']+.5); g.screenshot(path='/tmp/l3.png'); x,y=pos(q['x']+.5,q['y']+.5); c=box()['height']/12
    T('touchStart',[(x,y)]); [T('touchMove',[(x,y-c*i/6)]) for i in range(1,7)]; g.wait_for_timeout(50); g.screenshot(path='/tmp/l4.png'); T('touchEnd',[]); g.wait_for_timeout(500); n=S()['state']['pieces'][q['id']]; print('drag moved it:',(n['x'],n['y'])==(q['x'],q['y']-1))
    # a question on both halves of the board: the sheet must not cover the asked piece
    ready(); s=S(); s['state']['turn']=0; s['state']['phase']='move'; ps=s['state']['pieces']
    foes=[q for q in ps if q['o']==1 and q['alive']]; mine=[q for q in ps if q['o']==0 and q['t'] in('CR','DD') and q['alive']]
    for (px,py),f,m in zip(((13,6),(2,6)),foes,mine): f['x'],f['y']=px,py; m['x'],m['y']=px,py+1
    g.evaluate("s=>localStorage.setItem('sb-game',s)",json.dumps(s)); g.reload(); g.wait_for_timeout(700)
    g.evaluate("localStorage.setItem('sb-confirm','true')")
    for px,n in((13,'l5'),(2,'l6')):
        tap(px+.5,6.5); g.wait_for_timeout(150); a=g.locator('#pop').bounding_box(); X=pos(px+.5,6.5)[0]; print('question at column',px,'covered:',a['x']<X<a['x']+a['width']); g.screenshot(path=f'/tmp/{n}.png'); g.locator('#pop button',has_text='Cancel').tap()
    g.evaluate("localStorage.removeItem('sb-confirm')"); n0=S()['state']['n']; k=len(S()['rec']['acts']); tap(13.5,6.5); print('only one ship can ask: no box:',g.locator('#pop').count()==0); g.wait_for_timeout(2500); print('question was asked:',any(a['k']=='ask' for a in S()['rec']['acts'][k:]))
    g.set_viewport_size({'width':390,'height':760}); g.wait_for_timeout(500); g.screenshot(path='/tmp/l7.png'); print('turned upright:',g.locator('body > header').count()==1,g.evaluate('[document.documentElement.scrollWidth,document.documentElement.scrollHeight]')); g.set_viewport_size({'width':844,'height':390}); g.wait_for_timeout(400); print('and back:',g.locator('#drawer header').count()==1)
    print('errors',errs)
