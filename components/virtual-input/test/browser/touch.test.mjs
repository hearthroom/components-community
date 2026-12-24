// A finger dragging on a phone-sized page, in a real Chrome. Unless the container says so, the browser
// takes the drag for scrolling and cancels it, and the stick lets go after a pixel or two.
// Runs in CI and with BROWSER_TESTS=1; CHROME names another browser.
import assert from 'node:assert/strict';
import http from 'node:http';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { browser, skip } from '../../../game-core/test/support/chrome.mjs';
import { sleep } from '../../../game-core/test/support/tabs.mjs';

const PAGE = `<!doctype html><meta name="viewport" content="width=device-width"><body style="margin:0">
<div id="field" style="position:relative;height:100vh;overflow:hidden"></div><p style="height:600px">more page</p>
<script type="module">
import { createVirtualInput } from '/index.mjs';
const field = document.querySelector('#field');
if (location.search) field.style.touchAction = location.search.slice(1);
window.swipes = [];
window.input = createVirtualInput({ container: field, storageKey: 'touch-test', actions: {
  move: { type: 'axis2d', label: 'Move', touch: 'joystick', keys: { up: 'KeyW', down: 'KeyS', left: 'KeyA', right: 'KeyD' } },
  dash: { type: 'swipe4', label: 'Dash' },
} });
input.on('swipe', (e) => swipes.push(e.dir));
window.cancelled = 0;
addEventListener('pointercancel', () => { cancelled++; });
</script>`;

test('a finger can hold the stick and swipe without the browser taking the drag', { skip, timeout: 60_000 }, async (t) => {
  const server = http.createServer((request, response) => {
    const script = request.url === '/index.mjs';
    response.writeHead(200, { 'content-type': script ? 'text/javascript' : 'text/html' }).end(script ? readFileSync(new URL('../../dist/index.mjs', import.meta.url)) : PAGE);
  });
  await new Promise((resolve) => { server.listen(0, '127.0.0.1', resolve); });
  const b = await browser();
  t.after(async () => { await b.close(); server.closeAllConnections(); server.close(); });
  const open = async (query = '') => {
    const page = await b.page('about:blank');
    await page.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 780, deviceScaleFactor: 2, mobile: true });
    await page.send('Emulation.setTouchEmulationEnabled', { enabled: true });
    await page.send('Page.navigate', { url: `http://127.0.0.1:${server.address().port}/${query}` });
    for (let n = 0; n < 100 && !(await page.run('!!window.input')); n++) await sleep(50);
    page.touch = (type, x, y) => page.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
    page.drag = async (x, y, dy) => { await page.touch('touchStart', x, y); for (let n = 1; n <= 10; n++) { await page.touch('touchMove', x, y + dy * n / 10); await sleep(16); } };
    return page;
  };

  const page = await open();
  await page.drag(90, 500, -60);
  assert.ok(await page.run('input.axis("move").y') < -0.9, 'the stick is still held at the end of the drag');
  await page.touch('touchEnd');
  assert.equal(await page.run('input.axis("move").y'), 0);
  await page.drag(330, 300, 120);
  await page.touch('touchEnd');
  assert.deepEqual(await page.run('swipes'), ['down']);
  assert.equal(await page.run('cancelled'), 0);
  assert.equal(await page.run('input.destroy(), document.querySelector("#field").style.touchAction'), '', 'the container is left as it was');

  const own = await open('?pan-x');
  assert.equal(await own.run('document.querySelector("#field").style.touchAction'), 'pan-x', "the card's own choice stays");
});
