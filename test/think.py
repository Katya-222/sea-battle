"""Hard thinks ahead without freezing the page. A local server must be running."""
from playwright.sync_api import sync_playwright
U='http://localhost:8787'
with sync_playwright() as p:
    b=p.chromium.launch()
    for name,kw,slow in(('PC',{'viewport':{'width':1200,'height':900}},1),('slow phone',{'viewport':{'width':844,'height':390},'has_touch':True,'is_mobile':True},6)):
        errs=[]; c=b.new_context(**kw); g=c.new_page(); g.on('pageerror',lambda e:errs.append(str(e)))
        g.add_init_script("window.__long=[];new PerformanceObserver(l=>l.getEntries().forEach(e=>__long.push(Math.round(e.duration)))).observe({entryTypes:['longtask']});localStorage.setItem('sb-started','true')")
        g.goto(U); g.wait_for_timeout(700)
        if g.locator('#bPlay').is_visible(): g.locator('#bPlay').click()
        g.evaluate("()=>{const s=document.querySelector('#level,[name=level]');if(s){s.value='hard';s.dispatchEvent(new Event('change'))}const o=AI.deep;AI.deep=(...a)=>{const d=o(...a),b=d.begin;const t=d.think;d.think=async(v,ms)=>{const q=performance.now();const r=await t(v,ms);(window.__t??=[]).push(Math.round(performance.now()-q));return r};return d}}")
        if slow>1: c.new_cdp_session(g).send('Emulation.setCPUThrottlingRate',{'rate':slow})
        for t in('Place all for me','Place the rest','Start game'):
            q=g.locator('button',has_text=t)
            if q.count() and q.first.is_visible() and q.first.is_enabled(): q.first.click(); g.wait_for_timeout(200)
        g.evaluate('window.__long=[]'); n=0
        for _ in range(160):
            q=g.locator('button',has_text='Skip turn')
            if q.count() and q.first.is_visible() and q.first.is_enabled(): q.first.click(); n+=1
            g.wait_for_timeout(120)
            if n>=9: break
        print(name,'| turns skipped',n,'| thinking times ms',g.evaluate('window.__t'),'| freezes over 50 ms',g.evaluate('__long'),'| errors',errs)
