// A live audio engine in Chrome, unlocked by a real click. Runs in CI or with BROWSER_TESTS=1.
import assert from 'node:assert/strict';
import http from 'node:http';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { browser, skip } from '../../../game-core/test/support/chrome.mjs';

const html = `<!doctype html><title>mute</title><script type="module">
import { createAudioMixer } from '/index.mjs';
const tone = (hz) => { const RATE = 48000, b = new AudioBuffer({ length: RATE, sampleRate: RATE }), d = b.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = 0.3 * Math.sin(2 * Math.PI * hz * i / RATE); return b; };
let ear;
window.starts = 0;
const start = AudioBufferSourceNode.prototype.start;
AudioBufferSourceNode.prototype.start = function (...args) { window.starts++; return start.apply(this, args); };
window.mixer = createAudioMixer({
  buffers: { song: tone(1000), night: tone(2000), blow: tone(6000) },
  createContext() {
    const ctx = new AudioContext({ sampleRate: 48000 }), out = ctx.destination;
    ear = ctx.createAnalyser();
    ear.fftSize = 2048;
    ear.smoothingTimeConstant = 0;
    ear.connect(out);
    Object.defineProperty(ctx, 'destination', { value: ear });
    return ctx;
  },
});
mixer.attachUnlock(document);
mixer.setScene({ music: 'song' });
window.hear = () => { const bins = new Float32Array(ear.frequencyBinCount); ear.getFloatFrequencyData(bins); return [1000, 2000, 6000].filter((hz) => bins[Math.round(hz / 48000 * 2048)] > -50); };
window.wait = (ms) => new Promise((done) => setTimeout(done, ms));
window.ready = true;
</script><body style="height:100vh">`;

test('mute puts a live engine to sleep, and unmute goes on with the music alone', { skip }, async (t) => {
  const server = http.createServer((request, response) => {
    const script = request.url === '/index.mjs';
    response.setHeader('content-type', script ? 'text/javascript' : 'text/html; charset=utf-8');
    response.end(script ? readFileSync(new URL('../../dist/index.mjs', import.meta.url)) : html);
  });
  await new Promise((resolve) => { server.listen(0, '127.0.0.1', resolve); });
  const chrome = await browser();
  t.after(async () => { await chrome.close(); server.close(); });
  const page = await chrome.page(`http://127.0.0.1:${server.address().port}/`);
  const run = async (body) => JSON.parse(await page.run(`(async () => { ${body} })().then(JSON.stringify, (error) => JSON.stringify({ error: String(error) }))`));
  for (let n = 0; n < 50 && !await page.run('window.ready'); n++) await new Promise((r) => { setTimeout(r, 100); });
  assert.equal(await page.run('mixer.unlocked'), false);
  for (const type of ['mousePressed', 'mouseReleased']) await page.send('Input.dispatchMouseEvent', { type, x: 40, y: 40, button: 'left', clickCount: 1 });

  assert.deepEqual(await run('await wait(900); return [mixer.context.state, hear(), starts];'), ['running', [1000], 1]);
  const asleep = await run('mixer.play("blow"); mixer.setMuted(true); await wait(400); const at = mixer.context.currentTime; for (let i = 0; i < 10; i++) mixer.play("blow"); await wait(300); return { state: mixer.context.state, moved: mixer.context.currentTime - at, starts };');
  assert.deepEqual(asleep, { state: 'suspended', moved: 0, starts: 2 });
  assert.deepEqual(await run('mixer.setMuted(false); await wait(100); const soon = hear(); await wait(300); return [mixer.context.state, soon, hear(), starts];'), ['running', [1000], [1000], 2]);
  assert.deepEqual(await run('mixer.setMuted(true); await wait(300); mixer.setScene({ music: "night" }); mixer.setMuted(false); await wait(100); const soon = hear(); await wait(500); return [soon, hear(), starts];'), [[2000], [2000], 3]);
  assert.deepEqual(await run('for (let i = 0; i < 20; i++) { mixer.setMuted(i % 2 === 0); await wait(i * 13); } await wait(400); return [mixer.context.state, hear()];'), ['running', [2000]]);
});
