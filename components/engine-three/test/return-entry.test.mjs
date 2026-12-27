import { installDom, fakeGame } from '../../../test/support/fake-env.mjs';
import { fakeStage } from '../../../test/support/fake-stage.mjs';
import { returnEntryCases } from '../../../test/support/return-entry-cases.mjs';
import { createThreeAdapter } from '../src/adapter.mjs';

returnEntryCases('engine-three', ({ returnEntry } = {}) => {
  installDom();
  const page = fakeStage(), renderers = [];
  let fail = false, volume = 1;
  class Node3 { constructor() { this.children = []; this.userData = {}; } add(o) { this.children.push(o); } clear() { this.children = []; } traverse(fn) { fn(this); } }
  const THREE = {
    WebGLRenderer: class {
      constructor() { this.domElement = document.createElement('canvas'); renderers.push(this); }
      setPixelRatio() {} setSize() {} setAnimationLoop() {} render() {}
      dispose() { this.gone = true; }
    },
    Scene: Node3,
    PerspectiveCamera: class extends Node3 { updateProjectionMatrix() {} },
    AudioListener: class extends Node3 { constructor() { super(); this.context = {}; volume = 1; } setMasterVolume(v) { volume = v; } },
    Raycaster: class {}, Vector2: class {},
    TextureLoader: class { setCrossOrigin() {} }, AudioLoader: class {},
  };
  const scene = { create() { if (fail) { fail = false; throw new Error('no picture'); } } };
  const adapter = createThreeAdapter({ THREE, sdk: page.sdk, scene, returnEntry });
  return { page, game: fakeGame(), adapter, live: () => renderers.some((r) => !r.gone), mounts: () => renderers.length, silent: () => volume === 0, failNext: () => { fail = true; } };
});
