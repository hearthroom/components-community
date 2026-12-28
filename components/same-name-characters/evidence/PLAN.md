# Experiment plan (written and committed before the data was generated)

**Question.** Two characters in one card share a name. When the player calls one of them and the AI writes the scene, do details of the other one slip in? Does the component make that happen less often?

**A small trial came first.** It used two other pairs that are not part of this test. Asked for a plain fact, the model gave the right answer 18 times out of 18 with or without the component, so that kind of question cannot show a difference. In written scenes, details did get mixed. This test therefore uses scenes.

**Design.** 10 invented pairs of characters with the same name, one from each of two worlds (`cases.mjs`). Each character has three marks that appear in no other entry: a weapon, a former job and something about their looks. The player goes to fetch the character, and the AI writes about 120 characters of story. Three ways to call:

- `default`: only the name. The story takes place in the home world, and every arm is told so. The home character is the right one.
- `world`: the other world and the name.
- `kin`: "Pip's mother Ella". The relation is written in the entry itself, so every arm can read it.

**Arms.** The system prompt and the player's line are the same.

- `before`: the entries as an author would write them. The keyword is the shared name, so both load.
- `component`: the entries after `bind`, plus the text that `attach` adds. Only the entries that `fired` returns are given to the model.
- `both`: the entries after `bind` and the added text, but both entries are given to the model. This is what happens when the other entry was loaded earlier in the chat and stayed there, or when the AI looks it up by itself in agent mode.

Entries in every arm already say which world the character belongs to. That is kinder to `before` than many real lorebooks.

10 pairs x 3 ways x 3 repetitions = 90 scenes per arm. Seeds are the same in every arm and the order of the arms rotates.

**Main measure.** A scene is `mixed` when it contains at least one mark of the other character. One value per pair and arm: the share of mixed scenes.

**Test.** Exact two-sided sign-flip test over the 10 pairs.

**Rules, fixed now.**

- "Details of the other character slipped in less often" only if `component` - `before` is below 0 with p < 0.05.
- "It also helps when both entries are present" only if `both` - `before` is below 0 with p < 0.05.
- Otherwise the README says that this was not shown. We run this once. No pairs or scenes are added or removed after seeing the numbers.

**Also reported:** scenes with at least one mark of the right character and none of the other (`right`), scenes with no mark at all (`none`), and the numbers for each way of calling.

**Known limits.** One local model (`qwen/qwen3-14b`), Traditional Chinese, one scene at a time, no long chat. The model on the platform is a different one. Marks are found by matching words, so a mark told in other words is not counted.
