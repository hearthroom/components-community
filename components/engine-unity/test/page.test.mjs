import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

test('local page handles player actions, simulated turn and session save with no account', async () => {
  const html = readFileSync(new URL('../templates/Starter/Assets/WebGLTemplates/FiveStars/index.html', import.meta.url), 'utf8');
  const canvas = new EventTarget(), sent = [], saved = new Map();
  const player = { SendMessage: (_obj, _method, data) => sent.push(JSON.parse(data)) };
  const context = {
    document: { getElementById: id => id === 'game' ? canvas : {} },
    sessionStorage: { getItem: k => saved.get(k) ?? null, setItem: (k, v) => saved.set(k, v) },
    createUnityInstance: async () => player,
  };
  vm.runInNewContext(html.match(/<script>([\s\S]+?)<\/script>/)[1], context);
  await new Promise(resolve => setImmediate(resolve));
  const call = req => { canvas.hearthroomRequest(1, JSON.stringify(req)); return sent.at(-1); };
  assert.equal(call({type:'restore'}).ok, false);
  call({type:'dispatch',command:'collect'});
  call({type:'checkpoint'});
  assert.equal(JSON.parse(call({type:'turn',steps:[{step:'aiCollect'}]}).state).count, 2);
  assert.equal(JSON.parse(call({type:'restore'}).state).count, 1);
  assert.equal(call({type:'other'}).ok, false);
});

test('local export shows progress and offers reload on an allocation failure', async () => {
  const html = readFileSync(new URL('../templates/Starter/Assets/WebGLTemplates/FiveStars/index.html', import.meta.url), 'utf8');
  const note = {}, retry = {}, canvas = new EventTarget();
  let progress, reloads = 0;
  const ctx = {
    document: { getElementById: id => ({game:canvas,note,retry})[id] },
    location: { reload: () => reloads++ },
    createUnityInstance: async (_canvas,_config,update) => {
      update(.65);
      progress=note.textContent;
      throw Error('Out of memory');
    },
  };
  vm.runInNewContext(html.match(/<script>([\s\S]+?)<\/script>/)[1],ctx);
  await new Promise(resolve=>setImmediate(resolve));
  assert.match(progress,/65%/);
  assert.match(note.textContent,/memory/i);
  assert.equal(retry.hidden,false);
  retry.onclick();
  assert.equal(reloads,1);
});
