import { copyFileSync, existsSync, statSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const dir = 'my-game';
const readJSON = file => JSON.parse(readFileSync(`${dir}/${file}`, 'utf8'));
const writeJSON = (file, value) => writeFileSync(
  `${dir}/${file}`,
  JSON.stringify(value, null, 2) + '\n',
);
const lock = readJSON('hearthroom.lock.json');
function componentKey(id, file) {
  const installed = lock.components.find(entry => entry.id === id);
  if (!installed) throw new Error(`Install ${id} in my-game first.`);
  return `${installed.dir.replace(/^assets\//, '')}/${file}`;
}
const core = componentKey('official/game-core', 'dist/index.mjs');
const starter = componentKey('community/engine-godot', 'dist/templates/starter.mjs');

const card = readJSON('card.json');
// A fresh CLI card has two placeholder comments. Never replace an author's writing.
const fresh = (name, comment) => {
  const text = readFileSync(dir + '/' + name, 'utf8').trim();
  return !text || text === '<!-- ' + comment + ' -->';
};
if (card.name !== 'my-game' || card.type !== 'story' || card.game || card.tools || card.hosting ||
    !fresh('welcome.md', 'Opening message the character sends first.') ||
    !fresh('definition.md', 'Private definition of the character: who they are, how they speak, what the story is about.') ||
    ['rules.json', 'contexts', 'assets/godot', 'preview/game-replies.json'].some(path => existsSync(dir + '/' + path))) {
  throw new Error('Use a fresh card created with hearthroom card init my-game. Keep your existing work.');
}

const build = 'godot-project/build/';
const files = ['game.js', 'game.wasm', 'game.pck'];
for (const audio of ['game.audio.worklet.js', 'game.audio.position.worklet.js']) {
  if (existsSync(build + audio)) files.push(audio);
}
for (const name of files) {
  const info = statSync(build + name, { throwIfNoEntry: false });
  if (!info?.isFile() || !info.size) throw new Error('Export ' + build + name + ' from the Web preset first.');
}

mkdirSync(dir + '/assets/godot');
for (const file of files) copyFileSync(build + file, dir + '/assets/godot/' + file);

card.game = { engine: 'godot', tags: [19] };
card.hosting = { assets: 'library' };
card.tools = [{
  name: 'encounter',
  description: 'Describe one brief fictional encounter on the lantern pier.',
  schema: {
    type: 'object',
    properties: {
      caption: { type: 'string', minLength: 1, maxLength: 200 },
      shardDelta: { type: 'integer', minimum: -1, maximum: 3 },
      lanternDelta: { type: 'integer', minimum: -1, maximum: 1 },
    },
    required: ['caption', 'shardDelta', 'lanternDelta'],
    additionalProperties: false,
  },
}];
writeJSON('card.json', card);

mkdirSync(`${dir}/contexts`, { recursive: true });
writeJSON('contexts/oracle.json', {
  id: 'oracle',
  name: 'Lantern Oracle',
  preset: 'contexts/oracle.preset.json',
  history: 'none',
  assembly: 'platform',
  playerLore: 'deny',
  playerPersona: 'omit',
  tools: ['encounter'],
  model: { family: 'Seed SC 260215' },
  contextBudget: 2048,
  maxOutputTokens: 192,
  maxChargePerCall: 33,
});
writeJSON('contexts/oracle.preset.json', {
  schemaVersion: 'hearthroom.st-preset.v1',
  st: {
    prompts: [
      {
        identifier: 'main',
        role: 'system',
        content: 'You are the oracle at a lantern-lit pier. Use the encounter tool to describe what the player finds in one sentence. Choose small changes to shards and lantern light that match the encounter.',
      },
      { identifier: 'chatHistory', marker: true },
      { identifier: 'input', role: 'user', content: '{{lastUserMessage}}' },
    ],
    prompt_order: [{
      character_id: 0,
      order: ['main', 'chatHistory', 'input'].map(identifier => ({ identifier, enabled: true })),
    }],
  },
  selection: { profileId: 0 },
});

const opening = '⟦hearthroom-game-launch⟧';
writeFileSync(`${dir}/definition.md`, 'Explore a lantern-lit pier and ask its oracle what lies in the fog.\n');
writeFileSync(`${dir}/welcome.md`, opening + '\n');
writeJSON('rules.json', {
  cardFormat: 'tavern',
  pageMode: 'sandbox',
  mountLayer: 'over',
  rules: [{
    id: 'game-launch',
    name: 'Launch Lantern Pier',
    enabled: true,
    find: opening,
    replace: `<script type="module">
const manifest = /*hr:manifest*/{"version":1,"assets":{}}/*/hr:manifest*/;
const sdk = window.sdk;
const url = key => new URL(manifest.assets[key].url, location.origin).href;
const { createGame } = await import(url(${JSON.stringify(core)}));
const { starterGameDef, mountGodotStarter } = await import(url(${JSON.stringify(starter)}));
const game = createGame(starterGameDef, sdk, { assetManifest: manifest });
await mountGodotStarter({ sdk, game });
</script>`,
  }],
});

// Preview reads this fixture locally. The live card uses its own Oracle context.
mkdirSync(dir + '/preview', { recursive: true });
writeJSON('preview/game-replies.json', {
  'oracle:encounter': {
    args: { caption: 'A silver fish circles the pier. Your lantern burns brighter.', shardDelta: 1, lanternDelta: 1 },
  },
});
