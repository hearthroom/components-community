import { installDom, fakeGame } from '../../../test/support/fake-env.mjs';
import { fakeStage } from '../../../test/support/fake-stage.mjs';
import { returnEntryCases } from '../../../test/support/return-entry-cases.mjs';
import { createPhaserAdapter } from '../src/adapter.mjs';

returnEntryCases('engine-phaser', ({ returnEntry } = {}) => {
  installDom();
  const page = fakeStage(), games = [];
  let fail = false;
  class Game {
    constructor(config) {
      this.canvas = document.createElement('canvas');
      config.parent.append(this.canvas);
      this.loop = { sleeping: false, sleep() {}, wake() {} };
      this.scale = { getParentBounds: () => false, refresh() {} };
      this.sound = { mute: false };
      games.push(this);
      const scene = { sound: this.sound, load: { on() {} }, children: { removeAll() {} } };
      queueMicrotask(() => { config.scene.preload.call(scene); config.scene.create.call(scene); });
    }
    destroy() { this.destroyed = true; }
  }
  const scene = { create() { if (fail) { fail = false; throw new Error('no picture'); } } };
  const adapter = createPhaserAdapter({ Phaser: { Game, AUTO: 0, Scale: { RESIZE: 5 } }, sdk: page.sdk, scene, returnEntry });
  return { page, game: fakeGame(), adapter, live: () => games.some((g) => !g.destroyed), mounts: () => games.length, silent: () => games.at(-1).sound.mute, failNext: () => { fail = true; } };
});
