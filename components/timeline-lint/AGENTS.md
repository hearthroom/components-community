# Timeline lint (`community/timeline-lint`)

## 1. When to use / Do NOT use

- **Use when:** an author has a world book (entries with a title and body) and a dated timeline, and wants to find conflicts before publishing.
- **Do NOT use when:** you need a runtime guard during play (use `community/chronicle-lookup`), or the records have no people and no years. It is a lint, not a fixer: it only reports.

## 2. Minimal wiring (copy-paste ready)

```js
const { lint, report } = await use('timeline-lint');

const entries = [
  { name: "Delmar", text: "The dock foreman.", world: "Northreach" }   // world and dead are optional
];
const data = {
  home: "Northreach",
  worlds: [{ name: "Northreach", records: [
    { who: ["Delmar"], text: "Delmar died when the port sank", when: { y: 3 }, died: ["Delmar"] }
  ] }]
};                                    // single world: { records: [...] }

const result = lint(entries, data);   // { problems: [{ kind, entry, ... }], checked }
console.log(report(result, 'en'));    // 'zh-Hant' (default), 'zh-Hans', 'en'
```

Run it once during development, not on every player message.

## 3. Key behaviors to rely on

- `kind` is `dead-alive`, `dead-year`, `attr-clash`, `era-clash`, `ambiguous` or `unknown-world`.
- Entry shape is `{ name, text, world?, dead? }`. Prefer `dead: true` (or `1`) for dead characters: `dead-alive` then ignores the word list. Omitted or `false` falls back to the word list.
- `name` is matched exactly against record `who` / `died`. People with no records are never reported.
- `dead-alive`: the latest death/return (`died` / `raised`) record is a death, the entry is not marked `dead`, and neither its text nor its name contains a death word. Chinese words (已故, 生前, 死於, 去世, ...) match as substrings; a lone 死 does not count. The only English words are `deceased`, `the late`, `died`, `killed`, `passed away`, `posthumous` (not `fallen`), matched as whole words, case-insensitive: `skilled` is not `killed`.
- `era-clash`: the body mentions another recorded name (2+ characters) whose year span is 80 or more years away. Needs `when.y` on both. Latin-script names match as whole words, case-insensitive (`Anna` is not `Ann`); Chinese names match as substrings.
- `ambiguous`: the name has records in more than one world and the entry has no `world`. `dead-alive` and `era-clash` then run against the `home` world.
- `unknown-world`: the entry's `world` matches no `worlds[].name`; that entry was not checked at all. With the single-world shorthand `{ records }`, entries are checked whatever `world` they carry.
- `data` must be an object; `null` throws.

## 4. Fixing what it reports

Do not silence a report by editing records unless the record is wrong. For `dead-alive`, add `dead: true` to the entry, or rewrite it so it reads as being about a dead person; for `era-clash`, remove the implied meeting or check the years (a mention such as "heard stories about X" is legitimate and may be ignored); for `ambiguous`, add `world` to the entry; for `unknown-world`, correct the `world` spelling.

## 5. New fields and checks (1.1.0)

- Entry `deadY: year` → `dead-year` when the timeline's death is in a different year.
- Entry `attrs: { key: value }` → `attr-clash` when a value differs from the latest one the timeline `set`. Keys the timeline never set are not compared. Keys must be spelled the same on both sides.
- Records with `cred` (`"belief"` or `"hearsay"`) never count as a death and their years are left out of the `era-clash` span.
- Records may carry `ev` and `pending` for review. The checks ignore both.
- `review(entries, data, { lang })` returns a whole HTML page (a string) for the original author: lint report on top, a to-decide list of `pending` records, one editable row per record, and an export button. The export removes `pending` and unticked records (`ev` is kept). Rows are matched by position, so records do not need an `id`. Every top-level field (such as `rels` and `open`) is kept unchanged. 1.2.0: `lang` is `zh-Hant` (default), `zh-Hans` or `en`; the page and the embedded report follow it.

## 6. Distilling a timeline from prose

When asked to turn a novel, setting document or chat log into records:

1. Grade every statement with three questions:
   - The narrator states that it happened → fact: write no `cred`.
   - The text says someone believes or assumes it → `cred: "belief"` plus `by`.
   - "It is said", "rumor has it", or second-hand → `cred: "hearsay"`, plus `by` if known.
2. **If you cannot tell, or both readings work, write no `cred` and add `pending: "one line on what is unclear"`.** Do not guess.
3. Put `ev` on every record: a quote from the source, at most 40 characters.
4. A death known only from rumor still gets `died`, always together with `cred: "hearsay"`.
5. An `id` per record is optional (handy for stable references; the review page does not need it).
6. Use `set` only for things that change and that the AI must act on: gender, age, identity. Do not turn adjectives (brave, tired, beautiful) into attributes.
7. Run `lint`, then build the page with `review(entries, data)` and hand it to the original author. **The work is not finished until the author has read it.**
