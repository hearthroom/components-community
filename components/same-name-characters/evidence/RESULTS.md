# Results

Run once on 2026-12-28 as described in [PLAN.md](PLAN.md), which was written before the data. Every number comes from `node evidence/analyze.mjs`. To have it checked, see [VERIFY.md](VERIFY.md).

270 scenes, `qwen/qwen3-14b` in LM Studio on one computer, temperature 0.7. No scene was dropped, repeated or empty.

| Way of calling | Arm | Scenes | Mixed | Right |
|---|---|---|---|---|
| all | before | 90 | 32.2% (29) | 67.8% |
| all | component | 90 | 0.0% (0) | 100.0% |
| all | both | 90 | 1.1% (1) | 98.9% |
| `default` | before | 30 | 66.7% | 33.3% |
| `default` | component | 30 | 0.0% | 100.0% |
| `default` | both | 30 | 3.3% | 96.7% |
| `world` | before | 30 | 16.7% | 83.3% |
| `world` | component | 30 | 0.0% | 100.0% |
| `world` | both | 30 | 0.0% | 100.0% |
| `kin` | before | 30 | 13.3% | 86.7% |
| `kin` | component | 30 | 0.0% | 100.0% |
| `kin` | both | 30 | 0.0% | 100.0% |

| Comparison | Mixed scenes | p | Pairs with fewer / same / more |
|---|---|---|---|
| component - before | -32.2 points | 0.0078 | 8 / 2 / 0 |
| both - before | -31.1 points | 0.0078 | 8 / 2 / 0 |

By the rules in the plan, both statements hold: details of the other character slipped in less often, and the component also helps when both entries are present.

## How to read this

- **The 0% is expected.** In the `component` arm the model never sees the other entry, so it has nothing to mix in. The arm shows that the right entry was picked all 90 times, not that the model became more careful.
- **`both` is the harder case.** The model has both entries and only the first line of each entry and the added text keep them apart. One scene still mixed them (`子墨|default|3|both`): it gave the teacher the hunter's crossbow.
- Without the component, most mixing happened when the player gave only the name (67%). When the player named the world or the relative, it was 17% and 13%.
- Two pairs (艾拉, 青嵐) did not mix in any arm.
- The added text did not appear in any reply.

## What this does not show

- Other models, other languages and long chats. The platform uses other models.
- Marks told in other words are not counted, so the true shares may be higher.
- The entries are short and say which world each character belongs to. Real entries are longer and may not.

## On the platform

A private card with four messages to one platform model, without a comparison arm and without counting anything:

- First call of a shared name in a normal chat: only the entry of the right character loaded.
- Next message in the same chat, about the other character: the right entry loaded and the answer was right. The first entry stayed in the chat, as the platform keeps loaded entries.
- Agent mode, two messages: the AI searched for the name by itself and read both entries. It did not finish its answers, so these do not show whether it would have mixed them.

SHA-256 of `raw.jsonl` with LF line endings: `bacdd3cabca6c89f06888b12491a5dea39f2e302e419e419007b17d539b7694d`

## 1.1.0 (2026-12-30)

New export `addRel`: add a relation while the game runs (same shape as a `rels` entry, windows included; also a sentence `parseRel` can read). Idempotent per (a, b, rel); new names enter the dictionary automatically. The experiment above was not rerun: `addRel` only appends to the same `rels` list that `create` builds, and the decision rules are untouched. Covered by tests instead: component tests 16 → 20 (`npm test`), source self-checks 45, all green; dist 13448 bytes, sha256 matches `component.json`.
