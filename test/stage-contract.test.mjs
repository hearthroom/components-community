import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { buildStageContract } from '../scripts/sync-stage-contract.mjs';

const read = path => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'));
const source = read('./fixtures/stage/public-sdk.json');
const policy = read('./fixtures/stage/coverage.json');
const generated = read('../contracts/stage-public.json');

test('the independently pinned public surface agrees with the committed bridge contract', () => {
  assert.deepEqual(buildStageContract(source, policy), generated);
  assert.equal(generated.bridgeVersion, 1);
  assert.equal(Object.keys(generated.methods).length, 122);
  assert.equal(Object.keys(generated.events).length, 24);
  assert.equal(Object.values(generated.methods).filter(x => x.kind === 'unsupported').length, 10);
  assert.equal(generated.methods['main.onCompose'].kind, 'unsupported');
  assert.match(generated.methods['main.onCompose'].reason, /reverse callback/i);
  assert.equal(generated.methods['save.version'], undefined);
  assert.equal(generated.methods.version.kind, 'read');
  assert.equal(generated.methods['context.run'].callback, 'delta');
  assert.equal(generated.methods['context.run'].params.at(-1).optional, true);
  assert.deepEqual(Object.keys(generated.methods).filter(k => generated.methods[k].cancel),
    ['context.run', 'room.ai.ask', 'room.ai.run']);
  assert.deepEqual(generated.events['history:change'],
    { source: 'history.onChange', payload: 'HistoryChange', supported: true });
});

test('an SDK addition, removal, changed signature, event drift, or duplicate fails validation', () => {
  for (const mutate of [
    s => { s.sdk.signatures['room.newMethod'] = { params: [], returns: 'void' }; },
    s => { delete s.sdk.signatures['context.run']; },
    s => { s.sdk.signatures['room.ai.run'].params[2].optional = true; },
    s => { s.sdk.signatures['room.ai.ask'].params[0].name = 'id'; },
    s => { s.events.names.pop(); },
    s => { s.events.names.push(s.events.names[0]); },
    s => { s.events.payloadTypes.ready = 'string'; },
    s => { delete s.sdk.properties.version; },
    s => { s.sdk.types.ContextRunOptions = 'interface ContextRunOptions {}'; },
    s => { s.sdk.types.RoomAiRunOptions = 'interface RoomAiRunOptions {}'; },
  ]) {
    const changed = structuredClone(source);
    mutate(changed);
    assert.throws(() => {
      assert.deepEqual(buildStageContract(changed, policy), generated, "Stage bridge contract drift");
    }, /contract|classification|signature|event|property/i);
  }
});

test('methods, readable properties and subscription aliases cannot collide', () => {
  const withProperty = structuredClone(source), duplicateProperty = structuredClone(policy);
  withProperty.sdk.properties['context.run'] = 'string';
  duplicateProperty.properties.push('context.run');
  assert.throws(() => buildStageContract(withProperty, duplicateProperty), /duplicate/i);

  const withEvent = structuredClone(source), duplicateEvent = structuredClone(policy);
  withEvent.events.names.push('history:change');
  withEvent.events.payloadTypes['history:change'] = 'HistoryChange';
  duplicateEvent.events['history:change'] = true;
  assert.throws(() => buildStageContract(withEvent, duplicateEvent), /duplicate/i);
});
