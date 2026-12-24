# Chat state sync

When a player rewinds, regenerates, branches or switches conversations, this keeps the values in your card in the matching state. You first say who is in charge of each field: your code changes things like HP and items, AI replies decide things like mood and location, and neither overwrites the other.

It only handles data. It has no screen and does not call the AI.

**When to use it**: Cards that track values in chat and want them to go back when the player rewinds. A full-page game that already saves with `official/game-core` does not need it. For a ready-made character sheet, pair it with `community/rpg-sheet-kit`.

![Values synced with chat-state-sync: the conversation on the left, and on the right the fields your code and the AI each control](media/cover.webp)

*Values synced with chat-state-sync: the conversation on the left, and on the right the fields your code and the AI each control*

## Install

To add it to a card you already have, install it first. Components it depends on come with it.

```sh
hearthroom component add community/chat-state-sync --dir my-game
hearthroom media manifest my-game
```

Then connect three files. You do this once per card, not once per component.

1. `rules.json`: if the card has none, use the whole file from the minimal example. If it has one, add the `game-launch` rule to `rules` and set `pageMode` to `sandbox`. If it was `classic`, check your existing styles afterwards.
2. `welcome.md`: add a line with `⟦hearthroom-game-launch⟧`. Players do not see it. Add it to each alternate opening too.
3. `assets/game/main.mjs`: your code, written like the minimal example. If the example also has files in `contexts/` or a tool for `card.json`, add those too.

When the files are in place, refresh the asset list and open the preview. Do this again whenever you add, change or remove a file under `assets/`:

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

The error `Cannot read properties of undefined (reading 'url')` means the asset list has not been refreshed. If the opening shows `⟦hearthroom-game-launch⟧`, first make sure `rules.json` has the `game-launch` rule, then refresh the asset list. Check an existing card with `hearthroom card check`; `game check` is only for cards made with `game init`.

New to the `hearthroom` command? See the [install guide](https://cli.hearthroom.club/guides/install/).

## Minimal example

These steps start from an empty folder and give you something running in the local preview. No credits are used.

**1. Create a card and install the component.**

```sh
hearthroom game init my-game --engine dom --language en
hearthroom component add community/chat-state-sync --dir my-game
```

**2. Replace the whole of `my-game/rules.json`.** This rule starts your code and only needs to be written once.

```json
{
  "pageMode": "sandbox",
  "cardFormat": "tavern",
  "mountLayer": "over",
  "rules": [
    {
      "id": "game-launch",
      "name": "Launch game",
      "find": "⟦hearthroom-game-launch⟧",
      "enabled": true,
      "replace": "<script type=\"module\">\nconst manifest = /*hr:manifest*/{\"version\":1,\"assets\":{}}/*/hr:manifest*/;\nconst url = (key) => new URL(manifest.assets[key].url, location.origin).href;\nconst use = (name, file = 'dist/index.mjs') => import(url(Object.keys(manifest.assets).find((k) => k.includes('/' + name + '@') && k.endsWith('/' + file))));\nconst { start } = await import(url('game/main.mjs'));\nawait start({ sdk: window.sdk, manifest, url, use });\n</script>"
    }
  ]
}
```

**3. Create `my-game/assets/game/main.mjs` with this code.**

```js
export async function start({ sdk, use }) {
  const { createChatStateSync } = await use('chat-state-sync');
  const sync = createChatStateSync({
    sdk,
    schema: {
      hp: { owner: 'code', initial: 20, min: 0, max: 20 },
      mood: { owner: 'model', initial: 'Calm', aliases: ['Mood'] },
    },
    onWarn: (info) => console.warn(info.code),
  });

  sdk.stage.open('content');
  const root = sdk.stage.el();
  root.innerHTML = '<p></p><button style="min-height:44px">Hit −4</button>';
  const [view, button] = root.children;

  const render = () => {
    const { hp, mood } = sync.getState();
    const { status } = sync.getMeta();
    view.textContent = `HP ${hp} · Mood ${mood} · ${status}`;
    button.disabled = status !== 'ready';
  };
  sync.onChange(render);
  button.onclick = () => sync.applyOps([{ op: 'add', path: 'hp', delta: -4 }]);

  await sync.start();
  render();
}
```

`sdk` is the platform interface every card gets. `use('name')` loads an installed component from the asset list; it takes no version number, so updating a component does not change your code. When an AI reply contains this block, the mood changes and HP does not, because your code is in charge of HP:

```
[status]
Mood: happy
hp: 1
[/status]
```

In `my-game/definition.md`, tell the AI to add this block to every reply.

**4. Refresh the asset list and open the preview.**

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

Open the address printed in the terminal. Press Ctrl-C to stop the preview.

**What you see:** One line of text with HP, mood and `ready`. Select `Hit −4` and HP drops to 16. Rewind in a real conversation and HP goes back with it.

## API

### `createChatStateSync(options)`

| Option | Default | Description |
|---|---|---|
| `sdk` | None | Without it, nothing is synced or saved. |
| `schema` | Required | Settings for each field; see the table below. |
| `onWarn(info)` | None | Called when something goes wrong. Check `info.code`. |
| `adapter` | None | Connects a character sheet; make it with `createRpgSheetAdapter()`. |
| `opHandlers` | `{}` | Custom operations: `(draft, op) => { … }`. |
| `statusBlock` | `'status'` | Name of the block in replies; `false` means do not read it. |
| `modelSourcePriority` | `'state-first'` | Which wins when both card variables and the block have a value. The other choice is `'status-first'`. |
| `extractModelState(item, current)` | None | Reads values from a reply your own way. |
| `saveKey` | `'chat_state_sync'` | Name used for the save. |
| `maxBytes` | `58000` | Size limit of the save, at most 65000. |
| `keepRecent`, `milestoneEvery`, `maxMilestones` | `12`, `10`, `6` | Recent checkpoints kept per conversation, the message interval for keeping older ones, and the most of those to keep. |
| `debounceMs` | `300` | How long after a change the save is written. |
| `pushCodeToState` | `true` | Whether fields marked `syncToState` are written back to card variables. |

Each `schema` field:

| Property | Description |
|---|---|
| `owner` | Required. `'code'` is changed by your code, `'model'` is decided by AI replies. |
| `initial` | Starting value. |
| `min`, `max` | Number range. Values outside it are pulled back into range. |
| `aliases` | Other spellings, such as `['Mood']`. |
| `private` | Left out of `getPublicState()`. |
| `syncToState` | Written back to card variables so the AI can see it too. |
| `validate(value)` | Your own check. The value is accepted only if it returns `true`. |

| Member | Description |
|---|---|
| `await start()` | Starts syncing. |
| `getState()`, `getCodeState()`, `getModelState()`, `getPublicState()` | Read the current values. |
| `applyOps(ops, options?)` | Changes values from your code; see below. |
| `applyCodePatch(patch)` | Sets new values for several fields directly. |
| `ingestModelState(input)` | Applies values from the AI for now; the next sync recalculates them. |
| `getMeta()` | Status information. Change values only once `status` is `'ready'`. |
| `onChange(fn)` | Called when values change. `fn` receives `{ state, meta, transition, … }`. Returns a function that cancels it. |
| `await syncNow()`, `checkpoint()`, `await flush()` | Sync now, keep a checkpoint, write the save now. |
| `dispose()` | Shuts it down without saving first. |

### Changing values

`applyOps` takes a list of operations:

| Operation | Description |
|---|---|
| `{ op: 'set', path, value }` | Sets a value. |
| `{ op: 'add', path, delta }` | Adds or subtracts. |
| `{ op: 'push', path, value, unique }`, `{ op: 'remove', path, value }` | Add to or remove from a list. |
| `{ op: 'merge', path, value }`, `{ op: 'delete', path }` | Merge an object, delete. |

By default, if any one operation is invalid, none of them are applied; `{ atomic: false }` skips only the invalid ones. With an `idempotencyKey`, the same set of operations is not applied twice. Returns `{ ok, applied, rejected, state }`.

### Connecting a character sheet

```js
const adapter = createRpgSheetAdapter(sheet, { field: 'sheet' });
const sync = createChatStateSync({
  sdk,
  adapter,
  schema: { sheet: { owner: 'code' } },
});
```

`sheet` is made with `createRpgSheet()` from `rpg-sheet-kit`. Once connected, `applyOps` also accepts operations such as `item.add` and `stat.adjust`.

Other exports: `defineOwnership`, `applyStateOps`, `readHistorySnapshot`, `createSnapshotStore`, `parseStatusBlock(text, blockName?)`, `extractVariablesData`, `unwrapMvuValue`, and small functions for computing identifiers.

## Errors

A wrong `schema` throws a `TypeError` as soon as you create it:

| Message | Cause and fix |
|---|---|
| `Field "…" must declare owner as "code" or "model"` | The field has no `owner`. |
| `Invalid or forbidden schema field key: …` | The name is not allowed, such as `rules`, `truth`, `solution` or `preset`. Use another. |
| `Alias "…" collides across fields` | Two fields use the same alias. |

A failed operation throws nothing. The reason is in `rejected[].reason`: `undeclared` (no such field), `owned_by_model` (the AI is in charge of this field), `invalid_value`, `validation_failed`, `unknown_op`.

Common `code` values in `onWarn`:

| `code` | Cause and fix |
|---|---|
| `OWNERSHIP_VIOLATION` | The AI tried to change a field your code is in charge of, or the other way around. It was blocked; the field names are in `info.violations`. |
| `SNAPSHOT_TOO_LARGE` | The data is too large to save. Put less in the fields. |
| `HOST_DENIED` | The platform does not allow saving, for example because the player is not signed in. |
| `HISTORY_INVALID`, `HISTORY_LIMIT` | The full chat history could not be read, so nothing was synced this time. |

## Limits and FAQ

**I changed a value right after the page opened. Why did it change back?**
The chat history had not finished loading. Wait until `getMeta().status` is `'ready'`, as the button in the example does.

**The values are wrong after rewinding a long way?**
Each conversation keeps only the latest 12 checkpoints, plus a few older ones. Rewinding further uses an earlier checkpoint, and beyond that the initial values. Raise `keepRecent` if you need more accuracy, but the save gets larger.

**What should I do before closing the screen?**
Run `await sync.flush()` and then `dispose()`, so recent changes are not lost.

**When do `min` and `max` apply?**
When you change a whole field with `set`, `add` or `applyCodePatch`, and when the AI supplies a value. `push`, `merge` and values nested inside a field are not checked.

**I wrote the mood as "happy, a bit tired". Why did it become something else?**
Commas are read as a list. Ask the AI to write a single word, or read it yourself with `extractModelState`.
