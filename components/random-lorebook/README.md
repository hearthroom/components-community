# Random lorebook

Give a scene a pool of "who might show up"; when the story gets there, draw. Only the drawn character's lorebook entry is loaded.

Lorebooks load entries by keyword. To build "you might run into someone at the night market", the usual way is to key entries on names — but then nobody appears until the player says the name, and a tech-savvy player can type every name in turn and fish out entries they were never meant to see. This component swaps the pool entries' keys for codes private to your card: who appears is decided by weights and your card's state, and the code is attached to the message only at the moment of the draw. Names are no longer keys, so fishing comes up empty.

**When to use it**: random encounters (who's at the market tonight), random events (does this room hold a chest or a monster), story forks (who walks into the bookshop on a rainy night). A card whose cast is fixed and spoiler-free doesn't need it.

![The night-market pool draws Ama; only her entry loads, and typing every name fishes out nothing](media/cover.webp)

*The night-market pool draws Ama; only her entry loads, and typing every name fishes out nothing*

## Install

```sh
hearthroom component add community/random-lorebook --dir my-game
hearthroom component add community/chat-state-sync --dir my-game
hearthroom media manifest my-game
```

If you don't have the `hearthroom` command yet, see the [install guide](https://cli.hearthroom.club/). This component itself needs no other components and never calls the AI; the second line installs `chat-state-sync`, which the minimal example uses for saving — skip it if you bring your own save mechanism.

## Minimal example

**1. Add `pool-setup.mjs` to your card folder**, replace the middle section with your pools, then run `node pool-setup.mjs`. It rewrites `lorebook.json` (swapping pool entries' keys for codes) and writes `assets/game/pools.mjs` (including your card's salt, so the codes match later). Back up `lorebook.json` first. Changed a pool or an entry? Just run it again.

```js
import { readFileSync, writeFileSync } from 'node:fs';
const dir = './assets/components/community/';
const { readdirSync } = await import('node:fs');
const version = readdirSync(dir).filter((name) => name.startsWith('random-lorebook@')).at(-1);
const { create, bind } = await import(`${dir}${version}/dist/index.mjs`);

// Only this section needs changing
const salt = 'replace with your own random string, then never change it';
const pools = [
  { name: 'night market', mode: 'redraw', items: [
    { entry: 'Ama', base: 40, mods: [{ when: { stat: 'bond.Ama', gte: 50 }, add: 20 }] },
    { entry: 'Old Anchor', base: 25, mods: [{ when: { prog: { main: { act: 3 } } }, mul: 0 }] },
    { entry: null, base: 35 }] },                                  // entry: null = nobody this time
  { name: 'rainy bookshop', mode: 'lock', line: 'main', items: [
    { entry: 'regular', base: 60 }, { entry: 'stranger', base: 30 }, { entry: null, base: 10 }] }];

const P = create({ salt, pools });
const book = JSON.parse(readFileSync('lorebook.json', 'utf8'));
const { lorebook, done, bad, missing } = bind(book, P);
writeFileSync('lorebook.json', JSON.stringify(lorebook, null, 2));
writeFileSync('assets/game/pools.mjs', `export default ${JSON.stringify({ salt, pools }, null, 2)};\n`);
console.log(`Rewrote ${done.length} entries. Constant entries can't hide (fix yourself):`, bad, 'Pool names with no entry:', missing);
```

**2. Draw and send the player's line from your code.** Call `draw` when the scene starts; `attach` keeps `lock` pools' codes riding along. Below is the full `assets/game/main.mjs`; for the `rules.json` and `welcome.md` it needs, see the minimal example in [Turn stages and cooldowns](../game-fsm/README.md).

```js
export async function start({ sdk, url, use }) {
  const { create, draw, attach } = await use('random-lorebook');
  const { createChatStateSync } = await use('chat-state-sync');   // for saving (swap in your own save mechanism if you have one)
  const { default: def } = await import(url('game/pools.mjs'));
  const P = create(def);
  const sync = createChatStateSync({ sdk, schema: { rl: { owner: 'code', initial: '' } } });
  const prog = { main: { act: 1 } };   // wire up your own story progress

  sdk.stage.open('full');
  const root = sdk.stage.el();
  root.innerHTML = '<p><button style="min-height:44px" disabled>Stroll the market</button></p><pre style="white-space:pre-wrap"></pre>';
  const [go, shown] = root.querySelectorAll('button, pre');

  go.onclick = async () => {
    go.disabled = true;
    // Save all three of game: S (what's been drawn, pity), turn (turn count), run (this playthrough's random value — without it in the seed, every player gets the same encounters).
    // Re-read from the save on every click: if the player just rewound, the newer draws still held in memory must not be saved back.
    const saved = sync.getState().rl;
    const game = saved ? JSON.parse(saved) : { S: {}, turn: 0, run: Math.random().toString(36).slice(2, 10) };
    game.turn += 1;
    const r = draw(P, game.S, { pool: 'night market', prog, turn: game.turn, seed: `${game.run}:market:${game.turn}` });
    game.S = r.S;
    sync.applyCodePatch({ rl: JSON.stringify(game) });   // saved with the chat, so rewinds roll the draws back too
    const said = attach(P, game.S, { said: 'Strolling through the market', prog }) + (r.code ? `\n${r.code}` : '');
    try {
      await sdk.message.send(said);
      shown.textContent = r.hit ? `Ran into: ${r.hit}` : 'Nobody this time';
    } catch (error) {
      shown.textContent = `Not sent: ${error.message}`;
    } finally {
      go.disabled = false;
    }
  };

  await sync.start();
  go.disabled = false;   // the button opens only once the save is loaded, so an early click can't lose anything
}
```

**3. Update the media manifest and open the preview.** Local preview costs no credits; a real send is billed like any message, and the attached code is only a dozen characters.

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

**What you'll see**: press "Stroll the market" — about 40% Ama, 25% Old Anchor, 35% nobody. Whoever is drawn, the AI gets that entry and plays out the run-in; nobody means an ordinary evening. If the player types "Ama" or "Old Anchor" into the input box, no entry loads — names aren't keys any more.

Chat shows the player's message, so add this rule to `rules.json` and players won't see the codes while the AI still does:

```json
{"name":"Hide encounter codes","find":"/\\n?〔遇·[a-z0-9]+〕/g","replace":"","enabled":true}
```

## Three kinds of pool

| mode | For | After a draw |
|---|---|---|
| `redraw` | random encounters | every `draw` rolls again; empty draws build pity |
| `once` | random events | settled on the first draw (an empty room counts), `draw` returns the same result forever |
| `lock` | story forks | locked until the `act` of its `line` changes; within the act, `attach` keeps the code riding along. Unlocked forks would redraw next line and the AI would contradict itself |

## How weights work

Each item's effective weight = `base` with its `mods` applied **one by one in the order listed** (within one mod, multiply before add), floored at 0; 0 means it can't be drawn this time. To remove someone from a pool, put the zeroing mod (`mul: 0`) **last** — an `add` listed after it would bring them back. Pity only tops up items that are still drawable: an item whose mods leave it at 0 stays at 0 no matter how much pity has built up. Mods are data, not code — they can be checked, and listed back to the author.

```js
{ entry: 'Ama', base: 40, mods: [
  { when: { stat: 'bond.Ama', gte: 50 }, add: 20 },   // she starts seeking you out
  { when: { turn: { gte: 30 } }, add: 10 },           // you've been around a while
  { when: { prog: { main: { act: 3 } } }, mul: 0 }     // she leaves town after act 3
]}
```

`when` reads three things: `stat` (a number in your card state, dot-path, with `gte`/`lte`/`eq`), `prog` (story progress; a line counts once its `act` is reached), and `turn` (turn count). Pity lives on the pool: `pity: { after: 3, add: 100, to: ['rare guest'] }` — after 3 empty draws in a row, each further miss adds 100 to "rare guest", reset on a hit.

## Why it can't be picked apart

`bind` rewrites pool entries so that: the only key is a code (a hash of salt + name, different on every card), semantic recall is turned off, and scan depth is 1. So —

- **Typing names**: names aren't keys; nothing loads.
- **Paraphrasing** ("who's the noodle seller at the market?"): semantic recall is off; nothing loads. Tested live — entries that don't turn it off really do get pulled in by questions like that.
- **Replaying a code they saw**: it only reloads the one entry they already met. Entries they haven't met, they've never seen a code for.

## API

| Function | What it does |
|---|---|
| `create({ salt, pools })` | Build once, reuse. `salt` fixes the card's codes; store it — setup and play must use the same one. |
| `draw(P, S, { pool, stat, prog, turn, seed })` | One draw. Returns `{ hit, code, S, held }`: `hit` who was drawn (`null` = nobody), `code` what to attach, `S` the new state (save it), `held` = no redraw, a locked earlier result. With a `seed`, the same seed gives the same result. |
| `attach(P, S, { said, prog })` | The player's line plus the codes of `lock` pools active this act. `redraw`/`once` codes come back from `draw`; attach those yourself on that turn. |
| `strip(text)` | Remove the codes, restoring what the player typed. |
| `bind(lorebook, P)` | A rewritten copy of the lorebook; the original is untouched. `done` lists rewrites, `bad` constant entries that can't hide, `missing` pool names with no entry. |
| `weightOf(item, ctx, pity)` | Effective weight of one item — for tests or an author-side table. |
| `reached(prog, want)` | The reached-style progress check `when.prog` uses, if you want it yourself. |

## Evidence

Verified live on a minimal probe card (each entry carries a passphrase; if the AI can quote it, the entry reached the model):

| Claim | Probe | Result |
|---|---|---|
| Names fish out nothing | One message naming all five characters | All four rewritten entries stayed out; the normal-keyword control entry loaded (the mechanism is alive) |
| Turning semantic recall off works | "Who's the noodle seller at the market?" (near-verbatim of an entry) | Stayed out; the model said the person isn't in its context |
| Codes arrive intact and load only their entry | A message carrying the drawn code | Only that entry loaded; the platform didn't rewrite the code |

The control entry also showed the flip side: an entry that doesn't turn semantic recall off *does* get pulled in by a paraphrase — turning it off is not a precaution but a requirement. Engine-side: distribution over 10,000 seeded draws stays within ±2%, and pity cut the longest dry streak in 1,000 rounds from 63 to 7. Details and raw logs in [evidence](evidence/RESULTS.md).

## FAQ

**Does it work if the player uses the platform's own input box?** Drawing and attaching happen in your code, so send from your UI. The player's own typing never triggers pool entries — that's the point.

**What if the player sees a code?** Hide it with the rule above. Even seen, replaying it only reloads an entry they already met; nothing new leaks.

**How far does the protection go?** It stops typing names and paraphrasing in chat. `pools.mjs` ships with the card's assets and holds the salt and every name, so someone who reads the asset files can work the codes out — treat this as spoiler protection, not encryption.

**Do I have to save the draw results?** Yes. Store the `S` that `draw` returns with your card state so rewinds roll it back; the component itself remembers nothing.

**A pool character dies in the story?** Zero them out with a mod (`mul: 0` gated on progress). Pairs well with `community/chronicle-lookup` timelines.

**Should "nobody" get a share of the odds?** Recommended (`entry: null`). Guaranteed encounters get stale fast; empty nights make the real ones land, and pity keeps the dry spells short.

**Which languages work?** Names and pool names can be in any language; codes are alphanumerics in 〔遇·〕 brackets, which every platform keyword matcher accepts.
