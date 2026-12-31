import test from 'node:test';
import { existsSync } from 'node:fs';
import { installDom, fakeGame } from '../../../test/support/fake-env.mjs';
import { createUnityAdapter } from '../dist/index.mjs';

const fakeStagePath = new URL('../../../test/support/fake-stage.mjs', import.meta.url);
const casesPath = new URL('../../../test/support/return-entry-cases.mjs', import.meta.url);
if (existsSync(fakeStagePath) && existsSync(casesPath)) {
  const { fakeStage } = await import(fakeStagePath.href);
  const { returnEntryCases } = await import(casesPath.href);
  returnEntryCases('engine-unity', ({ returnEntry } = {}) => {
    installDom();
    const page = fakeStage();
    const create = document.createElement;
    document.createElement = tag => Object.assign(create(tag), { ownerDocument: document });
    page.root.ownerDocument = document;
    document.defaultView = {};
    let fail = false, muted, count = 0;
    const append = document.head.append.bind(document.head);
    document.head.append = tag => {
      if (tag.tag !== 'script') return append(tag);
      document.defaultView.createUnityInstance = () => {
        count++;
        if (fail) { fail = false; throw new Error('no picture'); }
        muted = undefined;
        return {
          SendMessage(_, method, text) {
            const packet = JSON.parse(text);
            if (packet.kind === 'mute') muted = packet.flag;
          },
          async Quit() {},
        };
      };
      tag.onload();
    };
    const files = { loader: 'game.js', framework: 'game.framework.js', wasm: 'game.wasm', data: 'game.data' };
    const adapter = createUnityAdapter({ sdk: page.sdk, files, returnEntry });
    return { page, game: fakeGame(), adapter, live: () => !!adapter.engine,
      mounts: () => count, silent: () => muted === true, failNext: () => { fail = true; } };
  });
} else {
  test('engine-unity return entry cases', { skip: 'shared return entry test helpers are not in this repository' }, () => {});
}
