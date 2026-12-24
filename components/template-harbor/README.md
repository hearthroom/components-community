# Harbor mini-game template

A complete small game that is ready to play, and that you can also adapt into your own. The player sails a boat on a 6×6 sea, picks up crates and sells them back at the dock. Earn 10 coins before the fuel runs out to win. Along the way, you can ask a harbormaster played by the AI to decide the weather ahead.

It has only the rules; you write the screen yourself. It is a template for learning, not a work ready to publish.

**When to use it**: Your first game card, when you want to see how rules, randomness, events and AI steps are written together. You do not need it if you already have your own rules.

![The harbormaster’s forecast takes effect and the sea turns stormy](media/forecast.webp)

*The harbormaster’s forecast takes effect and the sea turns stormy*

## Install

To add it to a card you already have, install it first. Components it depends on come with it.

```sh
hearthroom component add community/template-harbor --dir my-game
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
hearthroom component add community/template-harbor --dir my-game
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

Installing it also adds the harbormaster’s AI settings (`contexts/harbormaster.json`) and the `weather` tool in `card.json`, so you do not copy them yourself.

**3. Create `my-game/assets/game/main.mjs` with this code.**

```js
export async function start({ sdk, manifest, use }) {
  const { createGame } = await use('game-core');
  const { harbor, SIZE, DOCK, GOAL, crateCells } = await use('template-harbor', 'dist/harbor.mjs');
  const game = createGame(harbor, sdk, { assetManifest: manifest });

  sdk.stage.open('full');
  const root = sdk.stage.el();
  root.innerHTML = `
    <pre style="font-size:22px;line-height:1.5"></pre>
    <p id="info"></p>
    <button data-dir="n">↑</button> <button data-dir="s">↓</button> <button data-dir="w">←</button> <button data-dir="e">→</button>
    <button id="dock">Dock and sell</button> <button id="ask">Ask the harbormaster about the weather</button>
    <p id="line"></p>`;
  const $ = (q) => root.querySelector(q);

  const draw = () => {
    const { boat, coins, cargo, fuel, weather, over } = game.state;
    const crates = crateCells(game.state).map(([x, y]) => x + ',' + y);
    let map = '';
    for (let y = 0; y < SIZE; y += 1) {
      for (let x = 0; x < SIZE; x += 1) {
        if (x === boat.x && y === boat.y) map += '⛵';
        else if (crates.includes(x + ',' + y)) map += '📦';
        else map += x === DOCK.x && y === DOCK.y ? '⚓' : '🌊';
      }
      map += '\n';
    }
    $('pre').textContent = map;
    $('#info').textContent = `Coins ${coins}/${GOAL}  Cargo ${cargo}  Fuel ${fuel}  Weather ${weather}  ${over ?? ''}`;
  };
  game.on('state:change', draw);

  for (const button of root.querySelectorAll('[data-dir]')) {
    button.onclick = () => game.dispatch('move', { dir: button.dataset.dir });
  }
  $('#dock').onclick = () => {
    if (game.dispatch('dock', {}).ok) game.save.checkpoint();
  };
  game.on('weather:changed', (event) => { $('#line').textContent = event.line || event.kind; });
  $('#ask').onclick = async () => {
    $('#ask').disabled = true;
    try {
      await game.turn.run([{ step: 'forecast' }]);
    } catch (err) {
      $('#line').textContent = 'The harbormaster did not answer ' + (err.code ?? '');
    }
    $('#ask').disabled = false;
  };

  if (!(await game.save.restore())) {
    game.save.startNew();
    game.dispatch('start', {});
  }
  draw();
}
```

`sdk` is the platform interface every card gets. `use('name')` loads an installed component from the asset list; it takes no version number, so updating a component does not change your code.

**4. Refresh the asset list and open the preview.**

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

Open the address printed in the terminal. Press Ctrl-C to stop the preview.

**What you see:** A sea laid out in icons, the numbers for coins and fuel, and arrow buttons. Sail onto a crate with the arrows to pick it up, then return to the anchor and press “Dock and sell” to get coins. After you press “Ask the harbormaster about the weather”, the weather and the harbormaster’s words update. The game saves when you sell and when you ask about the weather, and a reload brings you back to that point. The crates are in different places each game. The AI in the preview is simulated and uses no credits.

## API

### Exports of `dist/harbor.mjs`

| Name | Description |
|---|---|
| `harbor` | The game rules to pass to `createGame` |
| `SIZE`, `DOCK`, `GOAL` | Side length of the sea, 6; dock coordinates, `{ x, y }`; coins needed to win, 10 |
| `crateCells(state)` | Crate positions, `[[x, y], …]` |

### Commands

| Command | Who can use it | Description |
|---|---|---|
| `start` | Player, system | Places the first crates. Call it once after starting a new game. |
| `move` | Player | `{ dir }`: `n`, `s`, `e`, `w`. Each tile uses 1 fuel, or 2 in a storm. In fog the boat carries at most two crates. |
| `dock` | Player | Sells the cargo at the dock and adds 4 fuel. In calm weather (`calm`) the price doubles. |
| `weather` | AI, system | `{ kind, line }`: `kind` is `calm`, `fog` or `storm`, and `line` is one sentence from the harbormaster. |

The AI step is called `forecast`. Run it with `game.turn.run([{ step: 'forecast' }])`.

### Events

`harbor:started`, `boat:moved`, `crate:picked`, `cargo:sold`, `weather:changed`, `harbor:over` (`result` is `won` or `lost`).

## Errors

When a command breaks the rules, `game.dispatch` returns `{ ok: false, error }`:

| `error` | Cause |
|---|---|
| `not started`, `not playing` | `start` has not been called yet, or this game is already over. |
| `already started` | `start` was called twice. Do not call it again after loading a save. |
| `off the map` | The boat would leave the sea. |
| `not at the dock`, `no cargo` | The boat is not at the dock, or carries no cargo. |
| `game over` | This game is already over. Start a new one. |

When the harbormaster’s answer is not in the expected format, the game picks a weather based on the number of coins and does not get stuck. When the whole call fails, `game.turn.run` throws; catch it with `try` as the example does.

## Limits and FAQ

**Want a 2D or 3D screen instead?**
Also install `community/engine-phaser` or `community/engine-three`. Their `dist/templates/harbor.mjs` has a matching scene, `harborScene`, and already includes these rules.

**How do I turn it into my own game?**
Copy the [source of the rules](https://github.com/hearthroom/components-community/blob/main/components/template-harbor/src/harbor.mjs) into a file of your own and edit that. Remember to change `id`. If you edit the installed file directly, an update overwrites it.

**Does asking about the weather cost credits?**
On a real card it does, and each call is charged by actual usage. It is called only when the player presses the button.
