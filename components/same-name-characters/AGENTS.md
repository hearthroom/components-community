# Same-name characters (`community/same-name-characters`)

## 1. When to use / Do NOT use

- Use when: two or more lorebook entries share a keyword because **different characters** share a name (crossover cards, several worlds, an original and an alternate version).
- Do NOT use when: several entries share a keyword because they describe the **same** character. Give them the same world in `owner`, or leave them out, and they stay as they are.
- Do NOT use as a secret keeper. The markers steer keyword loading. They do not hide text from a player who can open the lorebook, and an AI in agent mode can search for the name and read every entry.

Another component that needs to know who is meant can take this module as it is: `resolve`, `same`, `explain` and `lostOf` give the decision without the text.

It is a pure module: no DOM, network, timers, storage or AI calls.

## 2. Wiring

Two separate steps. Doing only one of them leaves the characters without settings.

1. **At authoring time** (Node, once per lorebook change): `bind` rewrites `lorebook.json`. The copy-ready script `cast-setup.mjs` is in README.md. It also writes `assets/game/cast.mjs`. Back up `lorebook.json` first. Running it again on its own output is safe.
2. **At play time**: every player message must go through `attach`.

```js
const { create, attach, strip } = await use('same-name-characters');
const { default: cast } = await import(url('game/cast.mjs'));
const net = create({ ...cast, lang: 'en' });

async function send(said) {
  const history = await earlierLines(sdk);
  await sdk.message.send(attach(net, { said, here: whoIsInTheScene(), history }));
}

// The player's last lines, oldest first. Notes are stripped by the component itself.
async function earlierLines(sdk, count = 6) {
  if (!sdk.history?.capabilities?.().available) return [];
  let page = await sdk.history.list({ limit: 200, content: true }), lines = [];
  const { revision } = page;
  for (;;) {
    lines = lines.concat(page.items.filter((m) => m.role === 'user' && typeof m.content === 'string').map((m) => m.content)).slice(-count);
    if (page.complete) return lines;
    page = await sdk.history.list({ limit: 200, content: true, cursor: page.cursor, revision });
  }
}
```

`sdk.history.list` can reject with `HISTORY_STALE` when the chat changes between pages. Start over, or send with an empty `history`.

## 3. Interfaces

```ts
type World = { name: string; aka?: string[] };
type Person = { name: string; world: string; aka?: string[] };
type Rel = { world: string; a: string; rel: string; b: string; call?: string };   // a is b's rel; a calls b `call`
type Lang = 'zh-Hant' | 'zh-Hans' | 'en';                                           // anything else falls back to zh-Hant
type Line = { said: string; here?: string[]; history?: string[] };

function create(o: { home?: string; worlds?: World[]; people?: Person[]; rels?: Rel[]; active?: (r: Rel) => boolean; lang?: Lang }): Net;
function attach(net: Net, line: Line): string;
function note(net: Net, line: Line): string;                    // '' when there is nothing to say
function strip(text: string): string;
function resolve(net: Net, said: string, here?: string[], history?: string[]): { T: { w: string; all: Person[]; picks: Person[] }[]; H: Person[]; worlds: string[] };
function same(a: Person, b: Person): boolean;                    // same name and same world
function explain(net: Net, r: ReturnType<typeof resolve>): { guards: string[]; rels: string[]; tags: string[]; tag: (p: Person) => string };   // the parts `note` is made of
function lostOf(T): typeof T;                                     // names in the line that nobody could be picked for

function groups(lorebook): { name: string; entries: number[] }[];
function peopleOf(lorebook, owner: Record<number, string>): { people: (Person & { entries: number[] })[]; bad: number[] };
function bind(lorebook, owner: Record<number, string>, o?: { lang?: Lang }): { lorebook; done: number[]; bad: number[]; long: number[] };
function fired(lorebook, messages: string[]): object[];
function plainName(entry): string;
function parseRel(text: string): { a; b; rel; call } | null;     // Chinese sentences only
function addRel(net, rel: { world; a; rel; b; call?; from?; to?; prog? } | string, world?: string): object | null;
// 1.1.0. Adds a relation at runtime; effective from the next line. Same shape as one rels entry
// (windows included; your active() decides when they hold). A string parseRel can read is accepted
// with the world as the third argument. Idempotent per (a, b, rel): repeats return the existing
// entry and only fill a missing call. Missing a/b/rel -> returns null, adds nothing. New names
// enter the dictionary automatically.
```

- `home` defaults to the first world.
- A name in `here`, `people` or `rels` may end with a world in brackets, `Ella (Frost Court)`, for someone visiting from that world. Brackets that hold anything else are part of the name.
- `active(rel)` lets the card switch a relation off, for example before two characters have met.

## 4. What `bind` does to an entry

Only entries whose shared keyword belongs to two or more different worlds in `owner` change:

- `secondaryKeywords` becomes one marker such as `〔人·Frost Court·Ella〕`, with `selective: true` and `selectiveLogic: 0`. The marker is also added to `keywords`, so that it loads the entry of someone who is in the scene but not named.
- `scanDepth` becomes 1, so a marker from an earlier message does not load the entry again.
- `semanticRecall` becomes `false`.
- The entry name gets `｜<world>`, and the first line of the content says which character it is about and which it is not.

`bad` lists entries that already had secondary keywords of their own, or that share the name but have no world in `owner`. `long` lists entries that would pass 4,000 characters with the extra line; they get the marker but not the line. Indices refer to `lorebook.entries`. The input is not changed.

## 5. Invariants and gotchas

- `lang` in `bind` and in `create` should match, so the entry and the note use the same words.
- Markers contain the world and the name. Renaming either means running `bind` again with the new `owner`, and creating `cast.mjs` again.
- The keyword test of the platform sees the whole message, so hide the note with a display rule (README.md). Do not remove it before sending.
- The note lists the relations in `rels` of everyone who is mentioned or in `here`, up to 10, also when no name is shared. The platform scans the note too, so the entries of those relatives load as well, on every message while that person is in the scene. List only the relations that help to tell characters apart. If that is too much text, leave the relation out of `rels` or switch it off with `active`.
- Same input, same output. There is nothing to save, and rewinding is safe as long as `history` comes from `sdk.history`.
- If a line names a character and it stays unclear who is meant, nobody's marker is added and the note asks the AI to let someone in the scene ask. This happens when `home` has nobody by that name.
- Two characters with the same name in the **same** world cannot be told apart by world. Give them different names in `people` and in their keywords.
- Latin, Cyrillic and Greek names match whole words in any case. Chinese, Japanese and Korean names match anywhere in the line, so a one-character name also matches inside longer words.
- A three-character Chinese name can also be called by its last two characters.
