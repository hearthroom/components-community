# Multiplayer chat history

Keeps an ordered, deduplicated chat log for a multiplayer room, automatically catches up missed messages on reconnect or late mount, marks where unread messages begin (`firstUnreadSeq`), distinguishes system or stand-in lines from human players, and turns safe URLs into clickable links using the platform's own rules.

It only manages the message log and helpers. It draws nothing on screen; render `snapshot().messages` with your own chat layout.

**When to use it**: Any multiplayer card with group chat, lobby chat, or player dialogue—works completely standalone without `multiplayer-seats` or `multiplayer-turns`. For single-player chat variable sync, use `community/chat-state-sync`.

![Group chat in a live multiplayer room: ordered messages from players and the story host, private hints, and live typing status](media/cover.webp)

*Group chat in a live multiplayer room: ordered messages from players and the story host, private hints, and live typing status*

## Install

To add it to a card you already have, install it first.

```sh
hearthroom component add community/multiplayer-chat --dir my-game
hearthroom media manifest my-game
```

Then connect `rules.json` (`pageMode: "sandbox"` and the `game-launch` rule), `welcome.md` (`⟦hearthroom-game-launch⟧`), and `assets/game/main.mjs` once per card, then refresh the asset list and preview:

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

New to the `hearthroom` command? See the [install guide](https://cli.hearthroom.club/guides/install/).

## Minimal example

**1. Create a card and install the component.**

```sh
hearthroom game init my-game --engine dom --language en
hearthroom component add community/multiplayer-chat --dir my-game
```

**2. Add the standard `game-launch` sandbox rule to `my-game/rules.json`.**

```json
{
  "pageMode": "sandbox",
  "cardFormat": "tavern",
  "mountLayer": "over",
  "rules": [
    {
      "id": "game-launch",
      "name": "Launch game",
      "find": "⟦hearthroom-game-launch⟧",
      "enabled": true,
      "replace": "<script type=\"module\">\nconst manifest = /*hr:manifest*/{\"version\":1,\"assets\":{}}/*/hr:manifest*/;\nconst url = (key) => new URL(manifest.assets[key].url, location.origin).href;\nconst use = (name, file = 'dist/index.mjs') => import(url(Object.keys(manifest.assets).find((k) => k.includes('/' + name + '@') && k.endsWith('/' + file))));\nconst { start } = await import(url('game/main.mjs'));\nawait start({ sdk: window.sdk, manifest, url, use });\n</script>"
    }
  ]
}
```

**3. Create `my-game/assets/game/main.mjs`.**

```js
export async function start({ sdk, use }) {
  const { createRoomChat, tokenizePlainTextLinks } = await use('multiplayer-chat');

  const chat = createRoomChat({ sdk, persist: false });

  sdk.stage.open('full');
  const root = sdk.stage.el();
  chat.subscribe((snap) => {
    root.textContent = snap.messages
      .map((m) => `#${m.seq} ${m.speaker}: ${m.text}`)
      .join('\n');
  });

  if (sdk.capabilities?.().rooms && sdk.room.info()) {
    await chat.send('Hello everyone!');
    console.log(tokenizePlainTextLinks('See https://sukisuki.ai/guide', ['sukisuki.ai']));
  }
}
```

**4. Refresh the asset list and preview.**

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

## API

### `createRoomChat(options)`

| Option | Default | Description |
|---|---|---|
| `sdk` | required | Sandbox SDK (`protocol >= 2`, `capabilities().rooms === true`). |
| `namespace` | `'chat'` | Message namespace (`DEFAULT_NAMESPACE`). |
| `persist` | `true` | Pass `false` inside live multiplayer rooms (room pages block `sdk.save` writes so room chat never mixes into a player's single-player saves). |
| `maxMessages` | `500` | Maximum messages kept in memory. |
| `isBlocked` | — | Optional callback `(memberId) => boolean` to mark blocked members' lines. |
| `filter` | — | Optional predicate `(msg) => boolean` for custom filtering. |

### Methods & Exports

| Export / Method | Description |
|---|---|
| `snapshot()` | `{ roomCode, selfId, messages[], lastSeq, readSeq, unreadCount, firstUnreadSeq, roomEnded }`. Each message includes `{ seq, from, speaker, kind, aiTakeover, reportableHuman, lead, text, at, self, blocked }`. |
| `send(text, opts?)` | Sends human text via `sdk.room.send({ text })` so platform moderation, reporting, and blocking apply. |
| `sendAsLead(text, opts?)` | Lead-only system or stand-in line verified by server `m.lead === true`; set `aiTakeover: true` so `reportableHuman` is `false`. |
| `catchUp()` / `markRead(seq?)` | Pulls missed room messages after reconnect and clears `firstUnreadSeq`. |
| `tokenizePlainTextLinks(text, ownHosts?)` / `extractUrlSpans(text, ownHosts?)` | Splits plain text into safe link tokens matching the platform room text guard. |
| `subscribe(fn)` / `destroy()` | Subscribes to updates or cleans up listeners. |

## Errors

| Code | Cause and handling |
|---|---|
| `NOT_IN_ROOM` | Sent before joining a room or after the room closed. |
| `NOT_ALLOWED` | Non-lead called `sendAsLead()`. |
| `RATE_LIMITED` | Too many messages in a short window (`err.retryAfterMs` indicates wait time); keep the player's draft in the input box. |
| `CONTENT_BLOCKED` | Blocked by platform text rules; keep the draft so the player can edit. |

## Limits and FAQ

**Are private `to: 'lead'` game actions included in `snapshot().messages`?**
No. `multiplayer-chat` only collects chat messages—private `to: 'lead'` game moves and other components' internal messages (`data.$part`) stay out of the chat log, even on the lead's device.

**Can a room page write chat history into `sdk.save`?**
No. Once a page enters a multiplayer room, the platform blocks `sdk.save` on that page so room chat never overwrites or mixes into a player's single-player saves. Pass `persist: false` when creating `createRoomChat`.

**Why does `firstUnreadSeq` stay `null` during normal chat?**
It marks only a reconnect or late-mount catch-up gap so your UI can draw a "missed while offline" divider until `markRead()` is called.
