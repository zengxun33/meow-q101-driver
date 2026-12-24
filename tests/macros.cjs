// Run only the shipped macro functions against a memory-backed VIA device.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const s = fs.readFileSync(path.join(__dirname,'../STARBUFF_Q101_WebDriver.html'),'utf8');
function block(first,last) {
  const begin=s.indexOf(first),end=s.indexOf(last,begin+1);
  assert(begin>=0 && end>begin,first);
  return s.slice(begin,end);
}
const code = [
  block('const VIA_MACRO_BASE = ','  const BINDING_LIBRARY'),
  block('const VIA_REMAP_LAYER = ','\n'),
  block('const VIA_BASIC_NAME_TO_KC = ','\n  };')+'\n  };',
  block('function parseUserBindingInput(seqRaw)', '  async function syncViaKeymapFromHardware'),
  block('async function applyHardwareKeyBinding(', '  function renderBindingGrid()')
].join('\n');
const mockSource = [
 'const firmwareSession="test",SIDE_HW={connection:"rf"},viaHidDevice=null,nativeDaemonMode=true,nativeLinkAwake=true;',
 'const viaMacroMeta={}, STATE={ripples:[]},isHardwareConnected=()=>true;',
 'function saveViaMacroMeta(){} function playKeySound(){} function updateSelectedKeyUI(){} function renderBindingGrid(){} function renderRemappedList(){}',
 'return {parseUserBindingInput,applyHardwareKeyBinding,viaMacroMeta};'
].join('\n');
const init = new Function('sendViaPacket','showGlassToast','performance',code+'\n'+mockSource);
async function fixture(name,raw,options={}) {
  const keys=Buffer.alloc(1024);
  const writes=[],alerts=[];
  keys.writeUInt16BE(0x45,24);
  if(options.otherLayer)keys.writeUInt16BE(0x7704,512);
  if(options.full)for(let i=0;i<14;i++)keys.writeUInt16BE(0x7704+i,512+i*2);
  const key={matrixRow:0,matrixCol:12,label:'F12',defaultKc:69,hwKc:69};
  let staging;
  const send=async(p,current)=>{
    if(current&&!current())return null;
    const out=Buffer.alloc(32);
    out.set(p);
    const offset=p[1]*256+p[2];
    if(p[0]===14 || p[0]===18){
      if(options.disconnect&&p[0]===18)return null;
      (p[0]===14?raw:keys).copy(out,4,offset,offset+p[3]);
    }else if(p[0]===15){
      writes.push(p);
      if(offset===511 && p[4]===255)staging=Buffer.alloc(512);
      else if(offset===511 && p[4]===0){
        assert(staging);raw=staging;staging=null;
        if(options.corrupt)raw[2]^=1;
      }else{
        assert.equal(p[3],28);
        assert.equal(p.length,32);
        staging.set(p.slice(4),offset);
      }
    }else{
      assert.equal(p[0],5);
      assert.deepEqual(p.slice(1,4),[0,0,12]);
      writes.push(p);
      if(!options.keyMismatch)keys.set(p.slice(4),24);
    }
    return out;
  };
  const handler=init(send,x=>alerts.push(x),{now:()=>0});
  const input=handler.parseUserBindingInput('qz');
  assert.deepEqual(input,{kind:'macro',bytes:[113,122]});
  const result=await handler.applyHardwareKeyBinding(key,{short:'TEST',label:'qz',kc:0x7704},input.bytes);
  if(options.fail){
    assert.equal(result,false);
    assert.equal(key.hwKc,69);
    assert.equal(keys.readUInt16BE(24),69);
    assert.equal(Object.keys(handler.viaMacroMeta).length,0);
    if(!options.corrupt&&!options.keyMismatch)assert.equal(writes.length,0);
  }else{
    const slot=options.otherLayer?3:2;
    assert.equal(result,true);
    assert.equal(keys.readUInt16BE(24),0x7702+slot);
    assert.equal(key.hwKc,0x7702+slot);
    assert.deepEqual(writes[0],[15,1,255,1,255]);
    assert.deepEqual(writes.at(-2),[15,1,255,1,0]);
    const slots=raw.toString('latin1').split('\0');
    assert.equal(slots[slot],'qz');
    if(options.preserved)assert.equal(slots[0],options.preserved);
    if(options.standard)assert.deepEqual(writes,[[15,1,255,1,255],[15,0,0,28,0,0,113,122,...Array(24).fill(0)],[15,1,255,1,0],[5,0,0,12,119,4]]);
  }
  assert.equal(alerts.length,1);
  console.log('PASS',name);
}
(async()=>{
  for(const fill of [0,255])await fixture('physical F12 qz packet match '+fill,Buffer.alloc(512,fill),{standard:true});
  await fixture('other layer reserved',Buffer.alloc(512),{otherLayer:true});
  await fixture('full slots',Buffer.alloc(512),{full:true,fail:true});
  const long=Buffer.alloc(512);long.fill(97,0,494);
  await fixture('full 512-byte buffer, final overlapping packet',long,{preserved:'a'.repeat(494)});
  const overflow=Buffer.alloc(512);overflow.fill(97,0,495);
  await fixture('no truncation',overflow,{fail:true});
  await fixture('incomplete original',Buffer.alloc(512,97),{fail:true});
  for(const k of ['corrupt','disconnect','keyMismatch'])await fixture(k,Buffer.alloc(512),{fail:true,[k]:true});
})().catch(e=>{console.error(e);process.exitCode=1});
