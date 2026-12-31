"""An upright phone (or one with rotation locked): the game is drawn turned, and taps, drags and swipes still land right."""
import json
from playwright.sync_api import sync_playwright
U='http://localhost:8787'; errs=[]
with sync_playwright() as p:
    b=p.chromium.launch()
    for ios in(True,False):
        c=b.new_context(viewport={'width':390,'height':760},has_touch=True,is_mobile=True,device_scale_factor=2)
        c.add_init_script("Object.defineProperty(Document.prototype,'fullscreenEnabled',{get:()=>false})" if ios else "window.__c=[];Element.prototype.requestFullscreen=async o=>{__c.push('full')};ScreenOrientation.prototype.lock=async o=>{__c.push(o)}")
        g=c.new_page(); g.on('pageerror',lambda e:errs.append(str(e))); g.goto(U); g.wait_for_timeout(700)
        if ios: g.screenshot(path='/tmp/r0.png')
        g.locator('#bPlay').tap(); g.wait_for_timeout(200); print('iPhone' if ios else 'Android','classes:',g.evaluate('document.documentElement.className'),'' if ios else g.evaluate('__c'))
        if not ios: break
        def r(): q=g.locator('#sea').bounding_box(); return q
        def pos(x,y): q=r(); return q['x']+q['width']-y*q['width']/12, q['y']+x*q['height']/15
        q=r(); print('sea covers',round(100*q['width']*q['height']/390/760),'% of the upright screen'); tap=lambda x,y:(g.touchscreen.tap(*pos(x,y)),g.wait_for_timeout(70)); S=lambda:json.loads(g.evaluate("localStorage.getItem('sb-game')"))
        tap(9.5,1.5); [tap(x+.5,9.5) for x in range(6)]; print('destroyers placed by tapping:',sorted((q['x'],q['y']) for q in S()['setup'] if q['y']>7)==[(x,9) for x in range(6)])
        cdp=c.new_cdp_session(g); T=lambda t,pts:cdp.send('Input.dispatchTouchEvent',{'type':t,'touchPoints':[{'x':x,'y':y,'id':0} for x,y in pts]})
        def drag(a,z,shot=None): T('touchStart',[a]); [T('touchMove',[(a[0]+(z[0]-a[0])*i/8,a[1]+(z[1]-a[1])*i/8)]) for i in range(1,9)]; g.wait_for_timeout(50); g.screenshot(path=shot) if shot else None; T('touchEnd',[]); g.wait_for_timeout(350)
        print('top row empty while placing:',all(q['y']>0 for q in S()['setup'])); drag(pos(1.5,1.5),pos(7.5,8.5),'/tmp/r5.png'); print('cruiser/battleship dragged from tray:',[q['t'] for q in S()['setup'] if (q['x'],q['y'])==(7,8)])
        g.evaluate("s=>localStorage.setItem('sb-game',s)",json.dumps({**S(),'setup':[{**q,'y':q['y']-1} if q['y']<8 else q for q in S()['setup']]})); g.reload(); g.wait_for_timeout(600); print('old half-placed setup moves down:',min(q['y'] for q in S()['setup']),len({(q['x'],q['y']) for q in S()['setup']}))
        o=lambda:g.evaluate("document.querySelector('aside').classList.contains('open')")
        drag((250,735),(250,600)); print('swipe opens the drawer:',o()); g.screenshot(path='/tmp/r1.png')
        d=g.evaluate("document.getElementById('drawer').scrollTop"); drag((120,600),(260,600)); print('drawer scrolls by finger:',d,'->',g.evaluate("document.getElementById('drawer').scrollTop"),'| still open:',o())
        drag((250,560),(250,720)); print('swipe closes it:',not o())
        g.locator('#acts button',has_text='Place the rest').tap(); g.locator('#acts button',has_text='Start game').tap(); g.wait_for_timeout(1200)
        for _ in range(60):
            if g.inner_text('#sHead') in('Your turn','Ask or end turn'): break
            g.wait_for_timeout(200)
        st=S()['state']; al={(q['x'],q['y']) for q in st['pieces'] if q['alive']}
        q=next(q for y in(8,9) for q in st['pieces'] if q['alive'] and q['o']==0 and q['y']==y and q['t'] in('BB','CR','DD','FR','MS') and (q['x'],y-1) not in al)
        drag(pos(q['x']+.5,q['y']+.5),pos(q['x']+.5,q['y']-.5),'/tmp/r2.png'); n=S()['state']['pieces'][q['id']]; print('drag moved it one square ahead:',(n['x'],n['y'])==(q['x'],q['y']-1))
        g.locator('#bMore').tap(); g.wait_for_timeout(300); g.locator('#bRules').tap(); g.wait_for_timeout(300); g.screenshot(path='/tmp/r3.png'); a=g.locator('#rules').bounding_box(); print('rules box inside the screen:',a['x']>=0 and a['y']>=0 and a['x']+a['width']<=390 and a['y']+a['height']<=760)
        sc=lambda:g.evaluate("Math.max(...[...document.querySelectorAll('#rules,#rules *')].map(e=>e.scrollTop))"); drag((100,400),(300,400)); print('rules scroll by finger:',sc()); drag((300,400),(100,400)); print('  other way:',sc())
        g.evaluate("[...document.querySelectorAll('#rules,#rules *')].forEach(e=>e.scrollTop=0)")
        g.locator('#bClose').tap(); g.set_viewport_size({'width':760,'height':390}); g.wait_for_timeout(400); print('phone turned:',g.evaluate('document.documentElement.className')); g.screenshot(path='/tmp/r4.png'); g.reload(); g.wait_for_timeout(500); print('start screen again on iPhone:',g.locator('#start').is_visible())
    print('errors',errs)
