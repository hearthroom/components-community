// The mix as Chrome's own audio engine renders it. Runs in CI or with BROWSER_TESTS=1.
import assert from 'node:assert/strict';
import http from 'node:http';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { browser, skip } from '../../../game-core/test/support/chrome.mjs';

const RATE = 48000;

// Runs in the page: one mix through the mixer, and the plain sum of the same sounds beside it.
async function render({ sounds, music = 0.8, effects = 1, boost, rate = 48000, seconds = 1.5 }) {
  const { createAudioMixer } = await import('/index.mjs');
  const RATE = rate, length = RATE * seconds;
  const ctx = new OfflineAudioContext(1, length, RATE);
  Object.defineProperty(ctx, 'state', { value: 'running' });
  const make = ({ hz, peak, lasts = seconds }) => {
    const buffer = ctx.createBuffer(1, Math.round(lasts * RATE), RATE), data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = peak * Math.sin(2 * Math.PI * hz * i / RATE) * Math.min(1, i / 48, (data.length - 1 - i) / 48);
    return buffer;
  };
  const buffers = Object.fromEntries(Object.entries(sounds).map(([key, sound]) => [key, make(sound)]));
  const plain = new Float32Array(length);
  const mixer = createAudioMixer({ audioContext: ctx, buffers, fadeSeconds: 0, volumes: { music, loops: music, effects }, ...(boost ? { boost } : {}) });
  const add = (key, volume, at = 0) => {
    const data = buffers[key].getChannelData(0), from = Math.round(at * RATE);
    for (let i = 0; i < data.length && from + i < length; i++) plain[from + i] += data[i] * volume * (boost ?? 1);
  };
  for (const [key, { kind, at = 0 }] of Object.entries(sounds)) {
    if (kind === 'music') { mixer.setScene({ music: key }); add(key, music); }
    else for (const when of [at].flat()) { mixer.play(key, { delay: when }); add(key, effects, when); }
  }
  const out = (await ctx.startRendering()).getChannelData(0);
  // The limiter looks ahead, so the mix comes out a few milliseconds late: find by how much.
  let late = 0, best = Infinity;
  for (let shift = 0; shift < 1500; shift++) {
    let sum = 0;
    for (let i = 0; i < 24000; i += 3) sum += Math.abs(out[i + shift] - plain[i]);
    if (sum < best) { best = sum; late = shift; }
  }
  let apart = 0, peak = 0, want = 0;
  for (let i = 0; i < length; i++) {
    peak = Math.max(peak, Math.abs(out[i]));
    want = Math.max(want, Math.abs(plain[i]));
    if (i + late < length) apart = Math.max(apart, Math.abs(out[i + late] - plain[i]));
  }
  // How loud one pitch is over 40 ms, against the same pitch in the plain sum. The window has soft ends, or the
  // edges of a footstep would count as music.
  const pitch = (data, from, hz) => {
    let re = 0, im = 0;
    for (let i = 0; i < 1920; i++) { const turn = 2 * Math.PI * hz * i / RATE, soft = 1 - Math.cos(2 * Math.PI * i / 1920); re += data[from + i] * soft * Math.cos(turn); im += data[from + i] * soft * Math.sin(turn); }
    return 2 * Math.hypot(re, im) / 1920;
  };
  const kept = {};
  for (const [key, { hz, kind }] of Object.entries(sounds)) {
    if (kind !== 'music') continue;
    let least = Infinity;
    for (let from = 2400; from + 1920 + late < length - 2400; from += 480) least = Math.min(least, pitch(out, from + late, hz) / pitch(plain, from, hz));
    kept[key] = 20 * Math.log10(least);
  }
  return { late: late / RATE * 1000, apart, peak, want, kept };
}

test('one way out for every sound', { skip }, async (t) => {
  const server = http.createServer((request, response) => {
    const script = request.url === '/index.mjs';
    response.setHeader('content-type', script ? 'text/javascript' : 'text/html; charset=utf-8');
    response.end(script ? readFileSync(new URL('../../dist/index.mjs', import.meta.url)) : '<!doctype html><title>mix</title>');
  });
  await new Promise((resolve) => { server.listen(0, '127.0.0.1', resolve); });
  const chrome = await browser();
  t.after(async () => { await chrome.close(); server.close(); });
  const page = await chrome.page(`http://127.0.0.1:${server.address().port}/`);
  // The browser hands the page over before it has loaded. On a slow machine the first mix would run in an empty tab.
  for (let n = 0; n < 300 && !(await page.run("document.title === 'mix' && document.readyState === 'complete'")); n++) await new Promise((resolve) => { setTimeout(resolve, 100); });
  const mix = async (options) => JSON.parse(await page.run(`(${render})(${JSON.stringify(options)}).then(JSON.stringify, (error) => JSON.stringify({ error: String(error) }))`));

  await t.test('a mix below the limit comes out as it went in', async () => {
    const quiet = await mix({ sounds: { song: { kind: 'music', hz: 220, peak: 0.5 }, step: { hz: 900, peak: 0.4, lasts: 0.1, at: [0.2, 0.6, 1] } } });
    t.diagnostic(JSON.stringify(quiet));
    assert.equal(quiet.error, undefined);
    assert.ok(quiet.want > 0.7, 'the check needs a mix that is not merely quiet');
    assert.ok(quiet.apart < 0.001, `differs by ${quiet.apart}`);
    assert.ok(quiet.late < 15, `${quiet.late} ms late`);
  });
  await t.test('the sound of the very first tap is whole, at every common sample rate', async () => {
    for (const rate of [48000, 44100, 32000]) for (const at of [0, 0.1, 0.24]) {
      const first = await mix({ rate, sounds: { tap: { hz: 900, peak: 0.6, lasts: 0.3, at } } });
      assert.equal(first.error, undefined);
      assert.ok(first.apart < 0.001, `${rate} Hz, at ${at} s: differs by ${first.apart}`);
    }
  });
  await t.test('many loud sounds at once stay under full scale', async () => {
    const at = [0.5, 0.5, 0.5, 0.5, 0.5, 0.5];
    const loud = await mix({ sounds: { song: { kind: 'music', hz: 220, peak: 1 }, blow: { hz: 700, peak: 1, lasts: 0.3, at } } });
    t.diagnostic(JSON.stringify(loud));
    assert.ok(loud.want > 6, 'the plain sum is far over');
    assert.ok(loud.peak < 1, `peak ${loud.peak}`);
  });
  // The limiters take over a quarter of a second after the mixer starts.
  await t.test('a loud footstep does not press the music down', async () => {
    const walk = await mix({ sounds: { song: { kind: 'music', hz: 220, peak: 0.45 }, step: { hz: 1900, peak: 1, lasts: 0.08, at: [0.4, 0.7, 1, 1.3] } } });
    t.diagnostic(JSON.stringify(walk));
    assert.ok(walk.want > 1.2);
    assert.ok(walk.peak < 1);
    assert.ok(walk.kept.song > -0.5, `the music dips by ${walk.kept.song} dB`);
  });
  await t.test('boost raises quiet files alike and stays under full scale', async () => {
    const sounds = { song: { kind: 'music', hz: 220, peak: 0.08 }, step: { hz: 900, peak: 0.08, lasts: 0.1, at: [0.2, 0.6] } };
    const raised = await mix({ sounds, boost: 5 });
    t.diagnostic(JSON.stringify(raised));
    assert.ok(raised.want > 0.6);
    assert.ok(raised.apart < 0.001, `differs by ${raised.apart}`);
    const far = await mix({ sounds, boost: 16 });
    t.diagnostic(JSON.stringify(far));
    assert.ok(far.peak < 1);
  });
});
