# Character knowledge

Track who knows what, who told them, how they remember it, and whether they believe it. Give each AI character only what that character has heard.

`community/character-knowledge` is a zero-dependency plain-JSON data library. It separates what was said from each character's own note, handles misheard details, deliberate lies, multi-hop hearsay, second-source corroboration, and cancellable delayed delivery, while leaving game rules, truth, UI, and saves to your card.

**When to use it**: Use this when characters hold different versions or stances of the same event—mystery witnesses, palace intrigue, trade intelligence, village gossip, or private tips. If every character in a channel sees the exact same objective text, `community/multi-context-table` alone is enough.

![Three characters hold separate views of the same evening in the manor example.](media/cover.webp)

*Three characters hold separate views of the same evening in the manor example.*

## Install

```sh
hearthroom component add community/character-knowledge --dir my-game
hearthroom media manifest my-game
```

`assets/components/community/character-knowledge@1.0.0/dist/index.mjs`

Map the installed entry file to a short asset key in your manifest loader and pass that key to `url(...)` so future upgrades only need one line changed.

## Minimal example

A basic game only needs three calls: `createKnowledge`, `record`, and `knownBy`.

```js
const { createKnowledge } = await use('character-knowledge');

const know = createKnowledge();
know.record({ by: 'lin', to: 'chen', text: 'The north bridge is open.' });

know.knownBy('chen'); // [{ id: 1, text: 'The north bridge is open.', from: 'lin', origin: 'lin', stance: 'heard', ... }]
know.knownBy('zhou'); // [] — Zhou has not heard it
```

## API

| Method | Purpose |
|---|---|
| `createKnowledge(options?)` | Create a fresh plain-JSON state, or attach to a saved `state` with optional `limits`, `onReceive`, and `onRehear`. |
| `record(input)` | Record a new claim (`by`, `to`, `text`, optional `tags`, `byStance`, `derivedFrom`, `ref`, `due`, `perceived`, `revealAudience`). |
| `share(claimId, to, opts?)` | Pass an existing claim to more characters now (with optional `onRehear` for second sources), or schedule later delivery with `due`. |
| `deliver(now, opts?)` | Deliver due scheduled entries in deterministic order, expire old non-pinned notes, and prune unreferenced claims. |
| `cancelPending(filter?)` | Cancel undelivered scheduled entries by `seq`, `claimId`, `to`, `via`, or `from`. |
| `updateNote(actor, claimId, patch)` | Update one character's `stance`, `origin`, `read`, `pinned`, `perceived` (`null` restores original text), `perceivedTags`, `perceivedMeta`, or `with`. Returns `false` if unheard. |
| `forget(actor, claimId?)` | Remove one note (even if `pinned`), or clear an exited character's entire notebook and pending entries, then prune dead claims. |
| `knownBy(actor, query?)` | **AI-facing read.** Returns only what `actor` knows, filtered by `tags` (any match), `allTags` (all match), `stances`, `excludeStances`, `unreadOnly`, `sort` (`'recent'` or `'unread-first'`), and `limit`. |
| `whoKnows(claimId, filter?)` | **Game rules only.** Lists who currently holds a note for `claimId` and their stance. Do not feed directly to AI. |
| `trace(claimId)` | **Game rules only.** Walks `derivedFrom` from the original claim to `claimId`. Do not feed directly to AI. |

## FAQ

**Why is there no `truth` field?** Keep objective truth in your own game state (or a server-side `context-kit` judge preset). If truth never enters this library, `knownBy` has no truth to return.

**Does `stance` have special keywords that auto-hide notes?** No. Aside from the defaults `'know'` (speaker) and `'heard'` (listener), `stance` is a plain string with no magic values. Setting `'refuted'`, `'fabricated'`, or `'doubt'` never hides a note—pass `excludeStances` in `knownBy` only if your game wants to filter them out.

**What happens if I omit optional fields on a misheard note or relay?** Defaults fail closed—AI can only know less, never more. A note with `perceived` and no `perceivedTags` returns `tags: []` and omits `claim.meta` unless `perceivedMeta` is given. Any relay (`derivedFrom` or `share` by someone other than `claim.by`) sets `origin: null` unless you pass `origin` explicitly. Co-present `with` is omitted unless you opt in with `revealAudience: true` or `with`.

**How do I keep saves under the 64 KiB budget?** Set `limits: { maxNotes, maxAge }` so forgotten non-pinned gossip is pruned automatically, call `forget(actor)` when a character exits play, pin key clues with `pinned: true`, and keep global world facts in regular game state instead of duplicating them per character.

**Can an AI character still give something away?** Yes. This component only controls what you get from `knownBy()`. Anything in the character's own profile, a worldbook, a shared prompt or the same chat history is still visible to that character, and the AI may also guess right. Keep secrets out of those places, and have your game rules check anything that must stay hidden.
