# Timeline lint (`community/timeline-lint`)

An author-side check to run before publishing: it finds where world-book entries disagree with the timeline. Entries and dated records are written separately, so one gets edited and the other forgotten, and it usually only shows up in play. This component only reads your data and prints a report: it does not edit entries or call the AI.

It checks six things:

| Kind | Reported when |
|---|---|
| `dead-alive` | The timeline says the person died, but the entry is not marked `dead: true` and neither its title nor its text has a word such as "deceased" or "the late", so it reads as if they were alive. |
| `era-clash` | The entry text mentions another person whose records are 80 years or more away: they never shared an era. |
| `ambiguous` | The name has records in more than one world and the entry does not say which. |
| `unknown-world` | The entry's `world` is not in the timeline: the names do not match, so the entry was not checked at all. |
| `dead-year` | The entry's `deadY` differs from the year of the death in the timeline. |
| `attr-clash` | A value in the entry's `attrs` differs from the latest value the timeline has `set`. |

![Run it once before publishing: entries that disagree with the timeline get caught here](media/cover.webp)

*Run it once before publishing: entries that disagree with the timeline get caught here*

## Install

```sh
hearthroom component add community/timeline-lint --dir my-game
hearthroom media manifest my-game
```

The files go to `assets/components/community/timeline-lint@<version>/`.

## Data shape

- **Entries**: `[{ name, text, world?, dead? }]`: title, body, which world it belongs to, and whether the person is dead. `name` must be exactly the name used in a record's `who`. `dead` is a yes/no (0/1) field: `true` (or `1`) says you know they are dead, and `dead-alive` then skips the word list entirely; omitted or `false` falls back to the word list. Prefer it for dead characters.
- **Records**: `{ home, worlds: [{ name, records }] }`. With a single world, `{ records }` is enough, and entries are checked whether or not they carry a `world`.
- Each record: `who` (array of names), `text`, `when: { y }` (year), optional `died` (whose death this records), optional `raised` (who came back).
- Entries can also carry `deadY` (year of death, a number) and `attrs` (`{ key: value }`, e.g. `{ "age": 16 }`). `dead-year` reports "Entry \"Delmar\" says the death was in year 7, but the timeline has it in year 3: one side is wrong, reconcile them."; `attr-clash` reports "Entry \"Acheng\" gives \"age\" as 16, but the latest value set by the timeline is 70: one side was changed and the other forgotten (reincarnation, gender or age changes are the usual case)." A key the timeline never `set` is not compared or reported.
- Records can also carry `set` (`{ key: value }`, in force from that record on), `cred` (`"belief"` or `"hearsay"`; none means fact), and two review fields, `ev` (the source sentence) and `pending` (what the AI could not decide). The checks ignore `ev` and `pending`.

**Rumor does not count.** A death in a `cred: "hearsay"` (or `"belief"`) record is not a death: an entry that writes the person as alive is not reported as `dead-alive`, and rumored years are left out of the `era-clash` span.

## Example 1: run it locally with Node

`dist/index.mjs` is a library to import; `node dist/index.mjs` prints nothing. Put three files in `my-game`.

`entries.json`:

```json
[
  { "name": "Delmar", "text": "The dock foreman who hauls cargo on the south bank every day.", "world": "Northreach" },
  { "name": "Wren", "text": "A boat girl who grew up hearing stories about Aldous." }
]
```

`data.json`:

```json
{
  "home": "Northreach",
  "worlds": [
    { "name": "Northreach", "records": [
      { "who": ["Delmar"], "text": "Delmar died when the port sank", "when": { "y": 3 }, "died": ["Delmar"] },
      { "who": ["Wren"], "text": "Wren found the iron box in the boathouse", "when": { "y": 1 } },
      { "who": ["Aldous"], "text": "Aldous rebuilt the dock", "when": { "y": 90 } }
    ] },
    { "name": "Southmere", "records": [
      { "who": ["Wren"], "text": "The Wren of Southmere put to sea", "when": { "y": 5 } }
    ] }
  ]
}
```

`lint.mjs` (use the version you installed in the path):

```js
import { readFileSync } from 'node:fs';
import { lint, report } from './assets/components/community/timeline-lint@1.2.0/dist/index.mjs';

const [entriesFile = 'entries.json', dataFile = 'data.json', lang = 'en'] = process.argv.slice(2);
const read = file => JSON.parse(readFileSync(file, 'utf8'));
const result = lint(read(entriesFile), read(dataFile));

console.log(report(result, lang));
process.exitCode = result.problems.length ? 1 : 0;   // exit 1 on conflicts, so it can gate a publish step
```

Run:

```sh
node lint.mjs
```

Output:

```text
❌ Found 3 conflict(s) between entries and the timeline:
- Entry "Delmar" treats them as alive, but the timeline of Northreach has their death in year 3. Set dead: true on the entry, or fix its text / mark it with "the late" / "deceased".
- Entry "Wren" matches people in Northreach, Southmere. Add a world field, or lookups may pick the wrong one.
- Entry "Wren" mentions Aldous, but Wren's records are from 1 and Aldous's from 90. They share no era: do not write them as having met.
(checked 2 entries)
```

## Example 2: call it while developing a card

This is the whole of `assets/game/main.mjs`. Run it once during development and read the report in the console. It is an author tool: remove it before players get the card.

```js
export async function start({ use }) {
  const { lint, report } = await use('timeline-lint');

  // Put your own entries and records here
  const ENTRIES = [{ name: 'Delmar', text: 'The dock foreman who hauls cargo every day.' }];
  const DATA = { records: [{ who: ['Delmar'], text: 'Delmar died when the port sank', when: { y: 3 }, died: ['Delmar'] }] };

  console.log(report(lint(ENTRIES, DATA), 'en'));
}
```

## Review sheet (`review`)

The page the original author reads after a timeline has been written or distilled. It returns one whole HTML page as a string: save it and open it in a browser.

```js
import { readFileSync, writeFileSync } from 'node:fs';
import { review } from './assets/components/community/timeline-lint@1.2.0/dist/index.mjs';

const read = file => JSON.parse(readFileSync(file, 'utf8'));
writeFileSync('review.html', review(read('entries.json'), read('data.json')));   // open review.html in a browser
```

- The lint report sits at the top; records with `pending` are gathered into a to-decide list, so read that first.
- One row per record, with its source sentence `ev`. The evidence grade and who believes or spreads it can be changed in place; untick rows you do not want.
- The export button gives back the corrected JSON: `pending` and unticked rows are cleared.
- Records do not need an `id`: the export matches rows by position. Every top-level field (such as `rels` or `open`) is kept unchanged in the export.
- 1.2.0: pass `review(entries, data, { lang })` to get the page in `zh-Hant` (default), `zh-Hans` or `en`; the embedded report follows.

## API

- `lint(entries, data)` → `{ problems, checked }`. Each problem has `kind` and `entry`, plus `world`, `year`, `who`, `a`, `b` or `worlds` depending on the kind; `checked` is the number of entries.
- `report(result, lang?)` → readable text.
- `lang`: report language, `zh-Hant` (default), `zh-Hans` or `en`. Anything else falls back to `zh-Hant`.
- `textOf(lang)` → the sentence table for that language.
- `review(entries, data)` → the review sheet as an HTML string (see above).

`data` must be an object (pass `{ records: [] }` if there are no records).

## FAQ

**Why is a person with no records not reported?** A world book normally has many people the timeline never mentions (passers-by, shopkeepers, background characters). Having no records is not a conflict, and listing them all would bury the real problems.

**The entry says 死 ("die"). Why is `dead-alive` still reported?** A lone 死 is not accepted as a death marker in Chinese, because 死黨 (best buddy) and 死對頭 (arch-rival) describe living people. Use an explicit word such as 已故, 生前, 死於 or 去世.

**How do I mark an entry as dead for certain?** Add `dead: true` to the entry. It is a structured field that does not depend on wording, so prefer it. Only entries without it are matched against the word list.

**Which English words count?** Only these: `deceased`, `the late`, `died`, `killed`, `passed away`, `posthumous`. Matching is **whole-word and case-insensitive**: `The late` and `Deceased` are recognised, `skilled` is not `killed`, and `studied` is not `died`. Anything outside the list (such as `fallen` or `perished`) is not recognised. Chinese words are matched as substrings.

**How are mentioned names matched?** When `era-clash` scans the text, a Latin-script name must appear as a whole word, ignoring case (mentioning `Anna` is not mentioning `Ann`); Chinese names are matched as substrings.

**What do I do about `unknown-world`?** Check the entry's `world` for a typo: it must be identical to a `worlds[].name`. Until it is fixed, that entry has not been checked.

**What about a character who comes back to life?** Add `raised` to the record. If the latest life-or-death record is a return, nothing is reported.

**How far apart is a different era?** 80 years. Each person's span runs from their earliest to latest record year; the gap between the two spans must be 80 or more. Records without a year are ignored for this check.

## Tests

```
node test/timeline-lint.test.mjs
```
