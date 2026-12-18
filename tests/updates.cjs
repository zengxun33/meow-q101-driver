// Run with Node and playwright-core plus a local Chrome. No HID or real network.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {chromium} = require('playwright-core');
const base=path.resolve(__dirname,'..');
const pageFile=path.join(base,'STARBUFF_Q101_WebDriver.html');
const manifest=JSON.parse(fs.readFileSync(path.join(base,'dist','version.json'),'utf8').replace(/^\uFEFF/,''));
(async()=>{
 const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH||'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
   args:['--disable-background-networking','--no-first-run','--enable-unsafe-swiftshader']});
 try {
 for(const profile of ['legacy','modern','web','offline','tamper','error','current','pending']){
  const p=await browser.newPage({viewport:{width:1260,height:790},serviceWorkers:'block'});
  p.setDefaultTimeout(12000);
  const old=['legacy','tamper'].includes(profile);
  const info={version:manifest.version,host:'STARBUFF_Q101_Driver.exe',nativeHid:true,hasRemoteUrl:profile!=='offline'};
  if(!old) Object.assign(info,{desktopVersion:manifest.version,desktopUpdate:profile==='pending'?'1.5.3':'',updating:false});
  const requests=[],errors=[];
  let docCount=0, hid={};
  p.on('pageerror',err=>errors.push(err.message));
  await p.addInitScript(()=>{delete Navigator.prototype.hid;});
  await p.route('**/*',async r=>{
    const q=r.request(), u=new URL(q.url());
    if(u.hostname!=='127.0.0.1') return r.abort();
    if(u.pathname==='/'){docCount++;return r.fulfill({path:pageFile,contentType:'text/html; charset=utf-8'});}
    if(u.pathname==='/api/version')return r.fulfill({json:profile==='web'?{}:info});
    if(u.pathname==='/version.json')return r.fulfill({json:profile==='tamper'?{...manifest,upgradeUrl:'https://example.invalid/x.exe'}:manifest});
    if(u.pathname==='/api/hid/state')return hid===null?r.fulfill({status:503}):r.fulfill({json:{nativeDaemon:true,mainAudio:!old,connected:false,linkAwake:false,sideCfg:{mode:'release'},...hid}});
    if(u.pathname==='/api/check-update'||u.pathname==='/api/desktop-update'){
      requests.push([u.pathname,q.method(),q.headers()['x-meow-update'],q.headers().origin]);
      if(profile==='error')return r.fulfill({json:{ok:false}});
      if(profile==='current')return r.fulfill({json:{ok:true,updated:false}});
      info.desktopUpdate='1.5.3';
      if(u.pathname==='/api/desktop-update')info.updating=true;
      return r.fulfill({json:{ok:true,version:'1.5.3',desktop:true}});
    }
    return r.fulfill({json:{}});
  });
  await p.goto('http://127.0.0.1:59137/',{waitUntil:'domcontentloaded'});
  const trigger=p.locator('#btnCheckHotUpdate'),dlg=p.locator('#driverUpdate');
  await trigger.waitFor();
  assert.equal(requests.length,0);
  await trigger.click();
  await dlg.waitFor();
  const a=dlg.locator('#updAction'), link=dlg.locator('#updDownload');
  if(old || ['web','offline'].includes(profile)){
    await link.waitFor();
    const url=await link.getAttribute('href');
    assert.equal(url,profile==='legacy'?manifest.upgradeUrl:'https://github.com/zengxun33/meow-q101-driver/releases/latest');
    assert.equal(requests.length,0);
  } else {
    await a.waitFor();
    if(profile==='modern'||profile==='pending'){
      assert.equal(await a.textContent(),'更新并重启');
      assert.equal(requests.length,profile==='pending'?0:1);
      if(process.env.PREVIEW_DIR)await dlg.screenshot({path:path.join(process.env.PREVIEW_DIR,profile+'.png')});
      await a.click();
      await p.waitForFunction(()=>document.querySelector('#updTitle').textContent==='等待桌面确认');
      assert.equal(requests.at(-1)[0],'/api/desktop-update');
      info.updating=false;
      await p.evaluate(()=>window.dispatchEvent(new Event('focus')));
      await a.waitFor();
      assert.equal(await a.textContent(),'更新并重启');
    } else if(profile==='current')assert.equal(await a.textContent(),'完成');
    else assert.equal(await a.textContent(),'重试');
    for(const req of requests)assert.deepEqual(req.slice(1),['POST','1','http://127.0.0.1:59137']);
  }
  const guideButton=dlg.locator('#openFirmwareGuide');
  const guide=dlg.locator('#firmwareGuide');
  const details=guide.locator('a');
  assert.equal(await details.getAttribute('href'),'https://github.com/zengxun33/meow-q101-driver/blob/main/docs/FIRMWARE.md');
  assert.ok(await guideButton.isVisible());
  assert.ok(await guide.isHidden());
  if(old&&process.env.PREVIEW_DIR)await dlg.screenshot({path:path.join(process.env.PREVIEW_DIR,profile+'.png')});
  if(profile==='current'){
    const entry=dlg.locator('#updFirmware');
    const requestCount=requests.length;
    await p.evaluate(()=>Object.defineProperty(navigator,'clipboard',{configurable:true,value:{
      writeText:async text=>{if(window.prohibitCopy)throw Error('denied');window.copied=text;}
    }}));
    const usb='VID_320F&PID_5055&REV_0102';
    const baseInfo={connected:true,linkAwake:true,viaVersion:11,sideSupported:true,sideVersion:'3.1.0',sideBuild:3,connection:'usb',
      usbKeyboardId:usb,devicePath:'private',serialNumber:'private',macros:'private'};
    async function update(fields){
      hid=fields===null ? null : {...baseInfo,...fields};
      const response=p.waitForResponse(r=>r.url().includes('/api/hid/state?refresh=1'));
      await p.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
      await (await response).finished();
      await p.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    }
    async function copy(){
      await p.evaluate(()=>window.copied='');
      await guide.locator('#copyDiagnostic').click();
      await p.waitForFunction(()=>window.copied);
      const value=await p.evaluate(()=>window.copied);
      assert.doesNotMatch(value,/private|5088|serial|[\\]/i);
      return value;
    }
    if(process.env.PREVIEW_DIR)await dlg.screenshot({path:path.join(process.env.PREVIEW_DIR,'entry.png')});
    await guideButton.click();
    assert.ok(await guide.isVisible());assert.ok(await a.isHidden());
    if(process.env.PREVIEW_DIR)await dlg.screenshot({path:path.join(process.env.PREVIEW_DIR,'unplugged.png')});
    assert.match(await copy(),/未识别键盘/);
    await update({sideSupported:false});
    await p.waitForFunction(()=>document.querySelector('#guideState').textContent.includes('VIA 11'));
    if(process.env.PREVIEW_DIR)await dlg.screenshot({path:path.join(process.env.PREVIEW_DIR,'wired.png')});
    const summary=await copy();
    assert.ok(summary.includes(usb)&&summary.includes('USB 有线')&&!summary.includes('3.1.0'));
    for(const fields of [{connection:'rf',usbKeyboardId:'VID_320F&PID_5088&REV_1234'},
        {connected:false},{usbKeyboardId:usb+'\\private'},{connection:'ble'},{usbKeyboardId:undefined},null]){
      await update(fields);
      assert.doesNotMatch(await copy(),/VID_|REV_/);
    }
    await p.evaluate(()=>window.prohibitCopy=true);
    await guide.locator('#copyDiagnostic').click();
    await guide.locator('#guideReport').waitFor();
    assert.match(await guide.locator('#guideReport').inputValue(),/未识别键盘/);
    await update({sideSupported:false});
    assert.ok(await guide.locator('#guideReport').isHidden());
    await guide.locator('#backToUpdate').click();
    assert.ok(await a.isVisible());assert.ok(await guide.isHidden());
    assert.equal(await guide.locator('#guideReport').inputValue(),'');
    const cases=[
      [{},'固件可选升级'],
      [{linkAwake:false,connection:'rf'},''],
      [{connection:'rf'},'固件可选升级'],
      [{connected:false},''],
      [{sideSupported:false},''],
      [{sideVersion:'3.1.104',sideBuild:0x4d04},'固件可选升级'],
      [{sideVersion:'3.1.105',sideBuild:0x4d05},'Meow RGB 已识别'],
      [{sideVersion:'3.1.105',sideBuild:3},''],
      [{sideBuild:undefined},''],
      [{sideBuild:44},''],
      [{sideVersion:'3.1.106',sideBuild:0x4d06},''],
      [{viaVersion:0},''],
      [{connection:'ble'},''],
      [{},'固件可选升级'],
      [null,'']
    ];
    for (const [fields,label] of cases){
      await update(fields);
      await p.waitForFunction(text=>{
        const entry=document.querySelector('#updFirmware');
        return text ? !entry.hidden&&entry.textContent===text+' ↗' : entry.hidden;
      },label);
      assert.equal(await guideButton.isVisible(),!label);
      assert.equal(await entry.getAttribute('href'),'https://github.com/zengxun33/meow-q101-driver/'+
        (label==='固件可选升级'?'releases/tag/firmware-v0.4.4':'blob/main/docs/FIRMWARE.md'));
      assert.equal(await entry.getAttribute('data-offer')!==null,label==='固件可选升级');
    }
    assert.equal(requests.length,requestCount);
    console.log('PASS firmware guide, copy allowlist, clipboard fallback, sleep, disconnect, firmware state, no update writes');
  }
  if(profile==='pending'||profile==='web'||profile==='offline'){
    await guideButton.click();
    await p.keyboard.press('Escape');
    await trigger.click();
    await dlg.waitFor();
    assert.ok(await guide.isHidden());
    assert.ok(await guideButton.isVisible());
  }
  await p.keyboard.press('Escape');
  assert.equal(await dlg.isVisible(),false);
  if(profile==='legacy'){
    info.desktopVersion=manifest.version;
    await p.evaluate(()=>window.dispatchEvent(new Event('focus')));
    await p.waitForFunction(()=>document.getElementById('appVerLabel').textContent.startsWith('v'));
    assert.equal(docCount,2);
  }
  assert.deepEqual(errors,[]);
  console.log('PASS',profile);
  await p.close();
 }
 } finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
