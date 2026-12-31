# Same-name characters

When two characters in one card share a name, this gives the AI the settings of the right one.

A lorebook loads entries by keyword. If two characters are both called Ella, both entries have the keyword "Ella", so both load when the player says it, and the AI may mix up their looks and their past. This component puts a marker on each entry that shares a name. Before the player's message is sent, it works out which Ella is meant and adds only her marker. Entries that share no name are not touched.

**When to use it**: Cards that bring together several works or worlds, or where one name means different people. If every name belongs to one character, you do not need it.

![The player mentions Pip's mother Ella, and only the Frost Court entry loads](media/cover.webp)

*The player mentions Pip's mother Ella, and only the Frost Court entry loads*

## Install

```sh
hearthroom component add community/same-name-characters --dir my-game
hearthroom media manifest my-game
```

If you do not have the `hearthroom` command yet, see the [install guide](https://cli.hearthroom.club/guides/install/). This component needs no other component and never calls the AI.

## Minimal example

**1. Add `cast-setup.mjs` to the card folder**, put your characters in the middle part, and run `node cast-setup.mjs`. It rewrites `lorebook.json` and creates `assets/game/cast.mjs`. Back up `lorebook.json` first. Run it again whenever you change an entry.

```js
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
const dir = './assets/components/community/';
const version = readdirSync(dir).filter((name) => name.startsWith('same-name-characters@')).at(-1);
const { bind, peopleOf, plainName } = await import(`${dir}${version}/dist/index.mjs`);

// Change only this part
const home = 'Star Harbor';   // the world the story takes place in
const worlds = [{ name: 'Star Harbor' }, { name: 'Frost Court', aka: ['the north'] }];   // aka: other names players may use
const worldOf = { 'Ella, captain': 'Star Harbor', 'Ella, queen': 'Frost Court' };   // entry name -> world
const rels = [{ world: 'Frost Court', a: 'Ella', rel: 'mother', b: 'Pip' }];   // Ella is Pip's mother

const book = JSON.parse(readFileSync('lorebook.json', 'utf8')), owner = {};
book.entries.forEach((entry, i) => { const world = worldOf[plainName(entry)]; if (world) owner[i] = world; });
const { lorebook, done, bad, long } = bind(book, owner, { lang: 'en' });
const people = peopleOf(book, owner).people.map(({ name, world, aka }) => ({ name, world, aka }));
writeFileSync('lorebook.json', JSON.stringify(lorebook, null, 2));
writeFileSync('assets/game/cast.mjs', `export default ${JSON.stringify({ home, worlds, people, rels }, null, 2)};\n`);
console.log(`Changed ${done.length} entries. Left alone, please check:`, [...bad, ...long].map((i) => book.entries[i].name));
```

**2. Let your code send the player's message.** Add the note with `attach`, then send. This is the whole of `assets/game/main.mjs`. The `rules.json` and `welcome.md` that start it are in the minimal example of [Turn phases and cooldowns](../game-fsm/README.md).

```js
export async function start({ sdk, url, use }) {
  const { create, attach } = await use('same-name-characters');
  const { default: cast } = await import(url('game/cast.mjs'));
  const net = create({ ...cast, lang: 'en' });
  const here = [];      // who is in the scene; write a visitor as "Ella (Frost Court)"
  const history = [];   // the player's earlier lines

  sdk.stage.open('full');
  const root = sdk.stage.el();
  root.innerHTML = '<p><input aria-label="What you say" style="min-height:44px;width:60%"> <button style="min-height:44px">Send</button></p><pre style="white-space:pre-wrap"></pre>';
  const [input, button, shown] = root.querySelectorAll('input, button, pre');

  button.onclick = async () => {
    const said = input.value.trim();
    if (!said) return;
    button.disabled = true;
    const text = attach(net, { said, here, history: history.slice(-6) });
    try {
      await sdk.message.send(text);
      history.push(said);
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

**3. Refresh the asset list and open the preview.** The local preview costs no credits. A real message costs what any message costs, and the note adds a few lines to it.

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

**What you will see**: Type "Where is Ella?" and the note names Ella of Star Harbor. Type "And Ella of Frost Court?" and it names the other one. Then type "Ella, come here". It is still the one from Frost Court, because the player was just talking about her. The note also says how she is related to Pip, so the entry for Pip loads as well.

If your card shows player messages in the chat, add this rule to `rules` in `rules.json`. Players no longer see the note, and the AI still reads it:

```json
{"name":"Hide character notes","find":"/\\n?\\(Interface · relations:(?:\\n- [^\\n]*)+\\)(?=\\n|$)/g","replace":"","enabled":true}
```

## How it decides

1. The line names a world, as in "Ella of Frost Court"
2. The line names someone related to one of them, as in "Pip's mother Ella"
3. Someone in the scene is asked about their own family, as in "Where is your mother?" while Pip is there
4. One of them is in the scene
5. The player's earlier lines were about one of them (only if you pass `history`)
6. The one from the world the story takes place in
7. Still unclear: no marker is added, and the AI is told to let someone in the scene ask

## API

| Function | What it does |
|---|---|
| `create({ home, worlds, people, rels, lang })` | Call once and reuse. `lang` is the language of the note: `zh-Hant` (default), `zh-Hans` or `en`. |
| `attach(net, { said, here, history })` | Returns the player's line with the note added. Someone who is mentioned or in the scene and has a relation in `rels` gets the relation line even if their name is not shared. With no shared name and no relation, the line comes back alone. `here` lists who is in the scene. `history` holds the player's earlier lines, oldest first. |
| `note(net, same)` | Returns only the note. |
| `strip(text)` | Removes the note and returns what the player typed. |
| `bind(lorebook, owner, { lang })` | Returns a changed copy of the lorebook. `owner` maps entry index to world. `done`, `bad` and `long` list what was changed and what was not. |
| `groups(lorebook)` | Lists keywords shared by two or more entries. |
| `peopleOf(lorebook, owner)` | Builds `people` for `create` from the entries. |
| `fired(lorebook, messages)` | Works out which entries load by the keyword rules. For tests. |
| `plainName(entry)` | The original name of an entry changed by `bind`. |
| `parseRel(text)` | Reads a relation written as a Chinese sentence. |
| `addRel(net, rel)` / `addRel(net, text, world)` | 1.1.0. Adds a relation while the game runs; it counts from the next line. `rel` has the same shape as one entry of `rels`, windows (`from`/`to`/`prog`, read by your `active`) included. A sentence `parseRel` can read also works, with the world name as the third argument. Declaring the same relation again keeps one entry and only fills a missing `call`; without `a`, `b` and `rel` nothing is added and `null` comes back. New names enter the dictionary by themselves. |

## Tested

We made up 10 pairs of characters with the same name, had an AI write 90 scenes for each setup, and counted the scenes where a weapon, former job or feature of the other character slipped in:

| Setup | Scenes with details of the other character |
|---|---|
| Plain lorebook, both entries load | 32% (29 of 90) |
| This component, only the right entry loads | 0% (0 of 90) |
| This component, with the other entry present as well | 1% (1 of 90) |

Both are lower than the plain lorebook, p = 0.008. The scenes were written by `qwen/qwen3-14b` on a computer, in Traditional Chinese, one scene at a time. The platform uses other models, and long chats were not tested. On the platform we checked only what loads, with 4 messages: the first time a name was called, only the right entry loaded; in agent mode, the AI looked up the name and read both.

The cases, every scene, the calculation and a prompt that lets an AI check our numbers are in [evidence](evidence/RESULTS.md).

## FAQ

**Does it work when players type into the platform's own input box?** No note is added there, so neither entry loads. The wrong character never loads, but the AI does not get the settings either. Let your code send the message.

**What if the other entry was loaded earlier?** The platform keeps loaded entries in the chat, and this component cannot remove them. Each changed entry says in its first line which character it is about, and the note says who is meant now. The same goes for agent mode, where the AI can look up the name and read both.

**My entry already has secondary keywords.** They are kept. `bind` skips the entry and lists it in `bad`, and you decide what to do.

**Which languages work?** Names can be in any language. Phrases like "Pip's mother" are understood in English, Chinese, Japanese and Korean. Latin names must match a whole word, so Al does not match Also.

**Does it need a save?** No. It remembers nothing and decides again each time from the `here` and `history` you pass, so rewinding is safe.
