// Run with the game-sdk.js embedded in the locally pinned CLI preview.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createContext, runInContext } from 'node:vm';

const file = process.argv[2];
if (!file) throw new Error('Pass the CLI preview game-sdk.js source file.');
const preview = readFileSync(file, 'utf8');
const read = path => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'));
const scenario = read('./stage-seats-case.json');
const card = read('./card/card.json');
const contexts = scenario.clues.map(({ seat }) => read(`./card/contexts/seat_${seat.toLowerCase()}.json`));
const histories = Object.fromEntries(contexts.map(c => [c.id, c.history]));

function setup(mode, channelHistories = histories) {
  const storage = new Map();
  const window = { __HR_GAME_PREVIEW_CONFIG__: {
    mode, channelHistories, locale: 'en',
    replies: Object.fromEntries(contexts.map((c, i) => [c.id, 'PUBLIC_WITNESS_' + scenario.clues[i].seat])),
    toolSchemas: Object.fromEntries(card.tools.map(t => [t.name, t.schema])),
  } };
  const document = {
    querySelector: () => null, getElementById: () => null, documentElement: { setAttribute() {} },
  };
  const realm = createContext({
    window, document, location: { search: '' }, sessionStorage: {
      getItem: key => storage.get(key),
      setItem: (key, value) => storage.set(key, value),
    }, setTimeout, clearTimeout, URLSearchParams, TextEncoder, crypto: globalThis.crypto, console,
  });
  runInContext(preview, realm, { filename: 'preview-game-sdk.js' });
  const parse = runInContext('JSON.parse', realm);
  const sdk = window.sdk;
  const bind = (object, names) => Object.fromEntries(names.map(name => [
    name, (...args) => object[name](...parse(JSON.stringify(args))),
  ]));
  // The same JSON handoff used by an engine produces objects in the SDK realm.
  const context = bind(sdk.context, ['run', 'list']);
  const previewRun = context.run;
  // The live Provider selects a sole declared tool even with no options.tool.
  context.run = (name, vars, options = {}) => {
    const tools = contexts.find(c => c.id === name)?.tools ?? [];
    const tool = options.tool ?? (tools.length === 1 ? tools[0] : undefined);
    return previewRun(name, vars, { ...options, tool });
  };
  return {
    capabilities: () => sdk.capabilities(),
    channel: bind(sdk.channel, ['append', 'restore', 'checkpoint']),
    context,
    save: bind(sdk.save, ['get', 'set']),
  };
}

async function round(sdk) {
  await sdk.channel.restore(null);
  await sdk.channel.append([
    { kind: 'brief', speaker: 'Host', audience: ['all'], text: scenario.brief },
    ...scenario.clues.map(({ seat, marker, text }) => ({
      kind: 'clue', speaker: 'Host', audience: [seat], text: marker + ' ' + text,
    })),
  ]);
  const instance = 'test-witness';
  const publicStatements = [];
  for (const [i, context] of contexts.entries()) {
    const result = await sdk.context.run(context.id, { task: 'Give your public statement.' }, { instance });
    assert.equal(result.status, 'complete');
    assert.equal(result.toolCall, null, 'Witness speech unexpectedly selected a tool');
    assert.ok(result.text.trim(), 'No witness statement');
    const { entries } = await sdk.context.list(context.id, { instance });
    const input = entries.find(entry => entry.role === 'user').content;
    for (const [j, { marker }] of scenario.clues.entries()) {
      assert.equal(input.split(marker).length - 1, Number(i === j), `Witness ${i + 1} saw the wrong briefing`);
    }
    let after = -1;
    for (const statement of publicStatements) {
      const next = input.indexOf(statement, after + 1);
      assert.ok(next > after, 'A public statement was missing or out of order');
      after = next;
    }
    const statement = result.text;
    publicStatements.push(statement);
    await sdk.channel.append({ kind: 'speech', audience: ['all'], text: statement });
  }
  const votes = [];
  for (const context of contexts) {
    const vote = await sdk.context.run(context.id, { task: 'Vote for A, B or C.' }, { instance, tool: 'seat_vote' });
    assert.equal(vote.settled, true);
    assert.equal(vote.status, 'complete');
    assert.equal(vote.toolCall?.valid, true);
    assert.equal(vote.toolCall.name, 'seat_vote');
    assert.ok(card.tools[0].schema.properties.target.enum.includes(vote.toolCall.args.target));
    votes.push(vote.toolCall.args.target);
  }
  const { token } = await sdk.channel.checkpoint();
  await sdk.save.set('stage-seats-logbook', { token, summary: votes.join(', ') });
  await sdk.channel.restore(null);
  await sdk.channel.restore(sdk.save.get('stage-seats-logbook').token);
  const retained = await sdk.context.list(contexts[2].id, { instance });
  assert.equal(retained.entries.filter(x => x.role === 'user').length, 2);
}

await round(setup('normal'));
const leaked = structuredClone(histories);
leaked.seat_a.select.audience.push('B');
await assert.rejects(round(setup('normal', leaked)), /saw the wrong briefing/);
const offline = setup('no-contexts');
assert.equal(offline.capabilities().channels, false);
await assert.rejects(offline.channel.append({ kind: 'brief', audience: ['all'], text: 'No channel' }), { code: 'NOT_SUPPORTED' });
console.log('CLI preview: three filtered model inputs, ordered statements, three valid votes, save/restore and offline refusal.');
