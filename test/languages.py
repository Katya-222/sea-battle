"""English and Russian: switching in every situation, no leftovers of the other language, and links and notifications in Russian. Needs the local server."""
import json,os,re,subprocess
from playwright.sync_api import sync_playwright
HERE=os.path.dirname(os.path.abspath(__file__)); U='http://localhost:8787'; bad=[]
def ok(name,good,more=''): print('ok  ' if good else 'FAIL',name,more); good or bad.append(name)
WORDS="""()=>{const out=[];const w=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT);let n;while(n=w.nextNode()){const e=n.parentElement;if(!n.data.trim()||e.closest('script,style,svg,.lang'))continue;out.push(n.data.trim())}
for(const e of document.querySelectorAll('[aria-label],[placeholder],[title]'))for(const a of['aria-label','placeholder','title'])if(e.getAttribute(a))out.push(e.getAttribute(a));out.push(document.title,document.getElementById('roomName').dataset.more);return [...new Set(out)]}"""
LATIN=lambda g,skip='':[t for t in g.evaluate(WORDS) if re.search('[A-Za-z]{2}',re.sub(r'iPhone|iPad|Enter|'+(skip or 'iPad'),'',t))]
CYR=lambda g,skip='-':[t for t in g.evaluate(WORDS) if re.search('[а-яё]',t,re.I) and skip not in t]
head=lambda g:g.inner_text('#sHead')
L=[(0,'F',0,11),(0,'F',14,11),(1,'F',0,0),(1,'F',14,0),(1,'BB',6,5),(0,'DD',6,6),(0,'DD',5,6),(0,'DD',7,6),(0,'T',2,8),(0,'TB',2,9),(0,'A',10,9),(0,'M',12,9),(0,'MS',12,10),(1,'CR',5,5),(0,'SB',4,5)]
def state(phase,turn,q=None,drop=(),win=None): return dict(pieces=[dict(id=i,o=p[0],t=p[1],x=p[2],y=p[3],alive=i not in drop,moved=False,far=False,known=i==9,fly=None,beat=0) for i,p in enumerate(L)],turn=turn,phase=phase,q=q,winner=win,why='forts' if win is not None else None,quiet=0,n=5,rules=2)
with sync_playwright() as p:
    b=p.chromium.launch(args=['--window-size=1400,1400']); errs=[]
    def ctx(loc='en-US',w=1280,h=860,t=False): return b.new_context(viewport={'width':w,'height':h},screen={'width':w,'height':h},has_touch=t,is_mobile=t,locale=loc)
    def page(c,url=U):
        g=c.new_page(); g.on('pageerror',lambda e:errs.append(str(e))); g.goto(url); g.wait_for_timeout(1100); return g
    sw=lambda g:g.evaluate("document.querySelector('header .lang').click()")
    # which language first
    for loc,url,want in(('en-US',U,'en'),('ru-UA',U,'ru'),('uk-UA',U,'en'),('de-DE',U,'en'),('de-DE',U+'/ru','ru')): g=page(ctx(loc),url); ok(f'{loc} {url[21:] or "/"}: {want}',g.evaluate('document.documentElement.lang')==want)
    # setup, rules, dialogs
    g=page(ctx()); ok('English: nothing Russian',CYR(g)==[],CYR(g)); g.evaluate("()=>{document.getElementById('bFriends').click();document.getElementById('bFriendsClose').click()}"); before=g.evaluate(WORDS); sw(g); g.wait_for_timeout(300); ok('Russian: nothing English, also in rules and dialogs',LATIN(g)==[],LATIN(g)); ok('title',g.title()=='Морской бой' and g.inner_text('header h1')=='Морской бой'); g.screenshot(path='/tmp/ru_setup.png')
    g.click('#bRules'); g.wait_for_timeout(200); g.screenshot(path='/tmp/ru_rules.png'); ok('tick box in the rules still works',g.evaluate("()=>{const c=document.getElementById('confirm');c.click();const r=localStorage.getItem('sb-confirm');c.click();return r}")=='true'); g.click('#bClose')
    sw(g); g.wait_for_timeout(300); ok('and back again, word for word',sorted(g.evaluate(WORDS))==sorted(before),set(g.evaluate(WORDS))^set(before)); sw(g); g.reload(); g.wait_for_timeout(900); ok('remembered after a reload',head(g).startswith('Осталось') or g.evaluate('document.documentElement.lang')=='ru')
    # every situation of a game, switched on the spot
    log=[[dict(e='ask',o=0,r='win',t='SB',n=2,x=1,y=1,dead=[]),''],[dict(e='ask',o=1,r='lose',t='DD',n=2,by=dict(t='SB',n=1),x=1,y=1),'foe'],[dict(e='boom',o=0,x=1,y=1,dead=[dict(o=1,t='TB',x=1,y=1)]*2),''],['You won the toss and go first.','sys'],['An old message from before.','sys']]
    def load(g,st): g.evaluate("([s,l])=>localStorage.setItem('sb-game',JSON.stringify({mode:'play',state:s,level:'easy',rec:null,log:l,last:null}))",[st,log]); g.reload(); g.wait_for_timeout(700)
    def sq(g,x,y): r=g.locator('#sea').bounding_box(); g.mouse.click(r['x']+(x+.5)*r['width']/15,r['y']+(y+.5)*r['height']/12); g.wait_for_timeout(200)
    OLD='An old message from before.'
    def both(name,g,want_ru,want_en):
        r=head(g); l=LATIN(g,re.escape(OLD)); pop=g.locator('#pop').count(); sw(g); g.wait_for_timeout(250); e=head(g); c=CYR(g); ok(name,r==want_ru and e==want_en and not l and not c,(r,e,l,c)); sw(g); g.wait_for_timeout(250); ok(name+', and back',head(g)==want_ru and not LATIN(g,re.escape(OLD)))
    load(g,state('move',0)); both('my turn',g,'Ваш ход','Your turn'); ok('the log changed too',g.locator('#log li').all_inner_texts()[:4]==['«Две подводные лодки». Вы их уничтожили и ходите ещё раз.','Вы ответили: «Два эсминца». Противник не взял и потерял одну подводную лодку.','Ваша атомная бомба взорвалась. Ваши потери: нет. Потери противника: 2 торпедных катера.','По жребию первый ход ваш.'],g.locator('#log li').all_inner_texts())
    for name,x,y in(('torpedo',2,8),('mine',12,9),('bomb',10,9),('destroyer',7,6)): load(g,state('move',0)); sq(g,x,y); both(name+' selected',g,'Ваш ход','Your turn'); ok(name+' stays selected',g.locator('.pc.sel').count()==1)
    sq(g,10,9); g.screenshot(path='/tmp/ru_bomb.png'); g.locator('#acts button',has_text='Взорвать').click(); g.wait_for_timeout(200); ok('bomb question',not LATIN(g,re.escape(OLD)),g.inner_text('#pop'))
    load(g,state('move',0)); sq(g,5,5); ok('which ship asks',g.locator('#pop').count()==1 and not LATIN(g,re.escape(OLD)),g.inner_text('#pop').replace('\n',' | ')); g.screenshot(path='/tmp/ru_ask.png')
    load(g,state('answer',1,dict(id=4,target=5))); both('who are you',g,'«Кто вы?»','“Who are you?”'); ok('the answers are still there',g.locator('#pop button').all_inner_texts()==['Один эсминец','Два эсминца…','Три эсминца'],g.locator('#pop button').all_inner_texts()); g.screenshot(path='/tmp/ru_answer.png'); g.locator('#pop button').nth(1).click(); g.wait_for_timeout(200); both('which second ship',g,'Какой второй?','Which second ship?')
    load(g,state('ask',0)); both('ask or end turn',g,'Вопрос или конец хода','Ask or end turn'); load(g,state('move',0,drop=(2,3),win=0)); both('won',g,'Вы победили!','You win!'); load(g,state('move',0,drop=(0,1),win=1)); both('lost',g,'Вы проиграли','The computer wins')
    # while the computer is thinking
    load(g,state('move',0)); g.locator('#acts button',has_text='Пропуск').click(); g.wait_for_timeout(60); sw(g); g.wait_for_timeout(60); ok('switched while the computer plays',not CYR(g),(head(g),CYR(g))); [g.wait_for_timeout(500) for _ in range(60) if head(g)=='Computer’s turn']; ok('and the game goes on',head(g) in('Your turn','“Who are you?”','Ask or end turn','The computer wins'),head(g)); sw(g)
    # friend game: Russian link, names, room panel, list
    d=json.loads(subprocess.run(['node',HERE+'/play.mjs','60'],capture_output=True,text=True).stdout.splitlines()[-1]); A=ctx('ru-UA'); B=ctx(); a=page(A,f"{U}/#{d['code']}-{d['keys'][0]}"); f=page(B,f"{U}/#{d['code']}-{d['keys'][1]}")
    f.evaluate("()=>{const n=document.getElementById('name');n.value='Olena';n.onchange()}"); a.wait_for_timeout(500); skip='Olena|'+d['code']; a.evaluate("document.getElementById('room').open=true"); ok('friend game in Russian',not LATIN(a,skip),(head(a),LATIN(a,skip))); ok('each in their own language',not CYR(f),(head(a),head(f))); a.screenshot(path='/tmp/ru_friend.png')
    a.locator('#bNew').click(); a.wait_for_timeout(400); a.click('#bFriends'); a.wait_for_timeout(500); ok('list in Russian',not LATIN(a,skip),a.inner_text('#games').replace('\n',' | ')); a.screenshot(path='/tmp/ru_list.png')
    A.grant_permissions(['clipboard-read','clipboard-write'],origin=U); a.click('#invite'); a.wait_for_timeout(800); c2=a.inner_text('#roomCode'); a.locator('button',has_text='Скопировать приглашение').first.click(); a.wait_for_timeout(200); link=a.evaluate('navigator.clipboard.readText()'); ok('invite link is the Russian one',link==f'{U}/ru#{c2}',link); ok('setting up with a friend in Russian',not LATIN(a,skip+'|'+c2),LATIN(a,skip+'|'+c2))
    a.evaluate("async()=>fetch('/api/push',{method:'POST',body:JSON.stringify({endpoint:'http://localhost:9/x',lang:'ru'})})"); a.evaluate("()=>{Object.defineProperty(document,'hidden',{value:true,configurable:true});document.dispatchEvent(new Event('visibilitychange'))}"); a.wait_for_timeout(300)
    n=page(ctx('uk-UA'),link); ok('a new friend opens it in Russian',n.inner_text('#roomCode')==c2 and not LATIN(n,c2),LATIN(n,c2)); ok('notification text in Russian',a.evaluate("async()=>(await(await fetch('/api/notice')).json()).title")=='Ваш друг уже в вашей комнате')
    html=n.evaluate("async()=>(await fetch('/ru')).text()"); ok('preview of the link is Russian','Морской бой: сыграем?' in html and 'preview-ru.jpg' in html and '<title>Морской бой</title>' in html); sw(n); n.reload(); n.wait_for_timeout(900); ok('whoever prefers English there keeps English',n.evaluate('document.documentElement.lang')=='en')
    # phones
    for w,h in((844,390),(667,331),(390,844)):
        g=page(ctx('ru-UA',w,h,True)); g.wait_for_timeout(200); ok(f'{w}x{h} start screen',not LATIN(g),LATIN(g)); g.screenshot(path=f'/tmp/ru_start_{w}.png'); g.evaluate("document.getElementById('bPlay').click()")
        for st,pick in((None,None),(state('move',0),8),(state('ask',0),None),(state('answer',1,dict(id=4,target=5)),None),(state('move',0,drop=(0,1),win=1),None)):
            if st: load(g,st); g.evaluate("document.getElementById('bPlay')?.click()")
            cut=g.evaluate("()=>[...document.querySelectorAll('#acts button,#sHead,#bMore,#pick')].filter(e=>{if(!e.offsetParent)return false;const c=getComputedStyle(e),x=document.createElement('canvas').getContext('2d');x.font=`${c.fontWeight} ${c.fontSize} ${c.fontFamily}`;const room=e.clientWidth-parseFloat(c.paddingLeft)-parseFloat(c.paddingRight);return e.scrollWidth>e.clientWidth+1||e.textContent.split(/[\\s-]+/).some(w=>x.measureText(w).width>room+.5)}).map(e=>e.textContent)"); ok(f'{w}x{h} fits: {head(g)}',not cut,cut); g.screenshot(path=f"/tmp/ru_ph_{w}_{st['phase'] if st else 'setup'}.png")
        g.evaluate("document.getElementById('bMore').click()"); g.wait_for_timeout(400); g.screenshot(path=f'/tmp/ru_drawer_{w}.png')
    for w in(390,360):                                                # upright by choice: the title bar has to hold four buttons
        c=ctx('ru-UA',w,780,True); c.add_init_script("localStorage.setItem('sb-upright','true');localStorage.setItem('sb-started','true')"); g=page(c); g.evaluate("document.getElementById('bPlay')?.click()"); ok(f'upright {w}: title bar fits',g.evaluate("()=>document.documentElement.scrollWidth<=innerWidth&&[...document.querySelectorAll('header button')].every(b=>{const r=b.getBoundingClientRect();return r.right<=innerWidth&&b.scrollWidth<=b.clientWidth+1&&r.height<50})")); g.screenshot(path=f'/tmp/ru_up_{w}.png')
    ok('no flag anywhere',not re.search('[\U0001F1E6-\U0001F1FF]',open(HERE+'/../public/text.js').read()+open(HERE+'/../public/game.js').read()+open(HERE+'/../public/index.html').read()))
    ok('no page errors',not errs,errs); b.close()
print('FAILED: '+', '.join(bad) if bad else 'all fine')
