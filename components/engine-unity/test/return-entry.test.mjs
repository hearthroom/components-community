import { installDom, fakeGame } from '../../../test/support/fake-env.mjs';
import { fakeStage } from '../../../test/support/fake-stage.mjs';
import { returnEntryCases } from '../../../test/support/return-entry-cases.mjs';
import { createUnityAdapter } from '../dist/index.mjs';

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
