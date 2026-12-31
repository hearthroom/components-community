# Chronicle lookup (`community/chronicle-lookup`)

## 1. When to use / Do NOT use

- **Use when:** a story or RPG card has dated lore (a timeline, character fates, multi-act plots) and the AI must not contradict it — no era mix-ups, no dead characters walking in, no late-act spoilers on turn one.
- **Do NOT use when:** the card has no fixed timeline (pure freeform chat), or when records cannot be written as dated entries. It is a lookup, not a writer: it only quotes and warns; it cannot fix wrong records.

## 2. Minimal wiring (copy-paste ready)

```js
const { createWorlds, sceneNote } = await use('chronicle-lookup');

const M = createWorlds({
  home: "Northreach",
  open: 1,                                  // open-world card: silent when nothing matches
  worlds: [{
    name: "Northreach",
    now: { y: 9, d: 120, m: 540 },
    records: [
      { id: "r1", src: "act1", who: ["Harell"], text: "Harell found the iron box in the boathouse",
        when: { y: 1, d: 91 }, prog: { arc: "main", act: 1, i: 2 } }
    ]
  }]
}, { lang: 'en' });
// Optional same-name resolver: createWorlds(DATA, { net: await use('same-name-characters'), lang: 'en' })
```

Your card code calls `sceneNote` first, appends the note to the player's message, then calls `sdk.message.send(text)`:

```js
// This run's story progress: keep it in your game state and update it as beats are played.
const prog = { main: { act: 1, i: 2, st: 'res' } };

async function sendWithNote(said) {
  const note = sceneNote(M, { said, here: [], prog });   // pass prog every time
  await sdk.message.send(said + (note ? '\n' + note : ''));
}
// sendWithNote('What did Harell find?') sends your line plus a note that quotes
// "Harell found the iron box in the boathouse". Leave prog out and that record is not quoted.
```

Also pass `loc` (current place) to `sceneNote` when you have it. If records carry `prog`, pass it on every call: a call without it counts as "not played yet" and gives none of those records. This is on purpose, so a forgotten argument never leaks a spoiler. `prog` has two shapes, which can be mixed: `{ lineName: { act, i } }` is the home world's progress, `{ worldName: { lineName: { act, i } } }` is that world's. A world given no progress counts as not played.

The `lang` option sets the language of the note: `zh-Hant` (default), `zh-Hans` or `en`.

Single-world cards can skip `createWorlds` and use the core directly:

```js
const { createChronicle } = await use('chronicle-lookup');
const Ch = createChronicle();
const C = Ch.build({});
records.forEach(r => Ch.add(C, r));
const q = Ch.query(C, playerMessage, { now, prog });   // q.hits = records, q.guards = warnings
```

## 3. Key behaviors to rely on

- `sceneNote` returns `""` when nothing matches on an `open: 1` world — append nothing, costs no tokens.
- Records whose `when` is after `now`, or whose `prog` gate is not reached, are dropped; if every match for a term drops that way, the note tells the AI the name is unknown at this point and must not be improvised.
- `secret: 1` records are dropped silently (no "unknown" hint, to avoid flagging that a secret exists).
- Warnings and the callable-people list pass the same `secret` and `prog` gates: an unplayed death is never quoted in a warning, and someone whose records are all locked is not callable.
- `bans` (author exclusions) remove a character from the on-stage whitelist inside the window and add a "will not appear" warning when named; `hide: 1` also hides their records.
- `rels` (relations, e.g. `{ world: "Northreach", a: "Harell", rel: "mentor", b: "Wren", prog: { arc: "main", act: 2, i: 3 } }`) take `from`/`to` (calendar window) and `prog` (same shape as a record's): a plot-driven tie (apprenticeship, falling out, marriage) is given only once that beat has been played; a call without `prog` counts as "not played yet".
- New events during play: `Ch.add(C, record)` on the home world — they are queryable immediately.
- Worst-case note length is budgeted (~650 chars of record lines + capped hit counts), so one broad question cannot blow the send size.

## 4. Same-name resolution (optional)

When several worlds share a character name, resolution is delegated to a relation net. The component embeds a copy as the default. To use the `community/same-name-characters` component instead, pass it in — it is an ES module and sets no global, so passing it is the only wiring:

```js
const net = await use('same-name-characters');
const M = createWorlds(DATA, { net });
```

The chronicle uses exactly five of its functions: `create`, `resolve`, `same`, `explain`, `lostOf`. Declare nothing in `requires.components`; both components publish independently, and the embedded copy keeps this one working alone.

## 5. Evidence grade, birth and changing attributes (1.2.0)

- `cred: "belief"` or `"hearsay"`, plus optional `by: "who"`. No `cred` means fact. The quoted line gets a label: "[what Wren believes, not necessarily true]" / "[what someone believes, not necessarily true]", or "[rumor spread by dock workers, unverified]" / "[rumor, unverified]" (the label follows `lang`).
- Only fact records change state. Death, return, debut, era, birth and attributes ignore every record that has `cred`. A rumored `died` raises no "is dead" warning and keeps the person callable. A person who only has `cred` records has no debut, so a closed card (`open` unset) does not list them as callable.
- `born: [names]` marks a birth; give it `when.y` and list the same names in `who`. Naming someone before their birth year adds "... has not been born yet: this person must not appear, be mentioned or be known, and even their parents do not know the name yet." This replaces the "has not appeared yet" warning.
- `set: { key: value }` takes effect from that record's `when` on; later records override earlier ones, key by key. It applies to every name in `who`, so put only the person who changes there. For names in `here` that have set values the note adds "<name> right now: <key>: <value>, .... When a character entry disagrees, this line wins." Keys are printed as written. Use it for reincarnation, gender or age changes and changes of identity.
- `when: { y }` alone is enough. Records added with `add` may carry `things`, which become searchable.
