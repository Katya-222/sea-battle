"""On a PC, choosing, dragging and placing pieces must not make the page longer or move the board. Needs the local server."""
import sys
from playwright.sync_api import sync_playwright
U='http://localhost:8787'; bad=0
M="()=>{const d=document.documentElement,b=document.getElementById('sea').getBoundingClientRect();return{h:d.scrollHeight,inner:innerHeight,w:d.clientWidth,x:+b.x.toFixed(1),y:+(b.y+scrollY).toFixed(1),bw:+b.width.toFixed(1),side:['sHead','sText','acts','tray','pop'].map(i=>{const e=document.getElementById(i);return i+':'+(e?Math.round(e.getBoundingClientRect().height):'-')}).join(' ')}}"
with sync_playwright() as p:
    b=p.chromium.launch(ignore_default_args=['--hide-scrollbars'])
    for lang in('en','ru','uk'):
        for w,h in((1280,640),(1366,657),(1440,760),(1440,789),(1536,730),(1680,920),(1920,950),(1920,1080),(1024,700)):
            g=b.new_context(viewport={'width':w,'height':h}).new_page(); g.add_init_script("localStorage.setItem('sb-lang',JSON.stringify('%s'))"%lang); g.goto(U); g.wait_for_timeout(500)
            r=g.locator('#sea').bounding_box(); at=lambda x,y:(r['x']+(x+.5)*r['width']/15,r['y']+(y+.5)*r['height']/12)
            log=[('start',g.evaluate(M))]; note=lambda n:log.append((n,g.evaluate(M)))
            g.mouse.move(*at(2,1)); g.mouse.down(); g.wait_for_timeout(80); note('pressed'); g.mouse.move(*at(4,6),steps=5); g.wait_for_timeout(80); note('dragging'); g.mouse.move(*at(4,9),steps=5); g.wait_for_timeout(60); note('over field'); g.mouse.up(); g.wait_for_timeout(250); note('dropped')
            g.mouse.click(*at(5,1)); g.wait_for_timeout(150); note('chosen'); g.mouse.click(*at(6,9)); g.wait_for_timeout(250); note('placed')
            for c in range(0,15,2):
                for y in (0,2): g.mouse.click(*at(c,y)); g.wait_for_timeout(40); note(f'clicked {c},{y}')
            g.mouse.click(*at(6,9)); g.wait_for_timeout(80); note('chose a placed piece')
            go=g.locator('#acts button.go'); g.locator('#acts button').first.click(); g.wait_for_timeout(300); note('all placed' if go.is_enabled() else 'PLACING FAILED')
            g.mouse.click(*at(6,9)); g.wait_for_timeout(80); note('chose after all placed')
            k=lambda m:(m['h'],m['w'],m['x'],m['y'],m['bw']); off=[(n,m) for n,m in log if k(m)!=k(log[0][1])]
            if off: bad+=1; print('MOVES',lang,w,h,log[0][1]); [print('   ',n,m) for n,m in off[:3]]
            else: print('steady',lang,w,h,'page',log[0][1]['h'],'window',h)
print('all steady' if not bad else f'{bad} sizes move'); sys.exit(bool(bad))
