# Character Knowledge (`community/character-knowledge`)

Pure zero-dependency ES module for tracking **who knows what, who told them, how they remember it, and whether they believe it**. Owns no DOM, timers, RNG, AI calls, or save I/O. All state is plain JSON suitable for `official/game-core`, `community/chat-state-sync`, or standalone saves.

## 1. When to use / Do NOT use

- **Use when**: characters hold divergent subjective knowledge — misheard details, deliberate lies, varying belief stances, embellished multi-hop hearsay, private tips, co-present room witnesses, or cancellable delayed gossip — and each AI must only see what that character personally witnessed or heard.
- **Do NOT use when**: every character in a channel sees the exact same objective log line (use `community/multi-context-table` alone), or a fact is global world state known to everyone (keep that in normal game state).

## 2. Minimal wiring (copy-paste ready)

```js
const { createKnowledge } = await import(url('character-knowledge'));

const know = createKnowledge();
know.record({ by: 'lin', to: 'chen', text: 'The north bridge is open.' });

know.knownBy('chen'); // [{ id: 1, text: 'The north bridge is open.', from: 'lin', origin: 'lin', stance: 'heard', ... }]
know.knownBy('zhou'); // [] — zhou has not heard it
```

Inside `official/game-core` `initial()` and `apply(draft)`:

```js
// initial():
knowledge: createKnowledge({ limits: { maxNotes: 8, maxAge: 2880 } }).state

// apply(draft):
const know = createKnowledge({ state: draft.knowledge });
know.deliver(now, { onReceive: ({ actor, claim }) => ({ stance: evalStance(draft, actor, claim) }) });
```

## 3. Exports & signatures (1 factory + 9 methods)

```ts
type ActorId = string; // player or NPC; rejects blank strings and prototype keys
type ClaimId = number; // positive integer 1, 2, 3...

declare function createKnowledge(options?: {
  state?: KnowledgeState; // attach to existing plain-JSON state (in-place on writes, read-only on queries)
  limits?: { maxNotes?: number | null; maxAge?: number | null };
  onReceive?: ReceiveHook; // first-time receipt: (ctx) => { stance?, origin?, perceived?, perceivedTags?, tags?, perceivedMeta?, meta?, pinned?, with? } | void
  onRehear?: RehearHook;   // second-source receipt on existing note: (ctx) => notePatch | void
}): {
  readonly state: KnowledgeState;
  record(input: {
    by?: ActorId | null;
    to?: ActorId | ActorId[];
    text: string;
    at?: number;
    due?: number;            // cannot combine with onReceive/onRehear functions (throws TypeError)
    origin?: ActorId | null; // per-note origin; derivedFrom relays default to null unless explicitly passed
    tags?: string | string[];
    derivedFrom?: ClaimId;
    ref?: ClaimId;
    via?: string;
    byStance?: string;       // default 'know'
    byPinned?: boolean;      // default = pinned
    stance?: string;         // default 'heard' for recipients; plain string with NO magic keywords
    pinned?: boolean;
    perceived?: string | null;
    perceivedTags?: string | string[];
    perceivedMeta?: Record<string, unknown> | null;
    meta?: Record<string, unknown> | null; // <= 512 UTF-8 bytes
    revealAudience?: boolean; // default false; when true snapshots co-present actors into note.with
    with?: ActorId[] | null;
    onReceive?: ReceiveHook;
    onRehear?: RehearHook;
  }): ClaimId;
  share(claimId: ClaimId, to: ActorId | ActorId[], opts?: {
    from?: ActorId | null;
    origin?: ActorId | null; // first-hand (from === claim.by && !derivedFrom) defaults to claim.by; all relays default to null
    via?: string;
    at?: number;             // cannot combine with due (throws TypeError)
    due?: number;            // cannot combine with onReceive/onRehear/at (throws TypeError)
    stance?: string;
    pinned?: boolean;
    perceived?: string | null;
    perceivedTags?: string | string[];
    perceivedMeta?: Record<string, unknown> | null;
    revealAudience?: boolean;
    with?: ActorId[] | null;
    onReceive?: ReceiveHook;
    onRehear?: RehearHook;
  }): { delivered: ActorId[]; updated: ActorId[]; skipped: ActorId[]; scheduled: boolean; pendingSeq: number | null };
  deliver(now: number, opts?: { onReceive?: ReceiveHook; onRehear?: RehearHook }): Array<{ actor: ActorId; claimId: ClaimId; from: ActorId | null; via: string | null; at: number; reheard: boolean }>;
  cancelPending(filter?: { seq?: number; claimId?: ClaimId; to?: ActorId; via?: string; from?: ActorId | null }): number;
  updateNote(actor: ActorId, claimId: ClaimId, patch: {
    at?: number;
    from?: ActorId | null;
    origin?: ActorId | null;
    via?: string | null;
    stance?: string;
    read?: boolean;
    pinned?: boolean;
    perceived?: string | null;      // null clears distortion and restores claim.text
    perceivedTags?: string | string[] | null;
    perceivedMeta?: Record<string, unknown> | null;
    with?: ActorId[] | null;
  }): boolean;
  forget(actor: ActorId, claimId?: ClaimId): number; // removes one note (even pinned) or clears exited actor + pending + GC
  // AI-facing read boundary (ONLY safe read to feed into an AI prompt)
  knownBy(actor: ActorId, query?: {
    tags?: string | string[];       // OR: matches any tag
    allTags?: string | string[];    // AND: must match every tag
    stances?: string | string[];
    excludeStances?: string | string[];
    unreadOnly?: boolean;
    sort?: 'recent' | 'unread-first';
    limit?: number;
  }): Array<{
    id: ClaimId;
    text: string;
    from: ActorId | null;
    origin: ActorId | null;
    via: string | null;
    at: number;
    stance: string;
    tags: string[];
    read: boolean;
    pinned: boolean;
    ref: ClaimId | null;
    meta?: Record<string, unknown>;
    with?: ActorId[];
  }>;
  // GM / game-rule inspection ONLY — NEVER feed directly into an NPC AI prompt
  whoKnows(claimId: ClaimId, filter?: { stance?: string }): Array<{ actor: ActorId; from: ActorId | null; origin: ActorId | null; via: string | null; at: number; stance: string; read: boolean; pinned: boolean }>;
  trace(claimId: ClaimId): Array<{ id: ClaimId; by: ActorId | null; derivedFrom: ClaimId | null; ref: ClaimId | null; at: number; text: string; tags: string[] }>;
};
```

## 4. Non-negotiable isolation & fail-closed invariants

1. **No ground truth stored**: `truth`, `secretTruth`, `groundTruth`, `systemPrompt`, `worldbook`, `lorebook`, `preset`, `definition`, `regex`, `regexes`, and prototype keys throw `TypeError` anywhere in inputs or `meta`. Keep objective truth in game state (or server-side `context-kit` `judge` presets).
2. **Fail-closed defaults (omitting an optional field gives AI LESS, never MORE)**:
   - **Per-note `origin`**: first-hand delivery (`from === claim.by` and no `derivedFrom`) defaults to `claim.by`; ALL relays (`derivedFrom` or `share` where `from !== claim.by`) default to `origin: null` unless explicitly passed. `trace()` still walks the true chain for game rules.
   - **Misheard `tags` & `meta`**: while `note.perceived` is set, omitted `perceivedTags` returns `tags: []` and omitted `perceivedMeta` omits `meta` (NEVER falls back to `claim.tags` or `claim.meta`). Calling `updateNote(actor, id, { perceived: null })` clears `note.perceived` and restores `claim.text`; explicit `note.tags`/`note.meta` stay until cleared with `null`.
   - **Co-present `with`**: omitted by default (never reveals who else received a claim); recorded only when explicitly opted in via `revealAudience: true` or `with`, and never retroactively modified by later shares.
   - **No implicit `ref` tag inheritance**: `knownBy` matches `tags` / `allTags` strictly against the note's own effective tags; put any needed tags directly on the correction/exposure claim.
   - **No silent drops on scheduled delivery**: passing `onReceive`, `onRehear`, or `share` `at` together with `due` throws `TypeError` instead of silently discarding them.
3. **`stance` has no magic keywords**: defaults are `'know'` (speaker) and `'heard'` (listener). Any other value (`'believe'`, `'unsure'`, `'doubt'`, `'refuted'`, `'fabricated'`) is an ordinary string—entries are never auto-hidden based on `stance`.
4. **Strict `knownBy(actor)` boundary**: reads only `state.notes[actor]`; scrubs `ref` to `null` if `actor` has no note for `claim.ref`; returns fresh clones; `updateNote` on an unheard claim returns `false` with zero side effects. This covers only what `knownBy` returns. Facts in the character profile, a worldbook, a shared prompt or the same chat history stay visible to that character, and a model may still guess right, so do not promise authors that an AI will never reveal a secret.
5. **Pairing boundaries**:
   - **With `community/multi-context-table`**: use `multi-context-table` for isolated AI contexts/turns, and inject `know.knownBy(seatId, { tags, allTags })` into `now` / `buildVars`.
   - **With `community/chat-state-sync`**: store `know.state` as `owner: 'code', private: true` so rewind/fork restores epistemic state without leaking it via `getPublicState()`.
   - **With `community/context-kit`**: keep static prompts cache-stable and pass `knownBy()` output as per-turn dynamic input.
   - **In `GameDefinition.project(state)`**: expose only `knownBy('player')`, never raw `state.knowledge`.
6. **Determinism & save budget**: zero `Date.now()`, zero `Math.random()`, zero `BigInt`. `deliver(now)` is idempotent on consumed entries, runs in `(due, id, seq)` order, expires non-pinned notes past `maxAge`, evicts read-first then oldest over `maxNotes`, and GCs unreferenced dead claims. Call `forget(actor)` for exited characters to reclaim space under a 64 KiB single-key save budget.
