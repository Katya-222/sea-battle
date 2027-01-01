"""Fire arrows around a torpedo: shown where it can fire, never on a square it could move to, and they work by mouse and touch."""
import json
from playwright.sync_api import sync_playwright
U='http://localhost:8787'
def state(tx,ty,boats,extra=()):
    ps=[(0,'F',0,11),(0,'F',14,11),(1,'F',0,0),(1,'F',14,0),(0,'T',tx,ty)]+[(0,'TB',*b) for b in boats]+[(0,'CR',2,10),(1,'CR',12,1)]+list(extra)
    return {'pieces':[{'id':i,'o':o,'t':t,'x':x,'y':y,'alive':True,'moved':False,'far':False,'known':False,'fly':None,'beat':0} for i,(o,t,x,y) in enumerate(ps)],'turn':0,'phase':'move','q':None,'winner':None,'why':None,'quiet':0,'n':9,'rules':2,'polite':False}
with sync_playwright() as p:
    b=p.chromium.launch()
    for name,kw in(('PC',{'viewport':{'width':1200,'height':900}}),('phone',{'viewport':{'width':800,'height':360},'has_touch':True,'is_mobile':True,'device_scale_factor':2}),('turned phone',{'viewport':{'width':360,'height':740},'has_touch':True,'is_mobile':True,'device_scale_factor':2})):
        errs=[]
        for case,(st,want) in {'boat on the left':(state(6,7,[(5,7)]),[[6,5,0],[7,7,1],[6,9,2]]),'boat behind':(state(6,7,[(6,8)]),[[4,7,3],[6,6,0],[8,7,1]]),'enemy in front':(state(6,7,[(6,8)],[(1,'DD',6,6)]),[[4,7,3],[6,6,0],[8,7,1]]),'at the edge':(state(6,1,[(5,1)]),[[6,3,2],[7,1,1]]),'no boat':(state(6,7,[(9,9)]),[])}.items():
            c=b.new_context(**kw); g=c.new_page(); g.on('pageerror',lambda e:errs.append(str(e)))
            g.add_init_script("if(!sessionStorage.x){sessionStorage.x=1;localStorage.setItem('sb-started','true');localStorage.setItem('sb-game',%s)}"%json.dumps(json.dumps({'mode':'play','state':st,'level':'easy','rec':None,'log':[],'last':None})))
            g.goto(U); g.wait_for_timeout(600)
            if g.locator('#bPlay').is_visible(): g.locator('#bPlay').tap(); g.wait_for_timeout(200)
            q=g.locator('#sea').bounding_box(); rot=g.evaluate("document.documentElement.classList.contains('rot')")
            def pos(x,y): x+=.5;y+=.5; return (q['x']+q['width']-y*q['width']/12,q['y']+x*q['height']/15) if rot else (q['x']+x*q['width']/15,q['y']+y*q['height']/12)
            tap=lambda x,y:((g.touchscreen.tap if kw.get('has_touch') else g.mouse.click)(*pos(x,y)),g.wait_for_timeout(150))
            t=st['pieces'][4]; tap(t['x'],t['y'])
            got=sorted(g.evaluate("[...document.querySelectorAll('.mk.shot')].map(m=>[+m.style.getPropertyValue('--x'),+m.style.getPropertyValue('--y'),parseInt(m.style.getPropertyValue('--r'))/90])")); mv=g.evaluate("[...document.querySelectorAll('.mk.to')].map(m=>[+m.style.getPropertyValue('--x'),+m.style.getPropertyValue('--y')])")
            fits=g.evaluate("[...document.querySelectorAll('.mk.shot')].every(m=>{const a=m.getBoundingClientRect(),b=m.firstChild.getBoundingClientRect();return b.width>14&&b.top>=a.top-1&&b.bottom<=a.bottom+1&&b.left>=a.left-1&&b.right<=a.right+1})")
            if not fits: print('ARROW TOO BIG OR SMALL False')
            ok=got==sorted(want) and not any([a[0],a[1]] in mv for a in got)
            if case in('boat on the left','enemy in front'): g.screenshot(path=f"/tmp/ar-{name.split()[0]}-{case.split()[0]}.png")
            res=''
            if want:
                x,y,d=sorted(want)[0]; tap(x,y); g.wait_for_timeout(1500); s=json.loads(g.evaluate("localStorage.getItem('sb-game')"))['state']['pieces'][4]; res='fired '+str(d)+': '+str(s['fly']==d+1 or not s['alive'])
            elif True: res='none shown'
            if case=='boat on the left':                                                  # the square next to it still means: move there
                g.evaluate("sessionStorage.removeItem('x')"); g.reload(); g.wait_for_timeout(600)
                if g.locator('#bPlay').is_visible(): g.locator('#bPlay').tap(); g.wait_for_timeout(200)
                tap(6,7); tap(6,6); g.wait_for_timeout(500); s=json.loads(g.evaluate("localStorage.getItem('sb-game')"))['state']['pieces'][4]; res+=', moves there: '+str((s['x'],s['y'],s['fly'])==(6,6,None))
            print(name,'|',case,'| arrows right:',ok,'' if ok else (got,mv),'|',res); c.close()
        print(name,'errors',errs)
