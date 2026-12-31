# Werewolf, complete game

The source of a whole game card, listed as a template. It is not a component to install: do not run
`component add community/wolf6`, which only adds a license file. Read or copy the source instead.

- Rules are in rules.mjs and know nothing about the screen. Each AI seat is its own context
  (contexts/ai_1 to ai_12, and advisor), run through official/multi-context-table, and is sent only
  what it may see. Never put a hidden role, a night action or another seat's thought into a seat's
  variables, into public state, or into a log.
- Multiplayer rooms live in room.mjs (room state sync and per-seat slices), party.mjs
  (wiring multiplayer-seats, multiplayer-turns and multiplayer-lobby), and advisor-room.mjs
  (personal per-player advisor). Keep public and per-seat ACLs strict; never send hidden state to
  spectators or other seats before phase === 'end'.
- The deal shuffles human and AI seats together. Use the current match view for seat numbers and
  names, including after reconnecting. Lobby order only applies before the deal.
- Screens read the match through facts.mjs: what the player has read so far, not the state itself.
  The rules run ahead of the reader, so a screen that reads the state gives the result away.
- Every sentence shown to the player is in text.mjs, in five languages. Add all five together.
- Table sizes and roles are BOARDS in rules.mjs. The guide the seats read is docs/strategy-guide.md;
  change it when a rule changes.
- Your own cast: docs/character-packs.md. Fan-made packs are not part of this source.
- Tests are test/wolf6*.test.mjs in the repository. Start with
  `node --test test/wolf6-night.test.mjs test/wolf6-talk.test.mjs test/wolf6-multi-human.test.mjs test/wolf6-multiplayer-ending.test.mjs`;
  the wolf6-long ones take minutes.
