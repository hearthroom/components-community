# Example: a useful issue

Based on [issue #44](https://github.com/hearthroom/components-community/issues/44), shortened and in simpler words. The quoted parts are the issue. The text under each one says why it helps.

> **game-core: a paid step can be charged again after a reload**

**Title.** It names the component and what goes wrong for a player. Someone scanning the list can tell whether this is their problem.

> Already in 1.6.0 on `main`. Not caused by pull requests #42 and #43.

**Version and what was ruled out.** Whoever picks this up knows which code to read and which changes not to suspect.

> If the page reloads after a paid step was sent, the same step can be sent and charged a second time.
>
> `game.ai.call` and `game.ai.narrate` make a new ID each time they run and save nothing before sending. A test that kept the platform's own duplicate check still saw two charges.

**What happens.** The first sentence is what the player sees, and is enough for a report. The second paragraph is what the reporter found in the code. It speeds up the fix, but you can report a problem without it.

> Before a paid step is sent, save an ID for it. After a reload, look that ID up. If the step already went through, carry on from it and do not send it again.

**What should happen instead.** It describes a result that can be checked. If you only know the result you want, write that and leave the method to whoever fixes it.

> Reload between the send and the save, for a turn, for `ai.call` and for narration. Each step must be charged exactly once, and the game must play on or show "Check progress".

**How to test it.** These steps show the problem now, and later prove that it is fixed.

## If you are not a programmer

This much is already a good report. It is an invented report of a real problem:

> **game-turn-ux: New game shows a message about saving**
>
> community/game-turn-ux 1.7.3. All my save slots were full and no game was running. I pressed New game. The error talked about saving, but I was not saving. I expected it to say that I need to delete a slot first.

It has the component, the version, the steps, what happened and what was expected. The [pull request example](pull-request.md) shows how the problem was fixed.
