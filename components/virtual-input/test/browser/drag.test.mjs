import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { browser, skip } from '../../../game-core/test/support/chrome.mjs';

test('optional drag and keyboard routing', { skip }, async t => {
  const b = await browser();
  t.after(() => b.close());
  const page = await b.page('about:blank');
  const code = readFileSync(new URL('../../dist/index.mjs', import.meta.url)).toString('base64');
  assert.equal(await page.run(`(async () => {
    const {createVirtualInput} = await import('data:text/javascript;base64,${code}');
    const field = document.body;
    field.style.margin = 0;
    field.style.width = '400px';
    field.style.height = '600px';
    window.allow = true;
    window.input = createVirtualInput({
      container: field, storageKey:'test', autoOnly:true,
      acceptKey: e => !e.ctrlKey && e.code !== 'Tab',
      touchLayout:{dragStick:{thresholdPx:10, region:'all', accept:(start,e)=>allow && start.target === field && e.pointerId === start.pointerId}},
      actions:{walk:{type:'axis2d',label:'Walk',touch:'joystick',keys:{up:'KeyW',left:'KeyA',right:'KeyD',down:'KeyS'}}, bag:{type:'button',label:'Bag',keys:['KeyB']}}
    });
    window.key = (type,ctrlKey=false)=>window.dispatchEvent(new KeyboardEvent(type,{code:'KeyD',ctrlKey,cancelable:true}));
    window.touch = (type,x=310,id=1)=>field.dispatchEvent(new PointerEvent(type,{bubbles:true,pointerType:'touch',isPrimary:id===1,pointerId:id,clientX:x,clientY:50}));
    window.moving = ()=>input.axis('walk').x > 0;
    window.visibleStick = ()=>!!document.querySelector('.hr-vi-stick--active:not([hidden])');
    return true;
  })()`), true);

  await t.test('an ignored keydown leaves the browser alone and keyup always releases', async () => {
    assert.deepEqual(await page.run("[key('keydown',true),moving(),key('keyup'),key('keydown'),moving(),key('keyup',true),moving()]"), [true,false,true,false,true,true,false]);
  });
  await t.test('a tap and a rejected drag never activate the stick', async () => {
    assert.deepEqual(await page.run("touch('pointerdown'); touch('pointermove',319); [moving(),visibleStick()]"), [false,false]);
    assert.equal(await page.run("touch('pointerup'); allow=false; touch('pointerdown'); touch('pointermove',380); allow=true; touch('pointermove',390); moving()"), false);
  });
  await t.test('the whole field works and no stale pointer resumes after interruption', async () => {
    for (const interrupt of ["window.dispatchEvent(new Event('blur'))", "Object.defineProperty(document,'hidden',{value:true,configurable:true}); document.dispatchEvent(new Event('visibilitychange')); delete document.hidden", "input.openSettings(); input.closeSettings()", "input.setEnabled(false); input.setEnabled(true)", "touch('pointercancel')", "key('keydown'); key('keyup')", "touch('pointerdown',330,2)"]) {
      assert.deepEqual(await page.run("touch('pointerup'); touch('pointerdown'); touch('pointermove',380); [moving(),visibleStick()]"), [true,true]);
      assert.deepEqual(await page.run(interrupt + "; touch('pointermove',390); [moving(),visibleStick()]"), [false,false], interrupt);
    }
  });
  await t.test('automatic scheme still offers rebinding and a safe snapshot', async () => {
    assert.equal(await page.run("touch('pointerup'); touch('pointerdown'); input.openSettings(); !!document.querySelector('.hr-vi-keycap') && !document.querySelector('.hr-vi-panel__body').innerText.includes('Auto')"), true);
    assert.equal(await page.run("input.bindings().walk.up[0]='KeyL'; input.bindings().walk.up[0]"), 'KeyW');
  });
  await t.test('a refused binding cannot replace a usable key', async () => {
    assert.equal(await page.run("document.querySelector('.hr-vi-keycap').click(); dispatchEvent(new KeyboardEvent('keydown',{code:'Tab',cancelable:true})); input.bindings().walk.up[0]"), 'KeyW');
    await page.run("dispatchEvent(new KeyboardEvent('keydown',{code:'Escape'}))");
  });
  await t.test('an empty alternate cannot take the last key from another action', async () => {
    assert.equal(await page.run("input.openSettings(); document.querySelectorAll('.hr-vi-keycap')[1].click(); dispatchEvent(new KeyboardEvent('keydown',{code:'KeyB'})); document.querySelectorAll('.hr-vi-conflict button:not(:disabled)').length"),1);
    assert.deepEqual(await page.run('input.bindings().bag'), ['KeyB']);
  });
});
