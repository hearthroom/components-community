import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { browser, skip } from '../../../game-core/test/support/chrome.mjs';

test('standard input reaches the same actions and respects focus, dialogs and rebinding', { skip }, async t => {
  const b = await browser();
  t.after(() => b.close());
  const page = await b.page('about:blank');
  const code = readFileSync(new URL('../../dist/index.mjs',import.meta.url)).toString('base64');
  assert.equal(await page.run(`(async ()=>{
    const {createVirtualInput}=await import('data:text/javascript;base64,${code}');
    document.body.innerHTML='<main tabindex="-1"><textarea>draft</textarea></main><dialog>platform</dialog>';
    const field=document.querySelector('main');
    field.focus();
    window.pad={index:0,id:'DualSense',connected:true,mapping:'standard',axes:[0,0],buttons:[]};
    Object.defineProperty(navigator,'getGamepads',{value:()=>[pad]});
    window.events=[];
    window.input=createVirtualInput({container:field,storageKey:'test',autoOnly:true,
      actions:{walk:{type:'axis2d',label:'Walk',touch:'joystick'}, use:{type:'button',keys:['KeyE'],label:'Use',touch:{kind:'button'}},back:{type:'button',keys:['Escape'],label:'Back'}},
      gamepad:{axis:'walk',buttons:{use:'accept',back:'cancel'}}});
    input.on('action',e=>{if(e.pressed) events.push(e.action)});
    window.tick=async(i=-1,x=0)=>{
      pad.axes=[x,0]; pad.buttons=Array.from({length:17},(_,j)=>({pressed:i===j}));
      await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done())));
    };
    window.tap=async i=>{await tick(i); await tick()};
    await tap(0); return input.scheme;
  })()`),'gamepad');
  assert.deepEqual(await page.run('events'),['use']);
  assert.equal(await page.run("document.querySelector('.hr-vi-keys').innerText.includes('×')"),true);
  const act = body => page.run('(async()=>{'+body+'})()');
  assert.deepEqual(await act(`
    const dlg=document.querySelector('dialog');
    await tick(-1,1); const moving=input.axis('walk').x; dlg.showModal();
    await tick(0,1); dlg.close(); await tick(0,1);
    return [moving,input.axis('walk').x,events.length]`),[1,0,1]);
  assert.deepEqual(await act(`
    await tick(); const box=document.querySelector('textarea'); box.focus();
    await tap(0); await tap(1);
    return [box.value,document.activeElement===box,events.length]`),['draft',false,1]);
  assert.deepEqual(await act(`
    input.openSettings(); await tick(); await tap(13); await tap(0); await tap(2); await tap(1);
    await tap(2); return [input.padHint('use').label,events.length,!!document.querySelector('.hr-vi-layer')]`),['□',2,false]);
  assert.deepEqual(await act(`
    const dirs=[];
    const off=input.on('navigate',e=>dirs.push(e.dir));
    await tick(-1,1);
    pad.connected=false;
    await tick();
    await new Promise(done=>setTimeout(done,400));
    pad.connected=true;
    await tick();
    await tick(-1,.48);
    await tick(-1,.48);
    await tick();
    await tick(-1,1);
    await tick(); off();
    return dirs;
  `),['right','right']);
  assert.deepEqual(await act(`
    const touch = (el,type,id) => el.dispatchEvent(new PointerEvent(type,{pointerType:'touch',pointerId:id,bubbles:true}));
    const main = document.querySelector('main'), btn=document.querySelector('.hr-vi-btn');
    btn.setPointerCapture=()=>{};
    touch(main,'pointerdown',41); touch(btn,'pointerdown',42); await tick();
    await tick(2,1); touch(main,'pointerup',41); touch(btn,'pointerup',42);
    const state=[input.pressed('use'),input.axis('walk').x];
    await tick(); events.length=0; return state;`),[true,1]);
  assert.deepEqual(await act(`
    document.querySelector('main').dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,pointerType:'touch'}));
    const first=input.scheme;
    await tap(2); const second=input.scheme;
    document.querySelector('main').dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,pointerType:'mouse'}));
    input.destroy(); await tap(2); return [first,second,input.scheme,events.length]`),['touch','gamepad','kbm',1]);
});
