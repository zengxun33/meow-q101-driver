const fs=require('node:fs'),assert=require('node:assert/strict'),path=require('node:path');
const s=fs.readFileSync(path.join(__dirname,'../STARBUFF_Q101_WebDriver.html'),'utf8');
const state={ripples:[],viaSpeed:2};
const fn=new Function('STATE',s.slice(s.indexOf('  const INVERSE_CURVE ='),s.indexOf('  function triggerKeyPress('))+'\nreturn inverseLevel;')(state);
const keys=[];
s.split('const RAW_ROWS = [')[1].split('];')[0].split('],').forEach((ln,row)=>{
 let u=0;
 for (const m of ln.matchAll(/\{ label: .*? w: ([\d.]+),\s+m:/g)){
    const w=Number(m[1]);keys.push({row,uCenter:u+w/2});u+=w;
 }
});
assert.equal(keys.length,84);
const col=k=>Math.min(15,Math.floor(k.uCenter));
function value(ms){
 function bell(peak,up,down){
   const q=(ms-peak)/(ms<peak?up:down);return Math.abs(q)>=1?0:(1+Math.cos(Math.PI*q))/2;
 }
 return Math.round(128*(0.36*bell(68,68,87)+0.055*bell(246,85,98)-0.075*bell(160,60,67)));
}
let total=0;
for(let speed=0;speed<5;speed++){
 state.viaSpeed=speed;
 for(let i=0;i<keys.length;i++){
  const key=keys[i];
  state.ripples=[{row:key.row,column:col(key),startTime:200}];
  for(const k of keys)for(const tick of [0,3,8,16,23,33,40,50,66,89,99,115,130]){
    const dist=[Math.abs(key.row-k.row),Math.abs(col(key)-col(k))].sort((a,b)=>a-b);
    const time=tick-Math.ceil((dist[1]+dist[0]/2)*(5-speed));
    const expected=1-(time>=0&&time<42?value(time*8.192):0)/128;
    assert.equal(fn(k,200+(tick+0.01)*8.192),expected);
    total++;
  }
 }
}
state.ripples=Array(8).fill({row:3,column:6,startTime:0});
assert.equal(fn(keys[51],67),72/128);
assert.equal(fn(keys[51],160),138/128);
assert.equal(fn(keys[51],1200),1);
console.log('PASS UI preview,',total,'samples, all origins, all speeds, overlapping trough and return');