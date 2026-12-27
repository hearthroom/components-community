import { installDom, fakeGame } from '../../../test/support/fake-env.mjs';
import { fakeStage } from '../../../test/support/fake-stage.mjs';
import { returnEntryCases } from '../../../test/support/return-entry-cases.mjs';
import { createGodotAdapter } from '../src/adapter.mjs';

returnEntryCases('engine-godot', ({ returnEntry } = {}) => {
  installDom();
  const page = fakeStage(), engines = [];
  let fail = false, muted;
  class Engine {
    constructor() { engines.push(this); }
    async startGame() { await null; if (fail) { fail = false; throw new Error('no picture'); } const b = env.__hearthroomGodot; muted = undefined; b?.registerCallbacks({ onMuted: (v) => { muted = v; } }); b?.notifyReady(); }
    requestQuit() { this.gone = true; }
  }
  const env = { document, devicePixelRatio: 1, innerWidth: 360, innerHeight: 640, location: { origin: 'https://c1.example' }, fetch: async () => new Response('') };
  const files = { loader: 'g/game.js', wasm: 'g/game.wasm', pck: 'g/game.pck' };
  const adapter = createGodotAdapter({ sdk: page.sdk, files, engineFactory: () => Engine, options: { global: env, skipWebGLCheck: true }, returnEntry });
  const game = fakeGame();
  game.assets.manifest = () => ({ version: 1, assets: Object.fromEntries(Object.values(files).map((k) => [k, { url: '/' + k, bytes: 10 }])) });
  return { page, game, adapter, live: () => !!page.root.querySelector('canvas'), mounts: () => engines.length, silent: () => muted === true, failNext: () => { fail = true; } };
});
