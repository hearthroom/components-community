import test from 'node:test';
import assert from 'node:assert/strict';
import { createInputCore } from '../src/core.mjs';
import { createPad, padFamily, padButton, menuStep } from '../src/gamepad.mjs';

// Synthetic names with USB pairs from Chromium's device/gamepad/gamepad_id_list.cc
// https://chromium.googlesource.com/chromium/src/+/main/device/gamepad/gamepad_id_list.cc
// Positions: https://www.w3.org/TR/gamepad/#remapping
const samples = [
  ['Xbox 360 Controller (STANDARD GAMEPAD Vendor: 045e Product: 028e)', 'xbox', 0, 'A', 'B', 'X', 'Y'],
  ['054c-0ce6-Wireless Controller', 'playstation', 0, '×', '○', '□', '△'],
  ['Pro Controller (STANDARD GAMEPAD Vendor: 057e Product: 2009)', 'nintendo', 1, 'A', 'B', 'Y', 'X'],
  ['Wireless Controller', 'generic', 0, '↓', '→', '←', '↑'],
];
function sample(id, down=[], axes=[0,0], index=0) {
  return { id, connected:true, index, mapping:'standard', axes,
    buttons:Array.from({length:17}, (_,i)=>({pressed:down.includes(i)})) };
}
function setup(store) {
  const actions={move:{type:'axis2d',label:'Go'}, use:{type:'button',keys:['KeyE'],label:'Use'}, back:{type:'button',keys:['Escape'],label:'Back'}};
  const core=createInputCore({ actions, storage:store, storageKey:'test' });
  const events=[];
  core.on('action',e=>events.push([e.action,e.pressed]));
  const pad=createPad(core,{axis:'move',buttons:{use:'accept',back:'cancel'}});
  return {core,pad,events};
}
for(const [id,family,confirm,yes,no,west,north] of samples) test(family+' follows positions and sends one edge per press',()=>{
  assert.equal(padFamily(id),family);
  const {core,pad,events}=setup();
  const down=sample(id,[confirm,12,15]);
  pad.update([down]); pad.update([down]);
  assert.equal(core.scheme,'gamepad');
  assert.equal(pad.hint('use').label,yes);
  assert.equal(pad.hint('back').label,no);
  assert.equal(padButton(family,2).label,west);
  assert.equal(padButton(family,3).label,north);
  assert.ok(pad.hint('use').icon);
  assert.equal(core.axis('move').magnitude,1);
  assert.ok(core.axis('move').x>0 && core.axis('move').y<0);
  pad.update([sample(id)]); pad.update([down]); pad.update([]);
  assert.deepEqual(events,[['use',true],['use',false],['use',true],['use',false]]);
  assert.equal(core.axis('move').magnitude,0);
  assert.equal(core.scheme,'kbm');
});
test('drift, unknown mapping, second controller, keyboard takeover and neutral after blur',()=>{
  const {core,pad,events}=setup();
  const a=sample(samples[0][0],[0],[.8,0]), b=sample(samples[2][0],[1],[0,1],1);
  pad.update([{...a,mapping:''},sample(b.id,[],[.1,-.1],1)]);
  assert.equal(core.scheme,'kbm');
  pad.update([a,sample(b.id,[],[],1)]); pad.update([a,b]); pad.update([a,b]);
  assert.equal(pad.family,'nintendo');
  assert.equal(core.axis('move').y,1);
  core.keyDown('KeyE'); pad.update([a,b]);
  assert.equal(core.scheme,'kbm');
  assert.ok(core.pressed('use'));
  core.keyUp('KeyE'); pad.reset();
  const count=events.length;
  pad.update([a,b]); pad.update([a,b]);
  assert.equal(events.length,count);
  assert.equal(core.axis('move').magnitude,0);
  pad.update([sample(a.id)]); pad.update([a]);
  assert.equal(core.scheme,'gamepad');
  assert.ok(core.axis('move').x>0);
  pad.update([]); pad.update([a]);
  assert.equal(core.axis('move').x,0);
});
test('swap keeps the other action reachable, persists by family, reset restores defaults',()=>{
  let saved;
  const store={get:()=>saved,set:(_,s)=>saved=s};
  const {pad,core}=setup(store);
  const use=sample(samples[0][0],[0]);
  pad.update([use]);
  assert.equal(pad.bind('use',1),true);
  assert.equal(core.pressed('use'),false);
  assert.equal(pad.hint('back').index,0);
  assert.equal(pad.bind('back',16),false);
  const next=setup(store);
  next.pad.update([use]);
  assert.ok(next.core.pressed('back'));
  next.pad.update([sample(samples[2][0],[1],[],1)]);
  assert.ok(next.core.pressed('use'));
  next.core.resetBindings();
  assert.equal(setup(store).pad.customized(),false);
});
test('menu holds repeat after a delay, release rearms, noise stays still',()=>{
  const step=menuStep();
  assert.deepEqual([0,50,390,420,580].map(t=>step(0,1,t)),['down',null,'down',null,'down']);
  assert.equal(step(0,.09,601),null);
  assert.equal(step(-.7,0,602),'left');
});

test('taking control with the stick cannot submit an old held button again',()=>{
  const {pad,events}=setup();
  const a=sample('Xbox',[0]), b=sample('DualSense',[1],[],1);
  pad.update([a]); pad.update([a,b]);
  pad.update([{...a,axes:[1,0]},b]);
  assert.equal(events.filter(([name,on])=>name==='use' && on).length,1);
  pad.update([sample(a.id),b]); pad.update([a,b]);
  assert.equal(events.filter(([name,on])=>name==='use' && on).length,2);
});
test('unplug during suspension brings back touch controls',()=>{
  const {core,pad}=setup();
  core.noteInput('touch');
  pad.update([sample('Xbox',[0])]); pad.reset(); pad.update([]);
  assert.equal(core.scheme,'touch');
});

for (const source of ['another pad','keyboard','new slot']) test(source + ': wait for center before using an inherited direction',()=>{
  const {pad,core}=setup();
  const a=sample('Xbox',[0],[1,0]), b=sample('DualSense',[1],[0,0],1);
  pad.update([sample(a.id)]); pad.update([a]);
  assert.equal(core.axis('move').x,1);
  if (source==='another pad') pad.update([a,b]);
  if (source==='keyboard') { core.keyDown('KeyE'); core.keyUp('KeyE'); }
  if (source==='new slot') pad.update([]);
  const slot=source==='new slot'?3:0;
  pad.update([sample(a.id,[0,2],[1,0],slot)]);
  assert.equal(core.axis('move').x,0);
  pad.update([sample(a.id,[],[0,-1],slot)]);
  assert.equal(core.axis('move').magnitude,0);
  pad.update([sample(a.id,[],[0,0],slot)]);
  pad.update([sample(a.id,[15],[0,0],slot)]);
  assert.equal(core.axis('move').x,1);
});
