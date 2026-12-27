import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { createPlatformBridge } from '../dist/index.mjs';
import { attachUnityStage } from '../src/platform.mjs';

function fixture() {
  const seen = [], packets = [], ac = new AbortController(), root = {};
  const ctx = { root, signal:ac.signal, epoch:1, canvas:{
    addEventListener(name,fn) { this[name]=fn; },
    getBoundingClientRect:()=>({left:10,top:15,width:200,height:100}),
  }};
  let bridge, dom, tap;
  const record = name => (...args)=>{ seen.push([name,...args]); return true; };
  const createBridge = config=>{
    bridge=config;
    return {bridgeVersion:1, ...Object.fromEntries(['call','cancel','subscribe','unsubscribe','pause','resume','clear']
      .map(n=>[n,record(n)]))};
  };
  const createText = config=>{
    dom=config;
    return Object.fromEntries(['show','hide','open','close','destroy'].map(n=>[n,record(n)]));
  };
  const api=attachUnityStage({},ctx,packet=>{
    packets.push(packet);
    if (packet.kind==='stage:tap') tap?.();
  },createBridge,createText);
  const lib={};
  const code=readFileSync(new URL('../templates/Starter/Packages/ai.sukisuki.hearthroom/Runtime/Plugins/WebGL/Hearthroom.jslib',import.meta.url),'utf8');
  const Module={canvas:ctx.canvas};
  vm.runInNewContext(code,{mergeInto:Object.assign,LibraryManager:{library:lib},Module,UTF8ToString:s=>s});
  return { api,ctx,seen,packets,close:()=>ac.abort(),invoke:(op,id=0,key='',json='{}',flags=0)=>lib.HearthroomStage(op,id,key,json,flags),
    get bridge(){return bridge;},get dom(){return dom;},
    click(fn, isTrusted=true){tap=fn;ctx.canvas.click({clientX:110,clientY:65,isTrusted});tap=null;} };
}

test('canvas plugin uses native taps synchronously, preserves JSON and forwards cancellation and lifecycle',()=>{
  const f=fixture();
  assert.equal(f.invoke('version'),1);
  const json='{"id":"guide","vars":{"line":"燈塔"}}';
  f.click(()=>assert.fail('synthetic tap'),false);
  f.click(()=>assert.equal(f.invoke('call',1,'context.run',json,1),1));
  assert.deepEqual(f.packets,[{kind:'stage:tap',x:.5,y:.5}]);
  assert.deepEqual(f.seen,[['call',1,'context.run',json,true,{managed:false}]]);
  f.invoke('call',2,'batch.open','{"options":{"maxCharge":1,"idempotencyKey":"k"}}',2);
  assert.deepEqual(f.seen[1].slice(-2),[false,{managed:true}]);
  f.bridge.notify({op:'delta',id:1,piece:'塔',text:'燈塔'});
  assert.deepEqual(f.packets.at(-1),{kind:'stage:delta',id:1,piece:'塔',text:'燈塔'});
  assert.equal(f.invoke('cancel',1),1);
  f.bridge.notify({op:'done',id:1,ok:false,code:'RATE_LIMITED',data:{retryAfter:1},json:'null'});
  assert.deepEqual(f.packets.at(-1),{kind:'reply',id:1,ok:false,code:'RATE_LIMITED',data:'{"retryAfter":1}',json:'null'});
  f.api.pause();f.api.resume();f.ctx.epoch++;
  const count=f.packets.length;
  f.close();
  f.bridge.notify({op:'event',name:'generation:phase',json:'null'});
  assert.equal(f.packets.length,count);
  assert.equal(f.bridge.active(),false);
  assert.equal(f.invoke('version'),0);
  assert.deepEqual(f.seen.slice(2),[['cancel',1],['pause'],['resume'],['clear']]);
});

test('text focus belongs to this mount. Callbacks use plain data and are inert on unload',()=>{
  const f=fixture();
  assert.equal(f.invoke('open',0,'','{"value":"燈塔","position":"bottom"}'),1);
  assert.equal(f.dom.root,f.ctx.root);
  f.dom.onEditing(true);f.dom.onEvent({type:'submit',value:'玩家'});
  assert.equal(f.ctx.canvas.hearthroomEditing,true);
  assert.deepEqual(f.packets,[{kind:'stage:editing',flag:true},{kind:'stage:text',name:'submit',text:'玩家'}]);
  f.invoke('show',0,'','{"text":"<b>霧鯨</b>"}');
  f.invoke('hide');f.invoke('close');
  assert.equal(f.invoke('constructor'),0);
  assert.equal(f.invoke('show',0,'','{'),0);
  f.close();f.dom.onEvent({type:'change',value:'late'});
  assert.equal(f.packets.length,2);
  assert.deepEqual(f.seen,[['open',{value:'燈塔',position:'bottom'}],['show',{text:'<b>霧鯨</b>'}],['hide'],['close'],['clear'],['destroy']]);
  assert.equal(f.ctx.canvas.hearthroomEditing,undefined);
});

test('legacy room snapshots and public events share one subscription with independent release',async()=>{
  const f=fixture(), events=[];
  f.api.rooms(['room:data'],(name,value)=>events.push([name,value]));
  f.invoke('subscribe',0,'room:data');
  f.bridge.notify({op:'event',name:'room:data',json:'{"key":"one"}'});
  assert.deepEqual(f.packets.at(-1),{kind:'stage:event',name:'room:data',json:'{"key":"one"}'});
  f.invoke('unsubscribe',0,'room:data');
  f.bridge.notify({op:'event',name:'room:data',json:'{"key":"two"}'});
  assert.equal(events.length,2);
  assert.equal(f.packets.length,1);
  assert.deepEqual(f.seen,[['subscribe','room:data']]);
  const request=f.api.legacy('room.join',{code:'ABCDE23456'});
  const [,id,method,raw]=f.seen.at(-1);
  assert.equal(method,'room.join');assert.equal(JSON.parse(raw).code,'ABCDE23456');
  f.bridge.notify({op:'done',id,ok:true,json:'{"self":"one"}'});
  assert.deepEqual(await request,{self:'one'});
  assert.equal(f.packets.length,1);
  f.close();
});

test('a same-conversation save restore keeps a late managed batch owned until unload',async()=>{
  const ac=new AbortController(), deferred=Promise.withResolvers(), closes=[], sent=[];
  const ctx={canvas:new EventTarget(),epoch:0,signal:ac.signal};
  const sdk={on(){},capabilities:()=>({contexts:true}),batch:{
    open:()=>deferred.promise,
    close(batchId){closes.push(batchId);return {batchId,status:'closed',settled:true};}
  }};
  const api=attachUnityStage(sdk,ctx,p=>sent.push(p),createPlatformBridge);
  assert.equal(api.request('call',1,'batch.open','{"options":{"maxCharge":2,"idempotencyKey":"same"}}',2),1);
  ctx.epoch++;
  api.reset();
  deferred.resolve({batchId:'one',maxCharge:2});
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(sent.at(-1)?.ok,true);
  assert.deepEqual(closes,[]);
  ac.abort();
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(closes,['one']);
});
