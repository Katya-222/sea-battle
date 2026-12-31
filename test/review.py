"""The private review page: only finished games, only with the key. Usage: python3 test/review.py KEYFILE (a local server must be running)."""
import sys,json,subprocess,urllib.request as u,urllib.error
from playwright.sync_api import sync_playwright
U='http://localhost:8787'; K=open(sys.argv[1]).read().strip()
def call(p,data=None,key=None):
    try: r=u.urlopen(u.Request(U+p,data=data and data.encode(),headers={**({'x-key':key} if key else {}),'content-type':'application/json'})); return r.status,json.loads(r.read())
    except urllib.error.HTTPError as e: return e.code,None
make="""const E=require('./public/engine.js'),A=require('./public/ai.js');for(let g=0;g<3;){const s=E.newGame(A.arrange(0,Math.random,[],1),A.arrange(1,Math.random,[],1),g&1),r=JSON.parse(JSON.stringify(E.record(s,'cpu',{level:'mid',ai:A.VERSION}))),ai=[A.create('hard'),A.create('mid')];for(let k=0;k<1600&&s.winner===null&&!E.stuck(s);k++){const a=ai[E.actor(s)].choose(E.view(s,E.actor(s)));E.apply(s,a);r.acts.push(a)}if(s.winner===null)continue;r.winner=s.winner;console.log(JSON.stringify(r));g++}"""
games=subprocess.run(['node','-e',make],capture_output=True,text=True).stdout.split('\n')[:3]
print('finished games saved:',[call('/api/game',g)[1] for g in games]); cut=json.loads(games[0]); cut['acts']=cut['acts'][:200]; cut['winner']=None; print('game given up refused:',call('/api/game',json.dumps(cut))[0])
print('no key, wrong key, one game without key:',call('/api/review')[0],call('/api/review',key='x'*40)[0],call('/api/review/1')[0])
s,d=call('/api/review',key=K); print('with key:',s,'games',len(d['games']),{k:(v['games'],v['won']) for k,v in d['sums'].items()},'same again:',call('/api/review',key=K)[1]['sums']==d['sums'])
errs=[]
with sync_playwright() as p:
    b=p.chromium.launch(); g=b.new_page(viewport={'width':1000,'height':900}); g.on('pageerror',lambda e:errs.append(str(e))); g.goto(U+'/review'); g.wait_for_timeout(700); print('page without key:',g.inner_text('#out'))
    g.goto(U+'/review#'+K); g.wait_for_selector('text=Finished games'); g.locator('details').first.click(); g.screenshot(path='/tmp/w1.png',full_page=True)
    g.locator('summary',has_text='How people play').click(); g.wait_for_selector('text=wins the question',timeout=20000); print('style table rows:',g.locator('details[open] table tr').count()); g.locator('summary',has_text='How people play').click()
    g.locator('text=/^Game \\d+$/').first.click(); g.wait_for_selector('text=Every step in words'); [g.get_by_role('button',name='One step on').click() for _ in range(5)]; print(g.locator('#out p').nth(2).inner_text())
    if g.locator('details',has=g.locator('.marks')).count(): g.locator('details',has=g.locator('.marks')).first.locator('summary').click(); g.locator('.marks button').first.click(); print('jump:',g.locator('#out p').nth(2).inner_text())
    g.locator('text=Every step in words').click(); g.wait_for_timeout(400); n=g.locator('ol li').count(); print('steps in words:',n,'| last:',g.locator('ol li').last.inner_text()); g.locator('text=Every step in words').click(); g.screenshot(path='/tmp/w2.png',full_page=True)
    g.set_viewport_size({'width':390,'height':800}); g.wait_for_timeout(200); print('phone width:',g.evaluate('document.documentElement.scrollWidth')); print('errors',errs)
