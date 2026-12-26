// Real touch input in desktop Chrome. Runs in CI or with BROWSER_TESTS=1.
import assert from 'node:assert/strict';
import http from 'node:http';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { browser, skip } from '../../../game-core/test/support/chrome.mjs';
import { sleep } from '../../../game-core/test/support/tabs.mjs';

const PAGE = `<!doctype html><meta name="viewport" content="width=device-width"><body style="margin:0">
<div id="field" style="position:relative;height:560px;overflow:hidden"></div><div style="height:1200px">More page</div>
<script type="module">
import { createVirtualInput } from '/index.mjs';
const field = document.querySelector('#field');
const params = new URLSearchParams(location.search);
if (params.has('style')) field.style.touchAction = params.get('style');
const actions = {
  move: { type: 'axis2d', label: 'Move', touch: 'joystick', keys: { up: 'KeyW', down: 'KeyS', left: 'KeyA', right: 'KeyD' } },
  dash: { type: 'swipe4', label: 'Dash' },
  aim: { type: 'pointer2d', label: 'Aim' },
  fire: { type: 'button', label: 'Fire', keys: ['Space'], touch: { kind: 'button', slot: 'primary' } },
};
const name = params.get('action');
window.swipes = [];
window.cancelled = 0;
field.addEventListener('pointercancel', () => { cancelled++; });
window.input = createVirtualInput({ container: field, storageKey: 'touch-test', actions: { [name]: actions[name] } });
input.on('swipe', (e) => swipes.push(e.dir));
</script>`;

test('touch drags on a scrollable page', { skip, timeout: 60_000 }, async (t) => {
  const bundle = readFileSync(new URL('../../dist/index.mjs', import.meta.url));
  const server = http.createServer((request, response) => {
    const script = request.url === '/index.mjs';
    response.writeHead(200, { 'content-type': script ? 'text/javascript' : 'text/html' }).end(script ? bundle : PAGE);
  });
  await new Promise((resolve) => { server.listen(0, '127.0.0.1', resolve); });
  t.after(() => { server.closeAllConnections(); server.close(); });
  const b = await browser();
  t.after(() => b.close());
  const open = async (action, style = '') => {
    const page = await b.page('about:blank');
    await page.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 3, mobile: true });
    await page.send('Emulation.setTouchEmulationEnabled', { enabled: true });
    await page.send('Page.navigate', { url: `http://127.0.0.1:${server.address().port}/?action=${action}&style=${style}` });
    for (let n = 0; n < 100 && !(await page.run('!!window.input')); n++) await sleep(50);
    assert.equal(await page.run('!!window.input'), true, 'the component mounted');
    const touch = (type, y) => page.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: 90, y }] });
    page.drag = async (y = 360) => {
      await touch('touchStart', y);
      for (let n = 1; n <= 10; n++) { await touch('touchMove', y - 12 * n); await sleep(16); }
    };
    page.lift = () => touch('touchEnd');
    page.scroll = async (y) => {
      await page.drag(y);
      await page.lift();
      for (let n = 0; n < 30 && !(await page.run('scrollY > 0')); n++) await sleep(16);
      assert.ok(await page.run('scrollY > 0'), 'an upward drag scrolls the page');
    };
    return page;
  };

  for (const action of ['move', 'dash', 'aim']) await t.test(action + ' alone keeps the drag', async () => {
    const page = await open(action);
    await page.drag();
    assert.deepEqual(await page.run('[cancelled, scrollY]'), [0, 0]);
    if (action === 'move') assert.ok(await page.run('input.axis("move").y < -0.9'));
    if (action === 'aim') assert.ok(await page.run('input.pointer("aim").down && Math.abs(input.pointer("aim").y - 240) < 1'));
    await page.lift();
    if (action === 'move') assert.equal(await page.run('input.axis("move").y'), 0);
    if (action === 'dash') assert.deepEqual(await page.run('swipes'), ['up']);
    if (action === 'aim') assert.equal(await page.run('input.pointer("aim").down'), false);
    await page.scroll(770); // Outside the game, with input still mounted.
  });

  await t.test('the field scrolls after destroy and with buttons alone', async () => {
    const page = await open('move');
    assert.equal(await page.run('input.destroy(), field.style.touchAction'), '');
    await page.scroll();
    await (await open('fire')).scroll();
  });
  await t.test('the card owns non-default gestures and later style changes', async () => {
    const own = await open('aim', 'pan-y');
    assert.equal(await own.run('field.style.touchAction'), 'pan-y');
    await own.scroll();
    const page = await open('move');
    assert.equal(await page.run('field.style.touchAction = "pan-x", input.destroy(), field.style.touchAction'), 'pan-x');
  });
  await t.test('destroy restores an explicit auto value', async () => {
    const page = await open('dash', 'auto');
    assert.equal(await page.run('input.destroy(), field.style.touchAction'), 'auto');
  });
});
