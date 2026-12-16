# UI test on the simulator. Run: ~/.venvs/mcmaster_torx/bin/python tests/browser_test.py <out_dir>
import os, sys
from playwright.sync_api import sync_playwright
here=os.path.dirname(os.path.abspath(__file__)); out=sys.argv[1]; os.makedirs(out,exist_ok=True)
url='file://'+os.path.join(here,'..','docs','index.html'); errs=[]
with sync_playwright() as p:
    b=p.chromium.launch(channel='chrome',headless=True)
    for name,w,h,sch in [('desk_light',1440,900,'light'),('desk_dark',1440,900,'dark'),('ipad',1180,820,'light'),('phone',390,844,'light')]:
        c=b.new_context(viewport={'width':w,'height':h},color_scheme=sch,accept_downloads=True); pg=c.new_page()
        pg.on('console',lambda m,n=name:m.type=='error' and errs.append(f'{n}: {m.text}')); pg.on('pageerror',lambda e,n=name:errs.append(f'{n}: {e}'))
        pg.on('dialog',lambda d:d.accept())
        pg.goto(url); pg.wait_for_timeout(500); print(name,'serial' ,pg.evaluate('!!navigator.serial'))
        pg.click('#simBtn'); pg.wait_for_timeout(400)
        pg.click('[data-ch="0"] [data-on]'); pg.wait_for_timeout(100)
        f=pg.locator('[data-ch="0"] [data-k=freq]'); f.fill('2.5'); f.press('Enter'); pg.wait_for_timeout(300)
        assert pg.evaluate("document.querySelector('[data-ch=\"0\"] [data-k=freq]').value+document.querySelector('[data-ch=\"0\"] [data-u]').value")=='2.51000'
        U=pg.locator('[data-ch="0"] [data-u]'); U.select_option('1'); f.fill('1234.56'); f.press('Enter'); pg.wait_for_timeout(1300); assert (f.input_value(),U.input_value())==('1234.56','1'),(f.input_value(),U.input_value())
        f.fill('99000000'); f.press('Enter'); pg.wait_for_timeout(200); assert '60 MHz' in pg.inner_text('#toast') and f.input_value()=='1234.56',f.input_value()
        U.select_option('1000'); f.fill('2.5'); f.press('Enter'); pg.wait_for_timeout(200)
        pg.screenshot(path=f'{out}/{name}_gen.png',full_page=name=='phone')
        sw=pg.evaluate('document.documentElement.scrollWidth'); assert sw<=w,(name,sw)
        if name in('desk_light','desk_dark'):
            pg.click('[data-tab=arb]'); pg.select_option('#pre','1'); pg.select_option('#slot','3'); pg.click('#wrBtn'); pg.wait_for_function("document.querySelector('#toast').textContent.includes('2048')"); pg.screenshot(path=f'{out}/{name}_arb.png')
            before=pg.evaluate("JSON.parse(localStorage['wave-bench:v1']).arb[1500]"); bx=pg.locator('#cv').bounding_box(); pg.mouse.move(bx['x']+300,bx['y']+200); pg.mouse.down(); pg.mouse.move(bx['x']+900,bx['y']+250,steps=5); pg.mouse.up(); assert pg.evaluate("JSON.parse(localStorage['wave-bench:v1']).arb[1500]")!=before; pg.click('#undoBtn'); assert pg.evaluate("JSON.parse(localStorage['wave-bench:v1']).arb[1500]")==before
            pg.fill('#formula','sin(2*pi*x'); assert 'Expected' in pg.inner_text('#ferr')
            pg.click('#use1'); pg.wait_for_timeout(300); pg.click('[data-tab=gen]'); pg.wait_for_timeout(200); pg.screenshot(path=f'{out}/{name}_ecg.png')
            with pg.expect_download() as d: pg.click('#saveSet')
            path=f'{out}/setup.json'; d.value.save_as(path)
            with pg.expect_file_chooser() as fc: pg.click('#openSet')
            fc.value.set_files(path); pg.wait_for_function("document.querySelector('#toast').textContent.includes('Setup loaded')"); assert pg.inner_text('[data-ch="0"] [data-on]')=='Output off'
            pg.click('[data-tab=sweep]'); pg.fill('#sT','2'); pg.click('#sweepBtn'); pg.wait_for_timeout(1000); pg.screenshot(path=f'{out}/{name}_sweep.png'); pg.wait_for_timeout(1400); assert pg.inner_text('#sweepBtn')=='Start sweep'
            pg.click('[data-tab=gen]'); assert pg.input_value('[data-ch="0"] [data-k=freq]')=='2.5'
            pg.click('[data-tab=count]'); pg.fill('#gate','0.2'); pg.click('#logBtn'); pg.wait_for_timeout(4000); pg.screenshot(path=f'{out}/{name}_count.png'); pg.click('#logBtn'); pg.wait_for_timeout(300)
            with pg.expect_download() as d: pg.click('#csvBtn')
            print('  csv rows',len(open(d.value.path()).read().splitlines())-1)
        c.close()
    b.close()
print('\n'.join(errs) or 'no console errors')
