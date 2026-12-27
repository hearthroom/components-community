import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mount } from '../templates/hd2d/main.mjs';

function setup(pending) {
  let close,
    removed = 0;
  const host = {
    ownerDocument: {
      createElement() {
        return {
          style: {},
          remove() {
            removed++;
          },
        };
      },
    },
    append() {},
  };
  const sdk = { stage: { open() {}, el: () => host } };
  const engine = {
    THREE: {},
    createThreeAdapter({ scene }) {
      let live = true;
      close = () => {
        if (live) {
          live = false;
          scene.dispose();
        }
      };
      return {
        unmount: close,
        mount: (_host, game) =>
          scene.create({
            active: () => live,
            url: (key) => game.assets.manifest().assets[key]?.url,
            texture: async () => {
              if (pending) return pending;
              throw Error('image');
            },
          }),
      };
    },
  };
  return {
    opts: { sdk, engine, game: {}, model: 'map.glb' },
    close: () => close(),
    removed: () => removed,
  };
}
test('manual only - reject before opening a canvas', async () => {
  const { opts } = setup();
  await assert.rejects(
    mount({ ...opts, quality: 'auto' }, () => {}),
    /high/,
  );
});
test('a stage close aborts pending loads and disposes late arrivals once', async () => {
  const f = setup();
  let signal,
    dispose = 0;
  const { promise, resolve } = Promise.withResolvers();
  const started = mount(f.opts, async (ctx, key, s) => {
    signal = s;
    return promise;
  });
  f.close();
  assert.ok(signal.aborted);
  resolve({
    dispose() {
      dispose++;
    },
  });
  await assert.rejects(started, { name: 'AbortError' });
  assert.equal(dispose, 1);
  assert.equal(f.removed(), 1);
});
test('a missing sheet aborts the model and releases a late model', async () => {
  const f = setup();
  let signal,
    dispose = 0;
  const { promise, resolve } = Promise.withResolvers();
  const started = mount(
    { ...f.opts, actors: [{ id: 'a', atlas: 'a.png', frame: [8, 8] }] },
    async (ctx, key, s) => {
      signal = s;
      return promise;
    },
  );
  await assert.rejects(started, { code: 'atlas_load_failed', key: 'a.png' });
  assert.ok(signal.aborted);
  resolve({
    dispose() {
      dispose++;
    },
  });
  await new Promise((r) => setImmediate(r));
  assert.equal(dispose, 1);
  assert.equal(f.removed(), 1);
});
test('duplicate ids and invalid positions fail before allocating a renderer', async () => {
  const { opts } = setup();
  const a = { id: 'hero', atlas: 'a.png', frame: [1, 1] };
  await assert.rejects(
    mount({ ...opts, actors: [a, a] }, () => {}),
    /unique/,
  );
  await assert.rejects(
    mount({ ...opts, sun: [NaN, 1, 2] }, () => {}),
    /sun/,
  );
  await assert.rejects(
    mount({ ...opts, actors: [{ ...a, at: [2] }] }, () => {}),
    /at /,
  );
});
test('stage close interrupts an unabortable pending atlas', async () => {
  const f = setup(new Promise(() => {}));
  const mounted = mount({ ...f.opts, actors: [{ id: 'x', atlas: 'sheet', frame: [8, 8] }] }, async () => ({
    dispose() {},
  }));
  await new Promise((r) => setImmediate(r));
  f.close();
  await assert.rejects(Promise.race([mounted, new Promise((resolve) => setImmediate(resolve))]), {
    name: 'AbortError',
  });
});

test('resolve the decoder beside the installed entry even after a version change', async () => {
  const { opts } = setup();
  const assets = {
    'components/community/three-assets@1.2.3/dist/index.mjs': { url: 'entry' },
    'components/community/three-assets@1.2.3/dist/decoders/meshopt_decoder.module.js': { url: 'encoded' },
  };
  opts.game.assets = { manifest: () => ({ assets }) };
  let resolved;
  await assert.rejects(mount(opts, async ctx => {
    resolved = ctx.decoderURL('meshopt_decoder.module.js');
    throw Error('end of probe');
  }), /end of probe/);
  assert.equal(resolved, 'encoded');
});
