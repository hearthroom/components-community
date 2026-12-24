# Example: a useful pull request

Based on [pull request #34](https://github.com/hearthroom/components-community/pull/34), shortened, with the player messages translated. The quoted parts are the description. The text under each one says why it helps.

> **game-turn-ux 1.7.4: a refused New game says what the full-slots notice says**

**Title.** Component, new version, and what is different for the player.

> Every save slot is used and no game is being played. The panel says "Save slots are full. Delete one to start a new game."
>
> - **Before:** pressing New game showed an error about saving.
> - **Now:** the error is the same sentence as the notice.

**What changes for the player.** The situation comes first, then before and after. The component's owner can judge the idea without reading any code.

> A refused save still shows its own message. Loading a game is not affected.

**What stays the same.** It answers the next question a reader would have, and shows that the author looked at the neighbouring cases.

> - New test, fails on `main`: fill every slot, press New game, and check that the error equals the notice.
> - The existing test still covers a refused save.

**A test that fails without the change.** This proves the problem was real, and keeps it from coming back.

> - `npm test`: 829 pass, 0 fail
> - `hearthroom component submit`: passed
> - `hearthroom component pack --check --catalog`: passed

**Results, not only "tested".** If you skipped something, say so. "Not tested on a phone" is useful to know.

## The files it changed

| File | Why |
|---|---|
| `components/game-turn-ux/src/` | The fix |
| `components/game-turn-ux/dist/index.mjs` | The built file that cards load |
| `components/game-turn-ux/test/slots-panel.test.mjs` | The new test |
| `components/game-turn-ux/component.json` | The new version number and file checksums |
| `hearthroom-index.json` | The updated index, written by the CLI |

One component, one problem, nothing unrelated. After the merge, the version was tagged as `game-turn-ux@1.7.4`.

## For a new component

Also say who it is for, show a screenshot of it running, and list the licence of every file you did not make.
