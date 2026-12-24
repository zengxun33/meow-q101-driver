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
  if(!old) Object.assign(info,{desktopVersion:manifest.version,desktopUpdate:profile==='pending'?'1.5.8':'',updating:false});
  const requests=[],errors=[];
  if (profile==='modern') info.firmwareGenerator='0.4.4';
  if (profile==='current') Object.assign(info,{firmwareCheck:1,firmwareTarget:'0.4.6',firmwareWindow:1});
  const probes=[];
  let answer=null;
  const fwRequests=[],openRequests=[];
  let docCount=0, hid={}, fwStatus=502;
  p.on('pageerror',err=>errors.push(err.message));
  await p.addInitScript(()=>{delete Navigator.prototype.hid;});
  await p.route('**/*',async r=>{
    const q=r.request(), u=new URL(q.url());
    if(u.hostname!=='127.0.0.1') return r.abort();
    if(u.pathname==='/'){docCount++;return r.fulfill({path:pageFile,contentType:'text/html; charset=utf-8'});}
    if(u.pathname==='/api/version')return r.fulfill({json:profile==='web'?{}:info});
    if(u.pathname==='/version.json')return r.fulfill({json:profile==='tamper'?{...manifest,upgradeUrl:'https://example.invalid/x.exe'}:manifest});
    if(u.pathname==='/api/hid/state')return hid===null?r.fulfill({status:503}):r.fulfill({json:{nativeDaemon:true,mainAudio:!old,connected:false,linkAwake:false,sideCfg:{mode:'release'},...hid}});
    if(u.pathname==='/api/firmware/check'){
      const result=answer;
      probes.push([q.method(),q.headers()['x-meow-firmware'],q.headers()['x-meow-session'],q.postData()]);
      if(result?.slow) await new Promise(f=>setTimeout(f,350));
      return (result?r.fulfill({json:result}):r.fulfill({status:503})).catch(()=>{});
    }
    if(u.pathname==='/api/firmware/open'){
      openRequests.push(q.headers());
      assert.equal(q.headers()['x-meow-session'],hid.firmwareSession);
      assert.equal(q.headers()['x-meow-image'],'F2979115');
      assert.equal(q.headers()['x-meow-ticket'],'a'.repeat(32));
      assert.equal(q.headers()['x-meow-launch'],'1');
      assert.equal(q.postData(),null);
      return r.fulfill({json:{opened:true}});
    }
    if(u.pathname==='/api/firmware/prepare'){
      if(q.headers()['x-meow-file-only']==='1'){
        assert.equal(q.headers()['x-meow-launch'],undefined);
        assert.equal(q.headers()['x-meow-image'],undefined);
        assert.equal(q.headers()['x-meow-session'],undefined);
      }else{
        assert.equal(q.headers()['x-meow-image'],'F2979115');
        assert.equal(q.headers()['x-meow-session'],hid.firmwareSession);
      }
      fwRequests.push([q.method(),q.headers()['x-meow-firmware'],q.headers().origin,q.postData()]);
      const code=fwStatus;
      if(code===0)await new Promise(resolve=>setTimeout(resolve,300));
      if(code!==200&&code!==201&&code!==0)return r.fulfill({status:code});
      const body=code===201?fs.readFileSync(process.env.MEOW_TEST_IMAGE):Buffer.alloc(131060);
      return r.fulfill({status:200,contentType:'application/octet-stream',body,headers:{'content-length':String(body.length),...(q.headers()['x-meow-launch']==='1'?{'x-meow-ticket':'a'.repeat(32)}:{})}}).catch(()=>{});
    }
    if(u.pathname==='/api/check-update'||u.pathname==='/api/desktop-update'){
      requests.push([u.pathname,q.method(),q.headers()['x-meow-update'],q.headers().origin]);
      if(profile==='error')return r.fulfill({json:{ok:false}});
      if(profile==='current')return r.fulfill({json:{ok:true,updated:false}});
      info.desktopUpdate='1.5.8';
      if(u.pathname==='/api/desktop-update')info.updating=true;
      return r.fulfill({json:{ok:true,version:'1.5.8',desktop:true}});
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
  if(profile==='modern'){
    hid={connected:true,linkAwake:true,connection:'usb',viaVersion:11,sideSupported:true,sideVersion:'3.1.0',sideBuild:3,
      usbKeyboardId:'VID_320F&PID_5055&REV_0109',firmwareSession:'1'.repeat(32)};
    const state=p.waitForResponse(r=>r.url().includes('/api/hid/state?refresh=1'));
    await p.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
    await (await state).finished();
    await guideButton.click();
    assert.ok(await dlg.locator('#updFirmware').isHidden() && await dlg.locator('#generateBin').isHidden());
    assert.equal(probes.length,0);
    await dlg.locator('#backToUpdate').click();
  }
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
    const generate=dlg.locator('#generateBin'), save=dlg.locator('#saveBin');
    const cases=[{}, {linkAwake:false}, {connection:'rf'}, {connection:'ble'}, {connected:false},
      {viaVersion:0}, {usbKeyboardId:usb}, {sideVersion:'3.1.105',sideBuild:0x4d05}, null];
    for (const fields of cases){
      await update(fields);
      assert.ok(await entry.isHidden() && await generate.isHidden());
    }
    assert.equal(probes.length,0);
    let seq=1;
    const candidate=()=>({usbKeyboardId:'VID_320F&PID_5055&REV_0109',firmwareSession:(seq++).toString(16).padStart(32,'0')});
    const known={status:'eligible',image:'SideHID v3.1.0',version:'00000000',crc:'F2979115'};
    const now={status:'current',image:'Meow RGB v0.4.6',version:'00000000',crc:'671429C6'};
    const unknown={status:'unknown',image:'',version:'00000000',crc:'12340002',serialNumber:'private'};
    const done=()=>p.waitForFunction(()=>!document.querySelector('#openFirmwareGuide').textContent.includes('正在检测'));
    async function connect(reply,fields={}){
      answer=reply;
      const oldCount=probes.length;
      await update({...candidate(),...fields});
      await done();
      assert.equal(probes.length,oldCount+1);
    }
    for(const bad of [{},null,unknown,{...known,crc:'private'},{...now,status:'eligible'}]){
      await connect(bad);
      assert.ok(await entry.isHidden() && await generate.isHidden());
    }
    await connect(unknown,{sideSupported:false,sideBuild:-1,sideVersion:''});
    await guideButton.click();
    await p.evaluate(()=>window.prohibitCopy=false);
    const manual=guide.locator('#prepareFromGuide');
    await manual.click();
    assert.match(await dlg.locator('#prepStatus').textContent(),/未确认/);
    assert.equal(await generate.textContent(),'仅生成文件');
    assert.equal(fwRequests.length,0);
    if(process.env.PREVIEW_DIR)await dlg.screenshot({path:path.join(process.env.PREVIEW_DIR,'file-only.png')});
    if(process.env.MEOW_TEST_IMAGE){
      fwStatus=201;
      const [copyFile]=await Promise.all([p.waitForEvent('download'),generate.click()]);
      assert.ok(fs.readFileSync(await copyFile.path()).equals(fs.readFileSync(process.env.MEOW_TEST_IMAGE)));
      assert.ok(await dlg.locator('#completedGuide').isHidden());
      assert.equal(fwRequests.length,1);fwRequests.length=0;
    }
    await dlg.locator('#backFromPrep').click();
    if(process.env.PREVIEW_DIR)await dlg.screenshot({path:path.join(process.env.PREVIEW_DIR,'unverified.png')});
    const diagnostic=await copy();
    assert.match(diagnostic,/CRC 12340002/);
    assert.ok(!diagnostic.includes(hid.firmwareSession));
    if(process.env.PREVIEW_DIR)await dlg.screenshot({path:path.join(process.env.PREVIEW_DIR,'unknown.png')});
    await dlg.locator('#backToUpdate').click();
    await connect({status:'eligible',image:'Meow RGB v0.4.4',version:'00000000',crc:'7A1501EB'},{sideVersion:'3.1.105',sideBuild:0x4d05});
    assert.ok(await entry.isVisible());
    await connect({status:'eligible',image:'Meow RGB v0.4.5',version:'00000000',crc:'7DED5BBA'},{sideVersion:'3.1.105',sideBuild:0x4d05});
    assert.ok(await entry.isVisible());
    assert.equal(fwRequests.length,0);
    assert.equal(openRequests.length,0);
    await connect(now,{sideVersion:'3.1.105',sideBuild:0x4d05});
    assert.ok(await entry.isHidden());
    assert.match(await guideButton.textContent(),/已是当前版本/);
    await guideButton.click();
    if(process.env.PREVIEW_DIR)await dlg.screenshot({path:path.join(process.env.PREVIEW_DIR,'already.png')});
    await manual.click();
    assert.match(await dlg.locator('#prepStatus').textContent(),/无需重刷/);
    await dlg.locator('#backFromPrep').click();
    assert.match(await copy(),/CRC 671429C6/);
    assert.ok(await generate.isHidden());
    if(process.env.PREVIEW_DIR)await dlg.screenshot({path:path.join(process.env.PREVIEW_DIR,'current-fw.png')});
    await dlg.locator('#backToUpdate').click();
    answer={...known,slow:true};
    await update(candidate());
    await update({connected:false});
    await p.waitForTimeout(450);
    assert.ok(await entry.isHidden());
    await connect({status:'eligible',image:'MQ80 V0109',version:'00000000',crc:'B00C451E'},
      {sideSupported:false,sideVersion:'',sideBuild:-1});
    await entry.click();
    await generate.waitFor();
    assert.match(await dlg.locator('#prepBuild').textContent(),/MQ80 V0109/);
    if(process.env.PREVIEW_DIR)await dlg.screenshot({path:path.join(process.env.PREVIEW_DIR,'baseline.png')});
    await dlg.locator('#backFromPrep').click();
    await connect(known);
    await entry.click();
    await generate.waitFor();
    assert.equal(fwRequests.length,0);
    assert.equal(await save.isHidden(),true);
    if(process.env.PREVIEW_DIR)await dlg.screenshot({path:path.join(process.env.PREVIEW_DIR,'before.png')});
    for (const [code,msg] of [[502,'下载失败'],[409,'已有生成任务'],[422,'校验未通过'],[200,'校验未通过']]){
      fwStatus=code;
      await generate.click();
      await p.waitForFunction(val=>document.querySelector('#prepStatus').textContent.includes(val), msg);
      assert.equal(await save.getAttribute('href'),null);
      assert.equal(await generate.isEnabled(),true);
    }
    await dlg.locator('#backFromPrep').click();
    await entry.click();
    await generate.waitFor();
    assert.equal(fwRequests.length,4);
    fwStatus=0;
    await generate.click();
    await p.waitForFunction(()=>document.querySelector('#generateBin').disabled);
    await generate.evaluate(b=>b.click());
    await dlg.locator('#backFromPrep').click();
    assert.ok(await a.isVisible());
    await connect(now,{sideVersion:'3.1.105',sideBuild:0x4d05});
    assert.ok(await generate.isHidden());
    await p.waitForTimeout(400);
    assert.equal(fwRequests.length,5);
    assert.ok(await save.isHidden());
    await connect(known);
    await entry.click();
    fwStatus=412;
    await generate.click();
    await guide.waitFor();
    assert.ok(await generate.isHidden() && await save.isHidden());
    await dlg.locator('#backToUpdate').click();
    await connect(known);
    await entry.click();
    fwStatus=0;
    await generate.click();
    await update({connection:'rf'});
    await guide.waitFor();
    assert.ok(await generate.isHidden() && await save.isHidden());
    await dlg.locator('#backToUpdate').click();
    await connect(known);
    await entry.click();
    if(process.env.MEOW_TEST_IMAGE){
      fwStatus=201;
      assert.equal(openRequests.length,0);
      assert.equal(await generate.textContent(),'生成并打开升级器');
      const [d]=await Promise.all([p.waitForEvent('download'),dlg.locator('#saveOnly').click()]);
      assert.equal(d.suggestedFilename(),'Meow-Q101-CS836B-V0109-RGB-0.4.6-EXPERIMENTAL.bin');
      assert.ok(fs.readFileSync(await d.path()).equals(fs.readFileSync(process.env.MEOW_TEST_IMAGE)));
      assert.match(await dlg.locator('#prepBuild').textContent(),/671429C6/);
      assert.equal(await dlg.locator('#completedGuide').getAttribute('href'),'https://github.com/zengxun33/meow-q101-driver/blob/v1.5.7/docs/FLASH.md');
      assert.ok(await dlg.locator('#completedGuide').isVisible());
      const [again]=await Promise.all([p.waitForEvent('download'),save.click()]);
      assert.ok(fs.readFileSync(await again.path()).equals(fs.readFileSync(process.env.MEOW_TEST_IMAGE)));
      assert.equal(fwRequests.length,8);
      if(process.env.PREVIEW_DIR)await dlg.screenshot({path:path.join(process.env.PREVIEW_DIR,'done.png')});
      assert.equal(openRequests.length,0);
      await dlg.locator('#backFromPrep').click();
      await entry.click();
      fwStatus=424;
      await generate.click();
      await p.waitForFunction(()=>document.querySelector('#prepStatus').textContent.includes('官方升级器获取或校验失败'));
      assert.equal(openRequests.length,0);
      fwStatus=201;
      await generate.click();
      await p.waitForFunction(()=>document.querySelector('#prepTitle').textContent.includes('已启动升级器'));
      assert.equal(openRequests.length,1);
      assert.ok(await generate.isHidden());
      if(process.env.PREVIEW_DIR)await dlg.screenshot({path:path.join(process.env.PREVIEW_DIR,'opened.png')});
    }
    for(const call of fwRequests)assert.deepEqual(call,['POST','1','http://127.0.0.1:59137',null]);
    await dlg.locator('#backFromPrep').click();
    assert.equal(await save.getAttribute('href'),null);
    assert.equal(requests.length,requestCount);
    for (const [method,header,session,body] of probes) {
      assert.equal(method,'POST');assert.equal(header,'1');assert.match(session,/^[0-9a-f]{32}$/);assert.equal(body,null);
    }
    console.log('PASS firmware detection, stale responses, opt-in, integrity, hot unplug, retry and no duplicates');

    console.log('PASS firmware guide, copy allowlist, clipboard fallback, sleep, disconnect, firmware state, no update writes');
  }
  if(profile==='pending'||profile==='web'||profile==='offline'){
    await guideButton.click();
    assert.ok(await dlg.locator('#prepareFromGuide').isHidden());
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
  if(profile!=='current')assert.deepEqual(fwRequests,[]);
  assert.deepEqual(errors,[]);
  console.log('PASS',profile);
  await p.close();
 }
 } finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
