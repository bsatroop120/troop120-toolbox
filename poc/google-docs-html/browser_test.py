"""Synthetic HTML/PDF comparison: run with Python Playwright and Chromium."""
import pathlib, tempfile, zipfile, base64, sys
from playwright.sync_api import sync_playwright
ROOT=pathlib.Path(__file__).parent.resolve()
fixture=r'''<html><head><style>@import url(https://invalid.test/import); @font-face{font-family:hostile;src:url(https://invalid.test/font)} .c1{font-weight:700;color:#225533}.c2{font-size:24pt}.page{max-width:468pt;padding:72pt}.checks{padding:0;margin:0;list-style-type:none}.checks > li:before{content:"\00274f   ";margin-left:-18pt;white-space:nowrap;display:inline-block;min-width:18pt}.checks li{margin-left:72pt;line-height:2;font-size:11pt;font-family:Arial}.checks li:after{content:url(https://invalid.test/after)} .hostile{background-image:url(https://invalid.test/leak)}</style></head><body class="page"><h1 class="c2">Fictional meeting plan</h1><p class="c1">Bold green text</p><ul class="checks"><li>First item</li></ul><table><tr><th>Activity</th><th>Time</th></tr><tr><td>Practice</td><td>7 PM</td></tr></table><img src="images/image1.png" width="650" alt="Fixture image"><img src="https://invalid.test/leak" onerror="parent.pwned=1"><script>parent.pwned=1</script><svg onload="parent.pwned=1"></svg><a href="javascript:parent.pwned=1">Link text</a><form action="https://invalid.test/leak"><input></form><div class="hostile">Safe text</div></body></html>'''
png=base64.b64decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jR1cAAAAASUVORK5CYII=')
with tempfile.TemporaryDirectory() as tmp, sync_playwright() as p:
    temp=pathlib.Path(tmp)
    arc=temp/'fixture.zip'
    with zipfile.ZipFile(arc,'w',zipfile.ZIP_DEFLATED) as z:
        z.writestr('fixture.html',fixture); z.writestr('images/image1.png',png)
    bad=temp/'bad.zip'
    with zipfile.ZipFile(bad,'w') as z:
        z.writestr('../fixture.html',fixture)
    browser=p.chromium.launch(channel='chrome',args=['--no-sandbox'])
    page=browser.new_page(viewport={'width':1200,'height':900})
    external=[]
    page.route('https://**/*',lambda route:(external.append(route.request.url), route.abort()))
    page.goto((ROOT/'index.html').as_uri())
    page.locator('#html').set_input_files(str(arc))
    page.locator('#showHtml').click()
    page.wait_for_function("document.querySelector('#status').textContent==='HTML ready'")
    frame=page.frame_locator('#frame')
    assert frame.locator('h1').inner_text()=='Fictional meeting plan'
    assert frame.locator('p').evaluate('(e)=>getComputedStyle(e).fontWeight')=='700'
    assert frame.locator('p').evaluate('(e)=>getComputedStyle(e).color')=='rgb(34, 85, 51)'
    assert frame.locator('table tr').count()==2
    assert frame.locator('li').inner_text()=='First item'
    assert '❏' in frame.locator('li').evaluate('(e)=>getComputedStyle(e,"::before").content')
    assert frame.locator('li').evaluate('(e)=>getComputedStyle(e).marginLeft')=='96px'
    assert frame.locator('li').evaluate('(e)=>getComputedStyle(e).lineHeight').startswith('29.33')
    assert frame.locator('article').evaluate('(e)=>getComputedStyle(e).paddingLeft')=='96px'
    assert frame.locator('article').evaluate('(e)=>getComputedStyle(e).maxWidth')=='624px'
    assert frame.locator('li').evaluate('(e)=>getComputedStyle(e,"::after").content')=='none'

    assert frame.locator('img').count()==1
    assert frame.locator('img').evaluate('(e)=>e.complete && e.naturalWidth>0')
    assert frame.locator('script,svg,form,a').count()==0
    assert page.evaluate('window.pwned') is None
    assert not external, external
    for width in (1200,375):
        page.set_viewport_size({'width':width,'height':850})
        assert frame.locator('body').evaluate('(e)=>e.scrollWidth<=e.clientWidth+1')
        print(f'PASS HTML rendering at {width}px: image, text, table, list; no horizontal overflow')
    # Print an independent, clean fictional document to PDF (not Google's actual export).
    pdf=temp/'fixture.pdf'; printpage=browser.new_page()
    printpage.set_content('<h1>Fictional meeting plan</h1><p>Bold green text</p><table><tr><td>Activity</td><td>Time</td></tr></table>')
    printpage.pdf(path=str(pdf)); printpage.close()
    page.locator('#pdf').set_input_files(str(pdf)); page.locator('#showPdf').click()
    assert page.locator('#frame').get_attribute('src').startswith('blob:')
    assert page.locator('#status').inner_text()=='PDF ready'
    page.locator('#html').set_input_files(str(bad)); page.locator('#showHtml').click()
    page.wait_for_function("document.querySelector('#status').textContent.includes('Unsafe archive')")
    print('PASS PDF blob switch; malicious script/external resources removed; traversal archive rejected')
    if len(sys.argv)>1:
        actual=pathlib.Path(sys.argv[1]).resolve()
        page.set_viewport_size({'width':1200,'height':900})
        page.locator('#html').set_input_files(str(actual))
        page.locator('#showHtml').click()
        page.wait_for_function("document.querySelector('#status').textContent==='HTML ready'")
        lis=frame.locator('li')
        assert lis.count()>0
        assert all('❏' in c for c in lis.evaluate_all('(items)=>items.map(e=>getComputedStyle(e,"::before").content)'))
        assert lis.first.evaluate('(e)=>getComputedStyle(e).marginLeft')=='96px'
        assert lis.first.evaluate('(e)=>getComputedStyle(e).lineHeight').startswith('29.33')
        assert frame.locator('article').evaluate('(e)=>getComputedStyle(e).paddingLeft')=='96px'
        assert frame.locator('article').evaluate('(e)=>getComputedStyle(e).maxWidth')=='624px'
        for width in (1200,375):
            page.set_viewport_size({'width':width,'height':850})
            assert frame.locator('body').evaluate('(e)=>e.scrollWidth<=e.clientWidth+1')
            print(f'PASS actual export at {width}px: {lis.count()} generated checkbox markers; no horizontal overflow')
        assert not external, external
    browser.close()
