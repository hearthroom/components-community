// Real touch, mouse, keyboard, and assistive activation checks in headless Chrome.
// Runs in CI or with BROWSER_TESTS=1. Optionally writes screenshots to SHOT_DIR.
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { browser, skip } from '../../../game-core/test/support/chrome.mjs';
import { sleep } from '../../../game-core/test/support/tabs.mjs';

const PAGE = `<!doctype html>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<style>
  body { margin: 0; font: 16px/1.4 system-ui, sans-serif; background: #16181f; color: #f5f5f7; }
  #stage { position: relative; width: 390px; height: 640px; padding: 16px; box-sizing: border-box; }
  #surface { position: absolute; left: 24px; right: 24px; bottom: 48px; }
  #modal { position: absolute; left: 24px; right: 24px; bottom: 48px; background: #232735; border: 2px solid #f0b429; border-radius: 12px; padding: 12px; }
  #modal[hidden] { display: none; }
  button { width: 100%; height: 52px; font: 600 16px system-ui, sans-serif; border-radius: 10px; border: 0; cursor: pointer; }
  #openBtn { background: #3b82f6; color: #fff; }
  #confirmBtn { background: #f0b429; color: #16181f; }
  #normalBtn { position: absolute; left: 24px; right: 24px; top: 180px; background: #374151; color: #fff; }
  #swapOnDownBtn { position: absolute; left: 24px; right: 24px; top: 260px; background: #4f46e5; color: #fff; }
  #swapOverlayBtn { position: absolute; left: 24px; right: 24px; top: 260px; background: #ef4444; color: #fff; }
  #swapOverlayBtn[hidden] { display: none; }
  #status { margin: 8px 0 0; font-size: 13px; color: #cbd5e1; white-space: pre-line; }
</style>
<div id="stage">
  <h1 style="margin:0;font-size:18px">Pointer Click Guard Check</h1>
  <p id="status">Ready</p>
  <button id="normalBtn" type="button"><span>Ordinary click button</span></button>
  <button id="swapOnDownBtn" type="button">Press to mount overlay</button>
  <button id="swapOverlayBtn" type="button" hidden>Newly mounted overlay</button>
  <div id="surface">
    <button id="openBtn" type="button">Open dialog</button>
  </div>
  <div id="modal" role="dialog" aria-label="Confirm action" hidden>
    <button id="confirmBtn" type="button">Confirm action</button>
  </div>
</div>
<script type="module">
import * as mod from '/guard-pointer-click.mjs';
const params = new URLSearchParams(location.search);
const mode = params.get('mode') || 'none'; // 'none' | 'root' | 'surface'
const stage = document.querySelector('#stage');
const surface = document.querySelector('#surface');
const openBtn = document.querySelector('#openBtn');
const modal = document.querySelector('#modal');
const confirmBtn = document.querySelector('#confirmBtn');
const normalBtn = document.querySelector('#normalBtn');
const swapOnDownBtn = document.querySelector('#swapOnDownBtn');
const swapOverlayBtn = document.querySelector('#swapOverlayBtn');
const status = document.querySelector('#status');

window.state = {
  mode,
  exportedKeys: Object.keys(mod).sort(),
  hasHudStyle: !!document.getElementById('hr-comp-game-hud-kit-css'),
  openCount: 0,
  confirmCount: 0,
  normalCount: 0,
  swapDownCount: 0,
  swapOverlayCount: 0,
  lastConfirmDetail: null,
  events: [],
};

const renderStatus = () => {
  status.textContent = [
    'mode=' + mode,
    'open=' + window.state.openCount + ' confirm=' + window.state.confirmCount + ' (detail=' + window.state.lastConfirmDetail + ')',
    'normal=' + window.state.normalCount + ' swapOverlay=' + window.state.swapOverlayCount,
    'modalOpen=' + !modal.hidden,
  ].join('\\n');
};

window.controller = new AbortController();
if (mode === 'surface') {
  window.disposeGuard = mod.guardPointerClick(stage, surface, window.controller.signal);
} else if (mode === 'root') {
  window.disposeGuard = mod.guardPointerClick(stage, undefined, window.controller.signal);
}

const openModal = (via) => {
  window.state.openCount++;
  window.state.events.push('open:' + via);
  modal.hidden = false;
  renderStatus();
};

// Surface button commits on pointerup (touch/mouse) and still supports keyboard/a11y click (detail === 0).
openBtn.addEventListener('pointerup', (e) => {
  if (!e.isPrimary || e.button !== 0) return;
  openModal('pointerup');
});
openBtn.addEventListener('click', (e) => {
  if (e.detail === 0) openModal('click:detail0');
});

// Newly mounted overlay button sits over the exact same coordinates and listens to click.
confirmBtn.addEventListener('click', (e) => {
  window.state.confirmCount++;
  window.state.lastConfirmDetail = e.detail;
  window.state.events.push('confirm:detail=' + e.detail);
  renderStatus();
});

// Ordinary click-only button inside stage (must keep working with touch and mouse in 1-arg mode!).
normalBtn.addEventListener('click', (e) => {
  window.state.normalCount++;
  window.state.events.push('normal:detail=' + e.detail);
  renderStatus();
});

// Button that swaps itself for an overlay on pointerdown (reproduces mouse A->B target switch).
swapOnDownBtn.addEventListener('pointerdown', (e) => {
  if (!e.isPrimary || e.button !== 0) return;
  window.state.swapDownCount++;
  swapOnDownBtn.hidden = true;
  swapOverlayBtn.hidden = false;
  renderStatus();
});
swapOverlayBtn.addEventListener('click', (e) => {
  window.state.swapOverlayCount++;
  window.state.events.push('swapOverlay:detail=' + e.detail);
  renderStatus();
});

window.resetModal = () => { modal.hidden = true; renderStatus(); };
renderStatus();
window.ready = true;
</script>`;

test('guardPointerClick prevents ghost clicks in both 1-arg and 2-arg modes while keeping normal clicks, keyboard, and screen reader access', { skip, timeout: 60_000 }, async (t) => {
  const standalonePath = new URL('../../dist/guard-pointer-click.mjs', import.meta.url);
  const bundle = readFileSync(standalonePath);
  const server = http.createServer((request, response) => {
    const script = request.url === '/guard-pointer-click.mjs';
    response.writeHead(200, { 'content-type': script ? 'text/javascript' : 'text/html' }).end(script ? bundle : PAGE);
  });
  await new Promise((resolve) => { server.listen(0, '127.0.0.1', resolve); });
  t.after(() => { server.closeAllConnections(); server.close(); });

  const b = await browser();
  t.after(() => b.close());

  const shotDir = process.env.SHOT_DIR || '';
  if (shotDir) mkdirSync(shotDir, { recursive: true });

  const open = async (mode, { mobile = true } = {}) => {
    const page = await b.page('about:blank');
    await page.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 640, deviceScaleFactor: 2, mobile });
    await page.send('Emulation.setTouchEmulationEnabled', { enabled: mobile });
    await page.send('Page.navigate', { url: `http://127.0.0.1:${server.address().port}/?mode=${mode}` });
    for (let n = 0; n < 100 && !(await page.run('!!window.ready')); n++) await sleep(50);
    assert.equal(await page.run('!!window.ready'), true, 'test page mounted');
    const tapAt = async (x, y) => {
      await page.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
      await sleep(25);
      await page.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await sleep(120);
    };
    const mouseClickAt = async (x, y) => {
      await page.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'none' });
      await page.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
      await sleep(25);
      await page.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
      await sleep(120);
    };
    const centerOf = (selector) => page.run(`(() => { const r = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }; })()`);
    return { page, tapAt, mouseClickAt, centerOf };
  };

  await t.test('standalone bundle exports only guardPointerClick and loads no HUD styles', async () => {
    const { page } = await open('root');
    const info = await page.run('window.state');
    assert.deepEqual(info.exportedKeys, ['guardPointerClick']);
    assert.equal(info.hasHudStyle, false);
    assert.equal(bundle.toString('utf8').includes('createGameHud'), false);
    assert.equal(bundle.toString('utf8').includes('hr-hud'), false);
  });

  await t.test('without guard, a real touch tap penetrates onto the newly mounted overlay button', async () => {
    const { page, tapAt, centerOf } = await open('none');
    const pt = await centerOf('#openBtn');
    await tapAt(pt.x, pt.y);
    const state = await page.run('window.state');
    assert.equal(state.openCount, 1);
    assert.equal(state.confirmCount, 1, 'unguarded Chrome synthesizes a ghost click onto #confirmBtn');
    if (shotDir) await page.shot(path.join(shotDir, '01-unguarded-ghost-click.png'), 390, 640);
  });

  await t.test('1-arg mode: ordinary click buttons keep working on real touch and mouse, while A->B ghost clicks are blocked', async () => {
    // Touch check (mobile)
    const touch = await open('root', { mobile: true });
    const normalPt = await touch.centerOf('#normalBtn');
    await touch.tapAt(normalPt.x, normalPt.y);
    assert.equal((await touch.page.run('window.state')).normalCount, 1, 'ordinary click button works on real touch');

    const openPt = await touch.centerOf('#openBtn');
    await touch.tapAt(openPt.x, openPt.y);
    const afterTouchOpen = await touch.page.run('window.state');
    assert.equal(afterTouchOpen.openCount, 1);
    assert.equal(afterTouchOpen.confirmCount, 0, '1-arg mode blocks touch ghost click from A onto newly mounted B');
    if (shotDir) await touch.page.shot(path.join(shotDir, '02-one-arg-touch-normal-and-guarded.png'), 390, 640);

    // Deliberate second touch tap on #confirmBtn works
    const confirmPt = await touch.centerOf('#confirmBtn');
    await touch.tapAt(confirmPt.x, confirmPt.y);
    assert.equal((await touch.page.run('window.state')).confirmCount, 1);

    // Mouse check (desktop)
    const desk = await open('root', { mobile: false });
    const deskNormalPt = await desk.centerOf('#normalBtn');
    await desk.mouseClickAt(deskNormalPt.x, deskNormalPt.y);
    assert.equal((await desk.page.run('window.state')).normalCount, 1, 'ordinary click button works on real mouse');

    // Mouse press on swapOnDownBtn swaps to swapOverlayBtn before mouseReleased: overlay must NOT fire on the same click
    const swapPt = await desk.centerOf('#swapOnDownBtn');
    await desk.mouseClickAt(swapPt.x, swapPt.y);
    const afterSwap = await desk.page.run('window.state');
    assert.equal(afterSwap.swapDownCount, 1);
    assert.equal(afterSwap.swapOverlayCount, 0, '1-arg mode blocks mouse target-switch click onto newly mounted overlay');

    // Deliberate next mouse click on swapOverlayBtn works
    await desk.mouseClickAt(swapPt.x, swapPt.y);
    assert.equal((await desk.page.run('window.state')).swapOverlayCount, 1);
    if (shotDir) await desk.page.shot(path.join(shotDir, '03-one-arg-mouse-verified.png'), 390, 640);
  });

  await t.test('2-arg surface mode: real touch tap opens dialog once without ghost click, and ordinary outside clicks work', async () => {
    const { page, tapAt, centerOf } = await open('surface', { mobile: true });
    const pt = await centerOf('#openBtn');
    await tapAt(pt.x, pt.y);
    const afterFirst = await page.run('window.state');
    assert.equal(afterFirst.openCount, 1);
    assert.equal(afterFirst.confirmCount, 0, 'guarded surface touch must not penetrate onto #confirmBtn');

    const confirmPt = await centerOf('#confirmBtn');
    await tapAt(confirmPt.x, confirmPt.y);
    assert.equal((await page.run('window.state')).confirmCount, 1);

    const outPt = await centerOf('#normalBtn');
    await tapAt(outPt.x, outPt.y);
    assert.equal((await page.run('window.state')).normalCount, 1);
  });

  await t.test('keyboard Enter/Space and screen reader activation still work in both 1-arg and 2-arg modes', async () => {
    for (const mode of ['root', 'surface']) {
      const { page, tapAt, centerOf } = await open(mode, { mobile: true });
      await page.send('Page.bringToFront');

      await page.run('document.querySelector("#openBtn").focus()');
      await page.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', text: '\r', unmodifiedText: '\r', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 });
      await page.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 });
      await sleep(80);
      assert.equal((await page.run('window.state')).openCount, 1, mode + ' Enter opens modal');
      assert.equal((await page.run('window.state')).confirmCount, 0);

      await page.run('document.querySelector("#confirmBtn").focus()');
      await page.send('Input.dispatchKeyEvent', { type: 'keyDown', key: ' ', code: 'Space', text: ' ', unmodifiedText: ' ', windowsVirtualKeyCode: 32, nativeVirtualKeyCode: 32 });
      await page.send('Input.dispatchKeyEvent', { type: 'keyUp', key: ' ', code: 'Space', windowsVirtualKeyCode: 32, nativeVirtualKeyCode: 32 });
      await sleep(80);
      assert.equal((await page.run('window.state')).confirmCount, 1, mode + ' Space activates confirmBtn');
      assert.equal((await page.run('window.state')).lastConfirmDetail, 0);

      await page.send('Accessibility.enable');
      const axTree = await page.send('Accessibility.getFullAXTree');
      const confirmAx = (axTree?.nodes || []).find((n) => n.role?.value === 'button' && n.name?.value === 'Confirm action');
      assert.ok(confirmAx, mode + ' Confirm action button remains exposed in accessibility tree');

      await page.run('window.resetModal()');
      const pt = await centerOf('#openBtn');
      await tapAt(pt.x, pt.y);
      assert.equal((await page.run('window.state')).confirmCount, 1, mode + ' touch tap did not increment confirmCount');
      await page.run('document.querySelector("#confirmBtn").click()');
      assert.equal((await page.run('window.state')).confirmCount, 2, mode + ' assistive detail=0 click still activates');
      assert.equal((await page.run('window.state')).lastConfirmDetail, 0);
      if (shotDir && mode === 'root') await page.shot(path.join(shotDir, '04-keyboard-and-a11y-verified.png'), 390, 640);
    }
  });

  await t.test('aborting signal removes the guard cleanly', async () => {
    const { page, tapAt, centerOf } = await open('root', { mobile: true });
    await page.run('window.controller.abort()');
    const pt = await centerOf('#openBtn');
    await tapAt(pt.x, pt.y);
    const state = await page.run('window.state');
    assert.equal(state.openCount, 1);
    assert.equal(state.confirmCount, 1, 'after abort, guard is removed');
  });
});
