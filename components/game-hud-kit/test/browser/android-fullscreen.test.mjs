// Real Chrome Android-UA vs Desktop-UA check for standalone dist/android-fullscreen.mjs.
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
  header { display: flex; justify-content: space-between; align-items: center; padding: 12px 16px; background: #1f2430; border-bottom: 1px solid #334155; }
  #stage { padding: 16px; }
  button { height: 48px; padding: 0 16px; font: 600 15px system-ui, sans-serif; border-radius: 10px; border: 0; cursor: pointer; }
  #hostFsBtn { background: #334155; color: #f8fafc; }
  #hostFsBtn[aria-pressed="true"] { background: #22c55e; color: #052e16; }
  #playBtn { width: 100%; background: #3b82f6; color: #fff; margin-top: 16px; }
  #status { margin: 12px 0 0; font-size: 13px; color: #cbd5e1; white-space: pre-line; }
</style>
<header>
  <span>Host bar</span>
  <button id="hostFsBtn" type="button" data-lt="fullscreen" aria-pressed="false">Fullscreen</button>
</header>
<main id="stage">
  <h1 style="margin:0;font-size:18px">Android Fullscreen Check</h1>
  <p id="status">Ready</p>
  <button id="playBtn" type="button">Tap to act</button>
</main>
<script type="module">
import * as mod from '/android-fullscreen.mjs';
const stage = document.querySelector('#stage');
const hostFsBtn = document.querySelector('#hostFsBtn');
const playBtn = document.querySelector('#playBtn');
const status = document.querySelector('#status');

window.state = {
  exportedKeys: Object.keys(mod).sort(),
  hasHudStyle: !!document.getElementById('hr-comp-game-hud-kit-css'),
  hostClicks: 0,
  playClicks: 0,
  isAndroid: mod.isAndroidDevice(window),
  labelZhHant: mod.fullscreenLabel('zh-Hant'),
  supported: false,
  enabled: false,
  active: false,
};

const render = () => {
  window.state.supported = window.fs.supported();
  window.state.enabled = window.fs.enabled;
  window.state.active = window.fs.isActive();
  status.textContent = [
    'isAndroid=' + window.state.isAndroid,
    'supported=' + window.state.supported + ' enabled=' + window.state.enabled + ' active=' + window.state.active,
    'hostClicks=' + window.state.hostClicks + ' playClicks=' + window.state.playClicks,
    'label=' + window.state.labelZhHant,
  ].join('\\n');
};

hostFsBtn.addEventListener('click', () => {
  window.state.hostClicks++;
  const next = hostFsBtn.getAttribute('aria-pressed') !== 'true';
  hostFsBtn.setAttribute('aria-pressed', String(next));
  render();
});

playBtn.addEventListener('click', () => {
  window.state.playClicks++;
  render();
});

window.fs = mod.createAndroidFullscreen({ target: stage, onChange: () => render() });
render();
window.ready = true;
</script>`;

test('android-fullscreen activates host button once on Android first tap, remembers exit, and stays silent on desktop', { skip, timeout: 60_000 }, async (t) => {
  const bundle = readFileSync(new URL('../../dist/android-fullscreen.mjs', import.meta.url));
  const server = http.createServer((request, response) => {
    const script = request.url === '/android-fullscreen.mjs';
    response.writeHead(200, { 'content-type': script ? 'text/javascript' : 'text/html' }).end(script ? bundle : PAGE);
  });
  await new Promise((resolve) => { server.listen(0, '127.0.0.1', resolve); });
  t.after(() => { server.closeAllConnections(); server.close(); });

  const b = await browser();
  t.after(() => b.close());

  const shotDir = process.env.SHOT_DIR || '';
  if (shotDir) mkdirSync(shotDir, { recursive: true });

  const open = async ({ android }) => {
    const page = await b.page('about:blank');
    await page.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 640, deviceScaleFactor: 2, mobile: android });
    await page.send('Emulation.setTouchEmulationEnabled', { enabled: android });
    if (android) {
      await page.send('Emulation.setUserAgentOverride', {
        userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36',
        platform: 'Linux armv8l',
      });
    } else {
      await page.send('Emulation.setUserAgentOverride', {
        userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
        platform: 'Win32',
      });
    }
    await page.send('Page.navigate', { url: `http://127.0.0.1:${server.address().port}/` });
    for (let n = 0; n < 100 && !(await page.run('!!window.ready')); n++) await sleep(50);
    assert.equal(await page.run('!!window.ready'), true);
    const tapAt = async (selector) => {
      const pt = await page.run(`(() => { const r = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }; })()`);
      if (android) {
        await page.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [pt] });
        await sleep(25);
        await page.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      } else {
        await page.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: pt.x, y: pt.y, button: 'left', clickCount: 1 });
        await sleep(25);
        await page.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: pt.x, y: pt.y, button: 'left', clickCount: 1 });
      }
      await sleep(100);
    };
    return { page, tapAt };
  };

  await t.test('Android Chrome: standalone bundle loads zero HUD code, enters fullscreen on first tap, remembers exit across reload', async () => {
    const { page, tapAt } = await open({ android: true });
    const initial = await page.run('window.state');
    assert.deepEqual(initial.exportedKeys, ['FULLSCREEN_LABELS', 'createAndroidFullscreen', 'fullscreenLabel', 'isAndroidDevice', 'isStandaloneDisplay']);
    assert.equal(initial.hasHudStyle, false);
    assert.equal(initial.isAndroid, true);
    assert.equal(initial.supported, true);
    assert.equal(initial.active, false);

    // First real tap triggers host fullscreen button once AND runs the play button
    await tapAt('#playBtn');
    const afterTap = await page.run('window.state');
    assert.equal(afterTap.playClicks, 1);
    assert.equal(afterTap.hostClicks, 1);
    assert.equal(afterTap.active, true);
    if (shotDir) await page.shot(path.join(shotDir, '05-android-fullscreen-entered.png'), 390, 640);

    // Player taps host fullscreen button to exit -> remembered in localStorage
    await tapAt('#hostFsBtn');
    const afterExit = await page.run('window.state');
    assert.equal(afterExit.active, false);
    assert.equal(afterExit.enabled, false);

    // Reload: tapping play button does NOT force fullscreen back
    await page.reload();
    for (let n = 0; n < 100 && !(await page.run('!!window.ready')); n++) await sleep(50);
    await tapAt('#playBtn');
    const afterReloadTap = await page.run('window.state');
    assert.equal(afterReloadTap.playClicks, 1);
    assert.equal(afterReloadTap.hostClicks, 0, 'reload after player exit must not force fullscreen');
    assert.equal(afterReloadTap.enabled, false);
    if (shotDir) await page.shot(path.join(shotDir, '06-android-fullscreen-optout-kept.png'), 390, 640);
  });

  await t.test('Desktop Chrome: stays unsupported and never clicks host fullscreen button', async () => {
    const { page, tapAt } = await open({ android: false });
    await tapAt('#playBtn');
    const state = await page.run('window.state');
    assert.equal(state.isAndroid, false);
    assert.equal(state.supported, false);
    assert.equal(state.playClicks, 1);
    assert.equal(state.hostClicks, 0);
  });
});
