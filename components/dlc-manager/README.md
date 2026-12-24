# In-game DLC manager

`community/dlc-manager` lists the DLC you published for your card inside the game, shows which are on, and lets the player switch them without leaving. It saves the game before the page reloads, brings the player back to the same screen, and tells them what changed.

It covers the card author's own DLC only. Add-ons made by players are not listed. You can use the ready-made list, or take the state and the switch and draw your own.

**When to use it**: Choose this when your game has DLC such as character packs, maps or stories that players should find while playing. To switch lore packs inside one DLC, use `sdk.workshop.packs` instead.

![DLC list drawn by community/dlc-manager in a game's settings screen.](media/preview.webp)

*DLC list drawn by `community/dlc-manager` in a game's settings screen.*

## Install

```sh
hearthroom component add community/dlc-manager --dir my-game
hearthroom media manifest my-game
```

Files go to `assets/components/community/dlc-manager@<version>/`. Give `dist/index.mjs` a short key such as `dlc-manager` in the asset manifest, so later upgrades need no code change.

## Minimal example

```js
const { createDlcManager } = await import(url('dlc-manager'));

const dlc = createDlcManager({
  sdk,
  beforeReload: () => (playing ? game.save.checkpoint() : true),  // save the game; the switch is dropped if this fails
  screen: () => currentScreen,                                    // a small JSON value, handed back after the reload
  onResume: (screen) => openScreen(screen),                       // the page has reloaded for a switch
});

await restoreGame();                                              // your own code: load the save first
await dlc.load();

// In the settings screen:
const remove = dlc.render(document.querySelector('#dlc'));
```

## API

### `createDlcManager(options)`

| Option | Required | Description |
|---|---|---|
| `sdk` | Yes | The sandbox `sdk`, or `window.stage` on an ordinary page |
| `beforeReload({ id, on })` | Yes | Saves the game. If it throws, returns `false` or returns `{ ok: false }`, nothing is switched. The platform waits up to 5 seconds. When no game has started, `game.save.checkpoint()` has nothing to save and refuses, so return `true` instead |
| `screen()` | No | Returns the screen to come back to, as a small JSON value |
| `onResume(screen)` | No | Called once on the page after the reload, when the list has been read, with what `screen()` returned |
| `words(item)` | No | Your own `{ name, summary }` for a DLC, when the published ones are too long here. `summary: ''` leaves it out |
| `locale`, `copy` | No | The language, and your own wording. `copy: { title: 'Expansions' }` changes the heading |
| `store` | No | `{ get, set, remove }` for the note kept across the reload; it must answer at once, without promises. The default is this tab's `sessionStorage` |

### Methods

| Method | Description |
|---|---|
| `render(container, { heading? })` | Draws the list and returns a function that removes it. `heading: false` hides the heading |
| `load()` | Reads the list. Call it when the page starts; `render()` also calls it |
| `set(id, on)` | Switches one DLC. Call it directly in the click handler |
| `getState()`, `subscribe(listener)` | The current state, and a callback for changes; `subscribe` returns an unsubscribe function |
| `dismiss()`, `dispose()` | Clears the result message; stops everything |

Create one manager per page; `render()` can be called more than once.

### State

| Field | Description |
|---|---|
| `phase` | `loading`, `ready`, `error`, or `unsupported` when the platform does not offer the feature |
| `scope` | `chat`: a switch changes this chat only. `new`: there is no chat yet, so it applies to new chats |
| `canChange` | `false` when the player is not signed in |
| `items` | `{ id, name, summary, coverUrl, rating, kinds, on, state, costs, reloads, confirm, locked }` |
| `busy` | `{ id, on, reloading }` while a switch is in progress |
| `notice` | The last result: `{ kind: 'changed', … }`, or `{ kind: 'failed', key, … }` |

`createDlcCore` is the same without `render()`, `locale` and `text`. `DLC_TEXT` holds the wording in five languages.

## When something goes wrong

The list tells the player what happened. For your own screen, read `getState()`: a refused switch leaves `notice` as `{ kind: 'failed', key, … }`. Except when the connection drops, the DLC stays as it was.

| What happened | How to tell | What to do |
|---|---|---|
| The save failed, or took more than 5 seconds | `key: 'save'` | Check `beforeReload`: it must return within 5 seconds and must not return `false` once the save is done |
| `set()` was not called straight from a click | `key: 'gesture'` | Call it in the click handler, with nothing awaited before it |
| The AI is still replying, or the last switch has not finished | `key: 'busy_reply'`, `'busy_calls'`, `'busy_set'` | Nothing. The player switches again afterwards |
| The player is not signed in, or has not confirmed their age | `key: 'login'`, `'adult'` | Nothing |
| The connection dropped during a switch | `key: 'network'` | It may have gone through, so do not call it a failure. The next `load()` reads the list and settles it |
| The page reloaded, but the DLC did not switch | `key: 'unchanged'` | Nothing. The player can try again |
| The list could not be read | `phase: 'error'` | `render()` shows a Try again button. On your own screen, call `load()` again |
| The platform does not offer switching here | `phase: 'unsupported'` | Let the game go on. The list points to Extensions in the chat menu |

## FAQ

**Why is there no switch on some DLC?**
A DLC you set to be added by default can be turned off only after a chat starts. Before that, the list explains this instead of showing a switch.

**Does a switch affect a game in progress?**
The page reloads, so restore the game from your save. If a DLC supplies data such as characters, copy what a match needs into its state when the match starts.

**How do I match my card's look?**
The list uses the card's `--chat-*` colours. Its styles are in a CSS layer, so plain rules in your card for `.hr-dlc-row` and the other `.hr-dlc-*` classes take priority.

**A DLC has no name or cover. Is that a bug?**
No. The platform hides both until the player confirms their age. The list shows an 18+ label, and the platform opens the confirmation when the player turns it on.
