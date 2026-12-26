# Multiplayer chat history (`community/multiplayer-chat`)

## 1. When to use / Do NOT use
- **Use when**: your multiplayer room card needs ordered, deduplicated chat history, automatic catch-up on reconnect or late mount, a reconnect unread divider (`firstUnreadSeq`), blocked/muted flags, AI-takeover attribution, and platform-parity URL link tokenization.
- **Do NOT use when**: you only need single-player chat variable sync (use `community/chat-state-sync`). Note: once a page enters a multiplayer room, the platform seals `sdk.save` writes on that document; pass `persist: false` inside live rooms.

## 2. Minimal wiring
```js
const { createRoomChat, tokenizePlainTextLinks } = await use('multiplayer-chat');

const chat = createRoomChat({ sdk, persist: false });
chat.subscribe((snap) => renderChat(snap));

await chat.send('Hello everyone!');
// On lead: verified AI/system line (non-lead cannot spoof)
if (sdk.room.lead.get().self) {
  await chat.sendAsLead('Welcome to the table.', { kind: 'ai', speaker: 'Host NPC' });
}

// Safe URL link tokenization matching platform room text rules:
const tokens = tokenizePlainTextLinks('See https://sukisuki.ai/guide', ['sukisuki.ai']);
```

## 3. Exports & API
- `DEFAULT_NAMESPACE`: `'chat'`
- `defaultChatSaveKey(roomCode)` -> `'room_chat_<roomCode>'`
- `readRoomChatArchive(save, roomCode, { saveKey? })` -> persisted archive object or `null`.
- `extractUrlSpans(rawText, ownHosts?)` / `tokenizePlainTextLinks(rawText, ownHosts?)`: plain-text URL tokenizer sharing the exact boundary rules of the platform's room text guard (`http://`, `https://`, `www.` only; `user@host` and invisible-char-obfuscated URLs stay `linkable: false`).
- `createRoomChat({ sdk, namespace?, save?, persist?, saveKey?, maxMessages?, maxArchiveBytes?, hideOffline?, isBlocked?, filter?, saveDebounceMs? })`:
  - `snapshot()`: `{ roomCode, selfId, messages[], lastSeq, readSeq, unreadCount, firstUnreadSeq, archivedAt, roomEnded, saving }`.
    - Each message: `{ seq, from, name, speaker, seatId, kind, authorKind, aiTakeover, reportableHuman, lead, to, text, ai, data, at, by, self, blocked }`. What the room's own AI wrote has `kind: 'ai'`, `from: null`, and `ai: { context, instance, source, step, retry, status, toolCall?, reason?, reasonCode? }`; everyone else has `ai: null`.
  - `send(text, { to?, seatId?, data? })`: always places player text in `sdk.room.send({ text })` and propagates platform errors (`RATE_LIMITED` with `retryAfterMs`, `CONTENT_BLOCKED`, etc.) directly without internal auto-retry so UI can retain input or offer a cancellable retry.
  - `post(text, { to?, seatId?, data? })`: for a chat box. Goes through `snapshot().outbox`, so the player can keep writing: one line is on its way at a time and nothing overtakes a line that waits. `RATE_LIMITED` with `retryAfterMs` is sent again by itself once; every other error stops. Resolves `{ seq }`; rejects when the line needs the player, or with `CANCELLED`. Catch it and draw the outbox.
    - `snapshot().outbox[]`: `{ id, text, to, seatId, data, state, sendAt, code, detail }`. `state`: `queued` | `sending` | `waiting` (goes out by itself at `sendAt`, in `Date.now()` time) | `failed` (holds the lines behind it) | `blocked` (`CONTENT_BLOCKED`; lines behind it go on). `detail` is the error's `data`: `reason` is `words`, `link` (with `maxExternalLinks`), `repeat` or `invisible`.
    - `cancel(id)`: takes a line out and returns `{ text, to, seatId, data }` to put back into the input, or `null` when it is already on its way. `resend(id)`: sends a `failed` line again in its old place.
    - Offline nothing is tried; it goes on when the connection is back. The outbox is emptied on `room:end` and `destroy()`.
  - `sendAsLead(text, { kind?, speaker?, seatId?, aiTakeover?, to?, data? })`: lead-only; verified on receive via server `m.lead === true`.
  - `forward(seq, to?)`, `catchUp()`, `markRead(seq?)`, `saveNow()`, `loadArchive(roomCode?)`, `messages()`, `subscribe(fn)`, `destroy()`.

## 4. Privacy & moderation invariants
- **Personal archive contains only what this player saw**: `to === 'lead'` messages and other components' internal frames (`data.$part`) are never ingested or saved—even when this player was temporarily room lead.
- **Moderation attribution**: human-typed text always goes in `sdk.room.send({ text })`; AI-takeover lines sent by lead carry `aiTakeover: true` and `reportableHuman: false` so UI/moderation does not blame the offline human.
- **`firstUnreadSeq` semantics**: stays `null` during continuous online chat; points to the first missed message after a disconnect or reload catch-up gap until `markRead()` is called.
- **Quota safety**: automatically trims oldest archived messages to stay within `sdk.save.limits().maxValueBytes`.
