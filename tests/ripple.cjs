const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {chromium}=require('playwright-core');
(async()=>{
 const browser=await chromium.launch({headless:true,executablePath:'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',args:['--disable-background-networking','--no-first-run','--enable-unsafe-swiftshader']});
 const p=await browser.newPage({viewport:{width:1366,height:850},serviceWorkers:'block'});
 p.setDefaultTimeout(12000);
 const errors=[],writes=[],blocked=[];
 const state={nativeDaemon:true,mainAudio:true,connected:true,linkAwake:true,sideCfg:{mode:'release'},sideSupported:true,sideVersion:'3.1.105',sideBuild:0x4d05,sideNativeEffects:true,batteryPercent:88,viaVersion:11,viaEffect:6,viaBrightness:9,viaHue:134,viaSat:179,viaSpeed:2,ripple045:true,connection:'usb'};
 let fail=false;
 const info={version:'1.5.6',host:'STARBUFF_Q101_Driver.exe',nativeHid:true,desktopVersion:'1.5.6',manualUpdate:true,firmwareTarget:'0.4.5',firmwareCheck:1,firmwareWindow:1};
 p.on('pageerror',err=>{errors.push(err.message);console.error(err.message)});
 await p.addInitScript(()=>{delete Navigator.prototype.hid;});
 await p.route('**/*',async r=>{
   const q=r.request(),u=new URL(q.url()),url=u.pathname;
   if(u.host!=='127.0.0.1:4179')return r.abort();
   if(url==='/')return r.fulfill({path:path.join(__dirname,'../STARBUFF_Q101_WebDriver.html'),contentType:'text/html; charset=utf-8'});
   if(url==='/api/version'||url==='/version.json')return r.fulfill({json:info});
   if(url==='/api/hid/state')return r.fulfill({json:state});
   if(url==='/api/hid/packet'){
     const packet=Buffer.from(q.postDataJSON().hex,'hex');
     if([7,9].includes(packet[0])){
       writes.push(packet.toString('hex').slice(0,14));
       if(packet[0]===7&&packet[2]===2)state.viaEffect=packet[3];
       if(packet[2]===4&&packet[5]===77){
         if(packet[6]===73){
           if(fail)return r.fulfill({json:{ok:false}});
           state.viaEffect=21;
           packet[31]=169;
         }else if(packet[6]===82)packet[31]=167;
       }
     }
     return r.fulfill({json:{ok:true,hex:packet.toString('hex')}});
   }
   if(url==='/api/main-audio'||url==='/api/hid/sidebar'||url==='/api/window/tray')return r.fulfill({json:{ok:true}});
   if(url!=='/favicon.ico')blocked.push(url);
   return r.abort();
 });
 const list=p.locator('#lightModeGrid .mode-btn');
 const mode=name=>p.locator('#lightModeGrid [title="'+name+'"]');
 const color=name=>p.locator('#paletteGrid [title="'+name+'"]');
 const shot=async name=>p.screenshot({path:path.join(__dirname,'../dist/compile/'+name+'.png'),timeout:15000});
 try{
   await p.goto('http://127.0.0.1:4179/',{waitUntil:'domcontentloaded'});
   await p.waitForTimeout(750);
   if(await p.locator('#btnSplashStart').isVisible())await p.locator('#btnSplashStart').click({force:true});
   await p.waitForTimeout(1150);
   console.log(await list.allTextContents(),await p.locator('#paletteGrid button').evaluateAll(els=>els.map(e=>e.title)));
   console.log('boot',writes,blocked,errors);
   assert.equal(await list.count(),22);
   await mode('反向涟漪').click();
   await p.waitForTimeout(900);
   await shot('ripple-ui');
   console.log('selected',writes,errors);
   assert.deepEqual(writes,['07030486b34d49']);
   assert.equal(await p.locator('#btnCheckHotUpdate').isVisible(),true);
   const active=()=>p.locator('#lightModeGrid .active').textContent();
   const adjust=async(id,n)=>{
     await p.locator('#'+id).evaluate((e,n)=>{e.value=n;e.dispatchEvent(new Event('input',{bubbles:true}));},n);
     await p.waitForTimeout(230);
   };
   await p.keyboard.press('g');
   await p.keyboard.press('a');
   await p.keyboard.press('z');
   await p.waitForTimeout(290);
   assert.equal(writes.length,1);
   await color('紫色').click();await p.waitForTimeout(350);
   await color('纯白').click();await p.waitForTimeout(350);
   await color('炫彩').click();await p.waitForTimeout(350);
   await adjust('rngBrightness',5);
   await adjust('rngSpeed',4);
   await p.waitForTimeout(760);
   console.log('settings',writes);
   assert(writes.includes('07030400ff4d52'));
   assert(writes.some(v=>v.startsWith('070304')&&v.slice(8,10)==='00'));
   assert(writes.some(v=>v.startsWith('07030105')));
   assert(writes.some(v=>v.startsWith('07030304')));
   assert(!writes.some(v=>v.startsWith('09')||v.startsWith('07030215')));
   assert.equal(await active(),'反向涟漪');
   await mode('蛇形穿梭').click();await p.waitForTimeout(740);
   assert(writes.some(v=>v.startsWith('0703020c')));
   assert.equal(await active(),'蛇形穿梭');
   await mode('单键涟漪').click();await p.waitForTimeout(790);
   assert(writes.some(v=>v.startsWith('07030208')));
   assert(writes.some(v=>v.startsWith('0903')));
   fail=true;
   await mode('反向涟漪').click();
   await p.waitForFunction(()=>document.querySelector('#lightModeGrid .active')?.textContent==='单键涟漪');
   fail=false;
   const before=writes.length;
   state.ripple045=false;
   await p.waitForFunction(()=>!document.querySelector('#lightModeGrid [title="反向涟漪"]'));
   assert.equal(await list.count(),21);
   assert.equal(writes.length,before);
   state.ripple045=true;state.connection='rf';state.viaEffect=21;
   await mode('反向涟漪').waitFor();
   assert.equal(await active(),'反向涟漪');
   assert.equal(writes.length,before);
   assert.deepEqual(errors,[]);
   assert.deepEqual(blocked,[]);
   console.log('PASS native mock: 22 modes, held colour, sliders, no key or save traffic, snake + stone, failure, 044 hidden, 045 RF restored');
 }catch(e){
   await shot('browser-failure').catch(()=>{});
   throw e;
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1;});