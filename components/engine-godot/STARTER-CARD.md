# Set up a Lantern Pier trial card

Start from [Install and export](README.md#install-and-export). The `my-game` card folder should have `community/engine-godot` and `community/game-core` installed. Open the copied `godot-project` in the editor. Keep the card and editor project folders next to each other.

## Connect the card to the scene

Install [Node.js](https://nodejs.org/) if needed. Save the script below as `setup-lantern.mjs` next to `my-game`, then run `node setup-lantern.mjs`. Use it on the new card created for this walkthrough. It writes the card's game declaration, tool, context, opening and launch rule.

```js
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';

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
const core = componentKey('community/game-core', 'dist/index.mjs');
const starter = componentKey('community/engine-godot', 'dist/templates/starter.mjs');

const card = readJSON('card.json');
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
```

The default asset keys come from the installed versions in `hearthroom.lock.json`. The game core's entry is `dist/index.mjs`. The adapter's bundled starter contains the game definition and mounts Godot. The `game` declaration in `card.json` selects the engine and game tag. The `oracle` context and `encounter` tool match the IDs already used by the Godot starter.

The Oracle uses Seed SC 260215 with room for one short encounter. The 2,048-token context budget includes the reply, which is limited to 192 tokens. The platform stops a call before sending it if the admission quote exceeds 33 credits.

When you leave out `contextBudget` and `maxOutputTokens`, the platform estimates the credits to reserve using the available context window and the model's output ceiling. A short reply can still require a large reservation. Set `contextBudget` to fit the preset, tools, player input, history and reply. Set `maxOutputTokens` high enough for a complete answer or tool call. Check the reservation with `card push --dry-run` and check the final charge in **Card activity** after a real reply.

## Export and test

In Godot, install the export templates for your exact editor version through **Editor → Manage Export Templates**. Before exporting, create `build` in `godot-project` and `assets/godot` in `my-game`. Under **Project → Export**, use the starter's **Web** preset with **Thread Support** off. Export to `build/game.html`.

You can also export from a shell if the Godot executable is available as `godot`.

```sh
mkdir -p godot-project/build my-game/assets/godot
godot --headless --path godot-project --export-release Web build/game.html
```

Copy `game.js`, `game.wasm`, `game.pck` and any generated `game.audio.worklet.js` and `game.audio.position.worklet.js` from `godot-project/build/` to `my-game/assets/godot/`. Leave the HTML file in the editor folder.

```sh
hearthroom media manifest my-game
hearthroom game check my-game
hearthroom card check my-game
hearthroom game preview my-game
```

In the local preview, **Step North** should advance the day and **Ask Oracle (AI)** should add a simulated reply. From an account enabled for the game test, run `hearthroom card push my-game --dry-run` to check the Oracle's admission estimate. Then push with `hearthroom card push my-game` and open the printed **Play** link. The card is a private trial and expires three days after its last push. Verify the encounter in the scene and the call under **Card activity**. A fallback log entry about fog settling does not by itself confirm that a model replied.

When you share the Play link for an unlisted card before its content rating is approved, readers must sign in and enable **Show adult content** under **Settings → Content**. You can preview the card from your author account, so check the shared link with a reader’s account.
