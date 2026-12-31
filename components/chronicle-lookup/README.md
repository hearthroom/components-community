# Chronicle lookup (`community/chronicle-lookup`)

Keeps the story's timeline straight. Before each player message is sent, it looks up dated records the message touches and appends them, so the AI retells what actually happened instead of inventing it. People and events that have not happened yet — by calendar or by story progress — turn into a warning telling the AI to act as if it never heard the name.

What it prevents is characters and facts from different eras getting mixed up:

- The player picks an early era and someone names a character who debuts later → warning: "does not exist at this point in time".
- A character already dead → warning: "dead, must not appear".
- A question about a late-story reveal → everyone present acts like they never heard of it; no leak, no improvised lore.
- A question about something that did happen → the matching records are quoted for the AI to retell.

Warnings and the list of people who may be brought in pass the same `secret` and `prog` gates: a death the story has not played yet is never quoted in a warning (if nothing else about that person is visible, the note only says nobody knows), and someone whose records are all locked is left off the list.

![The player asks about something that has not been played yet, and the interface adds a “nobody knows” warning](media/cover.webp)

*The player asks about something that has not been played yet, and the interface adds a “nobody knows” warning*

## Install

```sh
hearthroom component add community/chronicle-lookup --dir my-game
hearthroom media manifest my-game
```

## Data shape

```js
{
  home: "Northreach",      // the default world when the player names none
  open: 1,                 // open world: no whitelist line; empty string when nothing matches
  worlds: [{
    name: "Northreach",
    now: { y: 9, d: 120, m: 540 },     // this world's "now": year, day-of-year, minute
    records: [{
      id: "r1", src: "act1",
      who: ["Harell"],
      text: "Harell rescued Bridge on the snowfield",
      when: { y: 1, d: 91 },
      secret: 1,                          // optional: covered up until exposed
      prog: { arc: "main", act: 2, i: 3 } // optional: story-progress gate
    }],
    bans: [{ who: "Delmar", from: { y: 2 }, to: { y: 5 }, hide: 0 }],  // author exclusions
    dict: { "Night of the Sunken Port": { type: "event", name: "Night of the Sunken Port", arc: "main", act: 3 } }
  }],
  rels: [{ world: "Northreach", a: "Harell", rel: "mentor", b: "Wren", prog: { arc: "main", act: 2, i: 3 } }]  // optional: relations; this one starts when the story gets there
}
```

Each relation in `rels` can take `from` / `to` (a calendar window: nothing is given before it starts or after it ends) and `prog` (same shape as a record's `prog`): the relation holds only once the story has played that beat, for plot-driven ties such as becoming an apprentice, falling out or marrying. A `sceneNote` call without `prog` counts as "not played yet".

### Optional fields: evidence grade, birth, changing attributes

```js
{ id: "r2", src: "chat", who: ["Harell"], text: "Harell threw the iron box into the sea", when: { y: 2 },
  cred: "belief", by: "Wren" },          // optional: what someone believes; no cred = fact
{ id: "r3", src: "dock", who: ["Delmar"], text: "Delmar died when the port sank", when: { y: 3 }, died: ["Delmar"],
  cred: "hearsay", by: "dock workers" }, // optional: rumor; this death does not count
{ id: "r4", src: "act2", who: ["Xiaoxi"], text: "Xiaoxi is born", when: { y: 6 },
  born: ["Xiaoxi"] },                    // optional: whose birth this is (list the name in who too)
{ id: "r5", src: "act3", who: ["Acheng"], text: "Acheng is reborn", when: { y: 4 },
  set: { gender: "female", age: 70 } }   // optional: attributes in force from here; later records win
```

- `born`: if the person is named before the birth year, the note says "Xiaoxi is born at year 6; it is now year 5. Xiaoxi has not been born yet: this person must not appear, be mentioned or be known, and even their parents do not know the name yet." It comes before "has not appeared yet": before birth, not even the name exists.
- `set`: when someone on stage (`here`) has set values, one more line is printed: "Acheng right now: gender: female, age: 70. When a character entry disagrees, this line wins." Key names stay in the language you wrote them. The values apply to everyone in that record's `who`, so list only the person who changed.
- `when` can be just `{ y }`; records added during play with `things` make those item names searchable too.

## Rumor and belief

A record has one of three grades:

| You write | Meaning | What the AI sees |
|---|---|---|
| no `cred` | fact | the text |
| `cred: "belief"` + `by` | what someone believes | "[what Wren believes, not necessarily true]" before the text (no `by`: "[what someone believes, not necessarily true]") |
| `cred: "hearsay"` + `by` | rumor or second-hand | "[rumor spread by dock workers, unverified]" before the text (no `by`: "[rumor, unverified]") |

**The rule: only facts change state.** A rumored death (`died` with `cred: "hearsay"`) does not trigger the hard "is dead" warning, and the person stays on the callable list; a rumored year does not count towards their era. Belief and hearsay only add a label: death, debut, era, birth and attributes are decided by fact records alone. Data without `cred` behaves exactly as before.

## Minimal example

This is the whole of `assets/game/main.mjs`; copy it as is. The `rules.json` and `welcome.md` that start it are in the minimal example of [Turn phases and cooldowns](../game-fsm/README.md). Type "What did Harell do?" and the record is appended to your line.

```js
export async function start({ sdk, use }) {
  const { createWorlds, sceneNote } = await use('chronicle-lookup');

  // Put your own records here
  const DATA = {
    home: 'Northreach',
    open: 1,
    worlds: [{
      name: 'Northreach',
      now: { y: 9, d: 120 },
      records: [
        { id: 'r1', src: 'act1', who: ['Harell'], text: 'Harell found the iron box in the boathouse', when: { y: 1, d: 91 } },
      ],
    }],
  };
  const M = createWorlds(DATA, { lang: 'en' });   // build once, reuse
  // Optional same-name resolver (without it, the embedded copy is used):
  // createWorlds(DATA, { net: await use('same-name-characters'), lang: 'en' })

  sdk.stage.open('full');
  const root = sdk.stage.el();
  root.innerHTML = '<p><input aria-label="What you say" style="min-height:44px;width:60%"> <button style="min-height:44px">Send</button></p><pre style="white-space:pre-wrap"></pre>';
  const [input, button, shown] = root.querySelectorAll('input, button, pre');

  button.onclick = async () => {
    const said = input.value.trim();
    if (!said) return;
    button.disabled = true;
    const note = sceneNote(M, { said, here: [] });   // work out the note before every send
    const text = said + (note ? '\n' + note : '');
    try {
      await sdk.message.send(text);
      input.value = '';
      shown.textContent = text;   // for this demo only
    } catch (error) {
      shown.textContent = `Not sent: ${error.message}`;
    } finally {
      button.disabled = false;
    }
  };
}
```

`sceneNote` also takes `loc` (the current place) and `prog` (this run's story progress, e.g. `{ main: { act: 2, i: 3, st: 'res' } }`). An empty string means nothing is relevant.

## API

- `createWorlds(data, opts?)` → multi-world chronicle. For `opts.net` see below.
- `sceneNote(M, { said, here, loc, prog })` → the text to append before sending; `""` when nothing matches.
- `createChronicle()` → single-world core (`build`, `add`, `query`, `at`, …) for cards with one world.
- `lang` (in `opts`) → the language of the note given to the AI: `zh-Hant` (default), `zh-Hans` or `en`.

## Same-name resolution (optional)

When several worlds share a character name ("Harell" in two worlds), a resolver decides which one the player means. A copy is embedded as the default; to use the `community/same-name-characters` component, pass it in:

```js
const net = await use('same-name-characters');
const M = createWorlds(DATA, { net });
```

(The component is an ES module and sets no global, so passing it in is the only wiring.) Without it the embedded copy behaves the same.

## FAQ

**Does the "unknown" hint give covered-up secrets away?** No. Records with `secret: 1` are dropped silently, with no hint that a secret exists.

**Can one broad question blow up the note size?** No. Sentence hits are capped at 5, scene hits at 3, the body at ~650 characters; past that it closes with "ask about one item and I'll look that one up".

**What is `set` for?** Things that change: reincarnation, a change of gender, growing young again. The character entry still describes the old version; the AI gets the current value, with "this line wins".

**How do new in-game events enter the records?** `Ch.add(C, record)` on the home world — queryable immediately.

**My records have `prog` (story progress). What do I pass when asking?** Pass `prog` on every `sceneNote` call too. A call without it counts as "not played yet" and no record with `prog` is given. This is on purpose: forgetting it never leaks a spoiler. The "nobody knows" warning only appears when a person has no visible records at all; once any of their records is unlocked, the warning is dropped and the still-locked records are simply withheld. `rels` use the same `prog` gate.

`prog` takes two shapes, and you can mix them: `{ lineName: { act, i } }` is the progress of the home world (`home`), and `{ worldName: { lineName: { act, i } } }` is the progress of that world. A world you give no progress for counts as not played yet, so none of its records with `prog` are given. Copy the whole block; the comments show what it prints:

```js
const { createWorlds, sceneNote } = await use('chronicle-lookup');

const M = createWorlds({
  home: 'Northreach',
  open: 1,
  worlds: [
    { name: 'Northreach', now: { y: 9, d: 120 }, records: [
      { id: 'a1', src: 'act2', who: ['Harell'], text: 'Harell found the iron box', prog: { arc: 'main', act: 2, i: 3 } },
    ] },
    { name: 'Southsea', now: { y: 500, d: 1 }, records: [
      { id: 'b1', src: 'side2', who: ['Maelis'], text: 'Maelis took over the lighthouse', prog: { arc: 'side', act: 2, i: 0 } },
    ] },
  ],
}, { lang: 'en' });

const said = 'What did Harell and Maelis of Southsea do?';
const seen = (prog) => {
  const note = sceneNote(M, { said, here: [], prog });
  console.log(note.includes('Harell found the iron box'), note.includes('Maelis took over the lighthouse'));
};

seen();                                                  // false false  no progress given
seen({ 'main': { act: 2, i: 3, st: 'res' } });          // true false   home world only
seen({                                                    // true true    both worlds
  'main': { act: 2, i: 3, st: 'res' },
  'Southsea': { 'side': { act: 2, i: 0, st: 'res' } },
});
```

## Tests

```
node test/chronicle-lookup.test.mjs
```

