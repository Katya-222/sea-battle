"""Notifications, names, removing rooms, pasted links. Needs the local server. A stand-in push service checks the signature like the real ones do."""
import base64,json,threading,time
from http.server import BaseHTTPRequestHandler,ThreadingHTTPServer
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.asymmetric import ec,utils
from playwright.sync_api import sync_playwright
U='http://localhost:8787'; bad=[]; got=[]; gone=set(); K={}
def ok(name,good,more=''): print('ok  ' if good else 'FAIL',name,more); good or bad.append(name)
un=lambda s:base64.urlsafe_b64decode(s+'='*(-len(s)%4))
class H(BaseHTTPRequestHandler):
    def log_message(s,*a): pass
    def do_POST(s):
        n=int(s.headers.get('content-length') or 0); a=s.headers['authorization']; t,k=[x.split('=',1)[1] for x in a.replace('vapid ','').split(', ')]; h,c,g=t.split('.'); g=un(g)
        try: ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(),un(k)).verify(utils.encode_dss_signature(int.from_bytes(g[:32],'big'),int.from_bytes(g[32:],'big')),(h+'.'+c).encode(),ec.ECDSA(hashes.SHA256())); good=True
        except Exception: good=False
        c=json.loads(un(c)); got.append(dict(who=s.path[1:],size=n,signed=good and k==K['key'],aud=c['aud'],exp=c['exp']-time.time(),ttl=s.headers['ttl'],topic=s.headers['topic'])); s.send_response(410 if s.path[1:] in gone else 201); s.end_headers()
threading.Thread(target=ThreadingHTTPServer(('localhost',8790),H).serve_forever,daemon=True).start()
btn=lambda g,t:g.locator('#acts button, #pop button, #extra button',has_text=t).first
head=lambda g:g.inner_text('#sHead')
HIDE="on=>{Object.defineProperty(document,'hidden',{value:on,configurable:true});document.dispatchEvent(new Event('visibilitychange'))}"
with sync_playwright() as p:
    b=p.chromium.launch(channel='chromium'); errs=[]   # the full browser: the small one blocks notifications
    def ctx(n,**k):
        c=b.new_context(viewport={'width':1280,'height':860},permissions=['notifications'],**k); c.add_init_script("if(window.PushManager)PushManager.prototype.subscribe=async()=>({endpoint:'http://localhost:8790/%s'})"%n); return c
    def page(c,url=U):
        g=c.new_page(); g.on('pageerror',lambda e:errs.append(str(e))); g.goto(url); g.wait_for_timeout(1000); return g
    def last(who,t=3):
        for _ in range(int(t*20)):
            l=[x for x in got if x['who']==who]
            if l: return l
            time.sleep(.05)
        return []
    notice=lambda g:g.evaluate("async()=>(await fetch('/api/notice')).json()")
    A,B=ctx('anna'),ctx('ben'); a=page(A); K['key']=a.evaluate("async()=>(await(await fetch('/api/push')).json()).key")
    a.click('#bFriends'); a.fill('#name','  Anna <b>\u202e '); a.locator('#name').blur(); a.locator('#bell button').click(); a.wait_for_timeout(1000); ok('turned on',a.inner_text('#bell button')=='Turn off notifications',a.inner_text('#bell'))
    a.screenshot(path='/tmp/friends_pc.png'); a.click('#invite'); a.wait_for_timeout(900); code=a.inner_text('#roomCode')
    a.evaluate(HIDE,True); a.wait_for_timeout(300); f=page(B); f.click('#bFriends'); f.fill('#name','Ben'); f.locator('#name').blur(); f.fill('#code',f'{U}/#{code}'); f.locator('#join button').click(); f.wait_for_timeout(1000)
    ok('invite link can be pasted',f.inner_text('#roomCode')==code); l=last('anna'); ok('told that the friend joined',len(l)==1 and notice(a)['title']=='Ben has joined your room',notice(a)); ok('signed, empty, right address',bool(l) and l[0]['signed'] and l[0]['size']==0 and l[0]['aud']=='http://localhost:8790' and 0<l[0]['exp']<86400 and l[0]['topic']==code,l)
    ok('friend sees my name as plain text','Anna <b>' in f.inner_text('#friendState') and '\u202e' not in f.inner_text('#friendState'),f.inner_text('#friendState'))
    a.evaluate(HIDE,False); got.clear(); btn(a,'Place all for me').click(); btn(a,'I’m ready').click(); btn(f,'Place all for me').click(); btn(f,'I’m ready').click(); a.wait_for_timeout(900)
    ok('names in the titles',{head(a),head(f)} in({'Your turn','Ben’s turn'},{'Your turn','Anna <b>’s turn'}),(head(a),head(f))); ok('no notification while looking at the game',not got,got)
    if head(a)=='Your turn': btn(a,'Skip turn').click(); a.wait_for_timeout(600)
    a.evaluate(HIDE,True); a.wait_for_timeout(300); btn(f,'Skip turn').click(); l=last('anna'); ok('page in the background: told it’s my turn',len(l)==1 and notice(a)['title']=='Your turn' and notice(a)['body']=='Ben has played.',notice(a))
    got.clear(); a.evaluate(HIDE,False); a.wait_for_timeout(400); btn(a,'Skip turn').click(); a.wait_for_timeout(500); a.goto('about:blank'); a.wait_for_timeout(400); btn(f,'Skip turn').click(); ok('page closed: told too',len(last('anna'))==1); ok('ben never asked for notifications and gets none',not [x for x in got if x['who']=='ben'])
    # the notification itself
    a.goto(U); a.wait_for_timeout(1200); s=A.new_cdp_session(a); reg=[]; s.on('ServiceWorker.workerRegistrationUpdated',lambda e:reg.extend(e['registrations'])); s.send('ServiceWorker.enable'); a.wait_for_timeout(400)
    s.send('ServiceWorker.deliverPushMessage',dict(origin=U,registrationId=reg[0]['registrationId'],data='')); a.wait_for_timeout(1200)
    shown=a.evaluate("async()=>(await(await navigator.serviceWorker.ready).getNotifications()).map(n=>[n.title,n.body,n.tag,n.data.code])"); ok('the notification says so',shown==[['Your turn','Ben has played.',code,code]],shown)
    a.evaluate("c=>navigator.serviceWorker.dispatchEvent(new MessageEvent('message',{data:{open:c}}))",code); a.wait_for_timeout(1500); ok('clicking it opens the game',head(a)=='Your turn' and code in a.url,(head(a),a.url)); ok('and it is cleared',a.evaluate("async()=>(await(await navigator.serviceWorker.ready).getNotifications()).length")==0)
    # list and removing
    a.locator('#bNew').click(); a.wait_for_timeout(400); a.click('#bFriends'); a.click('#invite'); a.wait_for_timeout(700); c2=a.inner_text('#roomCode'); a.locator('#bNew').click(); a.wait_for_timeout(500); a.click('#bFriends'); a.wait_for_timeout(500)
    li=lambda c:a.locator('#games li',has_text=c); ok('list shows the name','Ben, room '+code in li(code).inner_text(),li(code).inner_text().replace('\n',' | ')); ok('a running game can’t be removed',li(code).locator('button',has_text='Remove').count()==0); a.screenshot(path='/tmp/friends_list.png')
    ok('not even by asking the server',a.evaluate("async c=>(await(await fetch('/api/forget',{method:'POST',body:JSON.stringify({code:c})})).json()).ok",code) is False)
    li(c2).locator('button',has_text='Remove').click(); a.wait_for_timeout(200); ok('asks first',li(c2).locator('button',has_text='Really remove?').count()==1); li(c2).locator('button',has_text='Really').click(); a.wait_for_timeout(700); ok('unused room is gone',li(c2).count()==0 and li(code).count()==1)
    a.click('#bFriendsClose'); a.wait_for_timeout(200); a.evaluate("c=>{location.hash=c}",c2); a.wait_for_timeout(1200); ok('and its link no longer works','doesn’t exist' in a.inner_text('#friendNote'),a.inner_text('#friendNote'))
    # addresses that are no push service, and a browser that gave its address up
    for u in('https://evil.example/x','http://fcm.googleapis.com/x','https://fcm.googleapis.com.evil.example/x','https://fcm.googleapis.com:8443/x','file:///etc/passwd'): ok('refused: '+u,a.evaluate("async u=>(await fetch('/api/push',{method:'POST',body:JSON.stringify({endpoint:u})})).status",u)==400)
    a.goto('about:blank'); f.wait_for_timeout(300); gone.add('anna'); got.clear()
    v=page(A,f'{U}/#{code}'); btn(v,'Skip turn').click(); v.wait_for_timeout(500); v.close(); f.wait_for_timeout(300); got.clear(); btn(f,'Skip turn').click(); f.wait_for_timeout(1000); n1=len(got); v=page(A); ok('an address that was given up is dropped',n1==1 and notice(v) is None or v.evaluate("localStorage.getItem('sb-push')")=='true',(n1,))
    v.click('#bFriends'); v.locator('#bell button').click(); v.wait_for_timeout(600); ok('turned off',v.inner_text('#bell button')=='Turn on notifications' and notice(v) is None)
    # iPhone outside the home screen
    i=b.new_context(**p.devices['iPhone 13']); i.add_init_script("delete window.PushManager;delete window.Notification"); q=page(i); q.evaluate("document.getElementById('bPlay')?.click()"); q.evaluate("document.getElementById('bFriends').click()"); q.wait_for_timeout(500); ok('iPhone: explains the home screen','Add to Home Screen' in q.inner_text('#bell')); q.screenshot(path='/tmp/friends_iphone.png')
    ok('fonts come from our own site',a is not None and v.evaluate("()=>document.fonts.ready.then(()=>[...document.fonts].filter(f=>f.status==='loaded').length)")>=3)
    ok('no page errors',not errs,errs); b.close()
print('FAILED: '+', '.join(bad) if bad else 'all fine')
