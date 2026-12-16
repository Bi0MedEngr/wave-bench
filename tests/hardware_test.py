# End-to-end test of the real page against the real generator. Web Serial is bridged to pyserial because
# headless Chrome cannot show the port picker. Slot 60 and (only if both outputs are off) CH1 settings are changed, then restored.
# Run: python tests/hardware_test.py /dev/cu.usbserial-XXXX <out_dir>
import os, sys, time, serial
from playwright.sync_api import sync_playwright
here=os.path.dirname(os.path.abspath(__file__)); port,out=sys.argv[1:3]
s=serial.Serial(port,115200,timeout=0); wrote=[]
def raw(c,t=3):
    s.reset_input_buffer(); s.write(c); b=b''; e=time.time()+t
    while not b.endswith(b'\n') and time.time()<e: b+=s.read(4096); time.sleep(.002)
    return b
regs=list(range(20,32))+[33,36,37]; snap=lambda:{n:raw(b':r%02d=0.\n'%n) for n in regs}
before=snap(); slot=raw(b':b60=0.\n'); assert slot.count(b',')==2048
MOCK='''(()=>{const port={connected:true,getInfo:()=>({}),async forget(){},async open(){let stop=false;
 port.readable=new ReadableStream({async pull(c){while(!stop){const t=await pyRead();if(t){c.enqueue(new TextEncoder().encode(t));return}await new Promise(r=>setTimeout(r,3))}},cancel(){stop=true}});
 port.writable=new WritableStream({write:b=>pyWrite(new TextDecoder().decode(b))})},async close(){}};
 Object.defineProperty(navigator,'serial',{value:{getPorts:async()=>[port],requestPort:async()=>port}})})()'''
errs=[]
try:
    with sync_playwright() as p:
        b=p.chromium.launch(channel='chrome',headless=True); pg=b.new_page(viewport={'width':1440,'height':900})
        pg.on('pageerror',lambda e:errs.append(str(e))); pg.on('dialog',lambda d:d.accept())
        pg.expose_function('pyRead',lambda:s.read(8192).decode()); pg.expose_function('pyWrite',lambda t:(wrote.append(t[:5]),s.write(t.encode()),None)[2])
        pg.add_init_script(MOCK); pg.goto('file://'+os.path.join(here,'..','docs','index.html')); pg.click('#connBtn')
        pg.wait_for_function("document.querySelector('#status').textContent.startsWith('Connected')",timeout=8000); print(pg.inner_text('#status')); pg.screenshot(path=out+'/hw_gen.png')
        pg.click('[data-tab=arb]'); pg.select_option('#pre','1'); pg.select_option('#slot','60'); t=time.time(); pg.click('#wrBtn')
        pg.wait_for_function("/slot 60/i.test(document.querySelector('#toast').textContent)||/answer|differ/.test(document.querySelector('#toast').textContent)",timeout=25000); print(pg.inner_text('#toast'),round(time.time()-t,1),'s')
        if before[20].strip()==b':r20=0,0.':   # only with both outputs off
            def put(k,v): e=pg.locator(f'[data-ch="0"] [data-k={k}]'); e.fill(v); e.press('Enter'); pg.wait_for_timeout(250); return e.input_value()
            pg.click('[data-tab=gen]'); pg.select_option('[data-ch="0"] [data-u]','1')
            print('read back (typed, shown):',[(k,v,put(k,v)) for k,v in [('freq','1234.56'),('freq','1.2345'),('freq','25000000'),('freq','60000000'),('freq','1000'),('amp','1.234'),('offset','-0.5'),('duty','33.3')]])
            pg.click('[data-tab=arb]'); pg.click('#use1'); pg.wait_for_timeout(1800); pg.click('[data-tab=gen]'); print('CH1 waveform now:',pg.input_value('[data-ch="0"] [data-k=wave]'),'|',pg.inner_text('#toast')); pg.screenshot(path=out+'/hw_ecg.png')
            pg.click('[data-tab=sweep]'); pg.fill('#sT','3'); n=len(wrote); pg.click('#sweepBtn'); pg.wait_for_function("document.querySelector('#sweepBtn').textContent==='Start sweep'",timeout=9000); pg.wait_for_timeout(300); print('sweep steps in 3 s:',sum(w==':w23=' for w in wrote[n:])); pg.click('[data-tab=gen]'); print('after sweep:',pg.input_value('[data-ch="0"] [data-k=freq]'),pg.input_value('[data-ch="0"] [data-u]'))
        pg.click('[data-tab=count]'); pg.fill('#gate','0.5'); pg.click('#logBtn'); pg.wait_for_timeout(3600); pg.screenshot(path=out+'/hw_count.png'); print('meters:',pg.inner_text('#meters').replace('\n',' ')); pg.click('#logBtn'); pg.wait_for_timeout(800)
        pg.click('#connBtn'); pg.wait_for_timeout(500); print(pg.inner_text('#status')); b.close()
finally:
    vals=slot.strip().split(b'=')[1].strip(b',.'); print('restore slot:',raw(b':a60='+vals+b'.\n',8)); print('slot restored:',raw(b':b60=0.\n')==slot)
    val=lambda n:before[n].strip().split(b'=')[1].rstrip(b'.')
    for n in list(range(21,32))+[20,36,37]: raw(b':w%02d=%s.\n'%(n,val(n)))
    time.sleep(.8); raw(b':w33=%d.\n'%(int(val(33))//8 if int(val(33))>=64 else int(val(33))//16)); time.sleep(.3)
    after=snap(); print('settings changed:',{n:(before[n],after[n]) for n in regs if before[n]!=after[n]} or 'none'); print('writes sent:',sorted({w for w in wrote if w[1] in 'wa'})); print('page errors:',errs or 'none')
