// Build the v1 bridge description from a public Stage contract and reviewed coverage.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const exclusions = {
  'composer.hide': 'Controls the web composer layout.',
  'composer.show': 'Controls the web composer layout.',
  'composer.visible': 'Reads the web composer layout.',
  'context.setModel': 'Model selection belongs to the player through context.pickModel.',
  'context.showRunning': 'Controls the web running indicator.',
  'debug.log': 'May include author or player data.',
  'main.onCompose': 'Requires a reverse callback from the web composer. message.send messages apply only to game-initiated sends.',
  'stage.close': 'Canvas lifetime belongs to the loader.',
  'stage.el': 'Returns a DOM node.',
  'stage.open': 'Canvas lifetime belongs to the loader.',
};
const subscriptions = { on: 'event', 'history.onChange': 'history' };
const cancellable = new Set(['context.run', 'room.ai.ask', 'room.ai.run']);
const methodName = /^(?:[a-z][a-z0-9]*\.)*[a-z][a-z0-9]*$/i;
const unsafeName = /^(?:__proto__|constructor|prototype)$/;
const compareNames = (got, expected, label) => {
  assert.equal(new Set(got).size, got.length, `Duplicate ${label}`);
  assert.deepEqual([...got].sort(), [...expected].sort(), `${label} classification changed`);
};
const entries = object => Object.entries(object).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0);
const has = (obj, key) => Object.hasOwn(obj, key);

export function buildStageContract(source, coverage) {
  const { sdk, events, unreleased } = source;
  const hidden = new Set(unreleased);
  const released = (kind, name) => !hidden.has(`${kind}:${name}`);
  const signatures = entries(sdk.signatures).filter(([name]) => released('method', name));
  const properties = entries(sdk.properties).filter(([name]) => released('property', name));
  compareNames(signatures.map(([name]) => name), Object.keys(coverage.methods), 'Method');
  compareNames(properties.map(([name]) => name), coverage.properties, 'Property');
  const methodAndPropertyNames = [...signatures, ...properties].map(([name]) => name);
  assert.equal(new Set(methodAndPropertyNames).size, methodAndPropertyNames.length, 'Duplicate method or property name');
  compareNames(Object.keys(sdk.types), Object.keys(coverage.typeDigests), 'Public type');
  for (const [name, definition] of Object.entries(sdk.types)) {
    assert.equal(typeof definition, 'string', `Invalid type definition for ${name}`);
    const digest = createHash('sha256').update(definition).digest('hex');
    assert.equal(digest, coverage.typeDigests[name], `Public type signature changed for ${name}`);
  }
  assert.equal(new Set(sdk.capabilities).size, sdk.capabilities.length, 'Duplicate SDK capability');
  for (const name of sdk.capabilities) {
    if (!released('method', name) || !released('property', name)) continue;
    assert.ok(has(sdk.signatures, name) || has(sdk.properties, name), `Public capability lacks a signature or property: ${name}`);
  }
  const eventNames = events.names.filter(name => released('event', name));
  assert.ok(!eventNames.includes('history:change'), 'Duplicate history:change subscription alias');
  compareNames(eventNames, Object.keys(coverage.events), 'Event');
  compareNames(Object.keys(events.payloadTypes).filter(name => released('event', name)), eventNames, 'Event payload');

  const methods = signatures.map(([name, signature]) => {
    assert.ok(methodName.test(name) && !name.split('.').some(x => unsafeName.test(x)), 'Invalid SDK method name');
    const { params, returns } = signature;
    assert.ok(typeof returns === 'string' && Array.isArray(params), `Invalid signature for ${name}`);
    assert.equal(new Set(params.map(x => x.name)).size, params.length, `Duplicate parameter in ${name}`);
    for (const { name: parameter, type, optional, rest } of params) {
      assert.ok(/^[a-z][a-z0-9]*$/i.test(parameter) && !unsafeName.test(parameter) && typeof type === 'string',
        `Invalid parameter in ${name}`);
      assert.ok(optional === undefined || typeof optional === 'boolean', `Invalid optional parameter in ${name}`);
      assert.ok(rest === undefined || typeof rest === 'boolean', `Invalid rest parameter in ${name}`);
    }
    const decision = coverage.methods[name];
    assert.ok(['direct', 'adapted', 'unsupported'].includes(decision), `Missing classification for ${name}`);
    assert.equal(decision === 'unsupported', has(exclusions, name), `Review exclusion for ${name}`);
    const kind = decision === 'unsupported' ? 'unsupported' : has(subscriptions, name) ? 'subscribe' : 'call';
    const asynchronous = returns.startsWith('Promise<');
    assert.equal(asynchronous, sdk.async.includes(name), `Async signature changed for ${name}`);
    const description = {
      kind, params: params.map(p => ({ name: p.name, type: p.type, optional: p.optional === true, ...(p.rest ? { rest: true } : {}) })),
      returns, async: asynchronous,
    };
    if (has(subscriptions, name)) description.callback = subscriptions[name];
    if (name === 'context.run') description.callback = 'delta';
    if (cancellable.has(name)) description.cancel = true;
    if (kind === 'unsupported') description.reason = exclusions[name];
    return [name, description];
  });
  for (const [name, type] of properties) {
    assert.ok(methodName.test(name) && !name.split('.').some(x => unsafeName.test(x)), 'Invalid SDK property name');
    assert.equal(typeof type, 'string', `Invalid property type for ${name}`);
    methods.push([name, { kind: 'read', params: [], returns: type, async: false }]);
  }
  const eventEntries = eventNames.sort().map(name => {
    assert.equal(typeof coverage.events[name], 'boolean', `Missing classification for event ${name}`);
    assert.equal(typeof events.payloadTypes[name], 'string', `Missing payload type for event ${name}`);
    return [name, { source: 'sdk.on', payload: events.payloadTypes[name], supported: coverage.events[name] }];
  });
  eventEntries.push(['history:change', { source: 'history.onChange', payload: 'HistoryChange', supported: true }]);
  return { bridgeVersion: 1, methods: Object.fromEntries(methods), events: Object.fromEntries(eventEntries) };
}

function run() {
  const [mode, file] = process.argv.slice(2);
  if (!['--check', '--write'].includes(mode)) throw new Error('Usage: node scripts/sync-stage-contract.mjs --check|--write [public-contract.json]');
  const fixture = name => new URL(`../test/fixtures/stage/${name}.json`, import.meta.url);
  const source = JSON.parse(readFileSync(file ?? fixture('public-sdk'), 'utf8'));
  const coverage = JSON.parse(readFileSync(fixture('coverage'), 'utf8'));
  const contract = buildStageContract(source, coverage);
  const output = new URL('../contracts/stage-public.json', import.meta.url);
  if (mode === '--write') {
    // One record per line keeps reviewed changes to signatures easy to see.
    const rows = table => Object.entries(table).map(([key, value]) => `    ${JSON.stringify(key)}: ${JSON.stringify(value)}`).join(',\n');
    writeFileSync(output, `{\n  "bridgeVersion": 1,\n  "methods": {\n${rows(contract.methods)}\n  },\n  "events": {\n${rows(contract.events)}\n  }\n}\n`);
  } else {
    assert.ok(JSON.stringify(JSON.parse(readFileSync(output, 'utf8'))) === JSON.stringify(contract),
      'Stage bridge contract is stale. Review the public changes before regenerating.');
  }
  console.log(`Stage bridge v1: ${Object.keys(contract.methods).length} methods and properties, ${Object.keys(contract.events).length} events.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) run();
