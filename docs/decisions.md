[English](decisions.md) · [繁體中文](decisions.zh-Hant.md) · [简体中文](decisions.zh-Hans.md) · [日本語](decisions.ja.md) · [한국어](decisions.ko.md)

# Turn a player's wild idea into a rule for the next round

**枯れた技術の水平思考** means finding new uses for well-tested technology. Start with a question a player might ask midway through a game. “What if I…?”

**Can I teach the guard dog to follow the wrong person?** Players take the dog on patrol and show it which tracks to follow. On the next shift it picks a trail based on stride length and print depth. A player spots a bias toward deep prints, walks a loop carrying rocks, drops the load and slips back. Teach the dog differently and that escape route might fail. If the dog should always follow the freshest print, one rule will do.

**If I write the law, who can find a loophole?** A player decrees, “No vehicles may enter after dark.” A language model translates that into conditions the player can check. A route search applies them to every merchant. One takes a cart apart and rebuilds it inside the city. Next round, should the ban cover parts deliveries to repair shops too? Players can write laws you never put on a menu, and every merchant tests routes against the same law.

For your game, find one relationship players can change. Make the change visible. Give them a chance to exploit it later, and a reason they might regret it. Sketch two very different ways to play, then keep one. Skip learning or language if neither adds anything.

## Pick a tool by asking where it breaks

| What players need | Try | Watch out for |
|---|---|---|
| Precise timing and repeatable outcomes | Rules, formulas, state machines | A new exception for every sentence a player can say |
| A choice among legal moves | Scoring, batched updates | The top score leads to a dead end. Try search instead. |
| A route or a preview of consequences | Search or fast-forward a copy of the state | Too many branches and no stopping condition |
| Preferences learned from examples | [A small model of your own](examples/decision-model/README.md) | Poor examples, or a problem a counter would solve |
| Free-form input and replies in character | A cloud language model | Waiting for an answer when the game can already tell who scored, how many points or who arrived first |
| A gamble, a promise, consent or a judgment call | A person | Asking players to confirm the only possible outcome over and over |

## Connect only the parts you need

- **Local decisions.** Share only what the decision maker is allowed to see. For a finite choice, pass the current observations and legal moves. Expect one ID or a pass. In `community/local-decision`, `pick` scores options and `step` spreads work across batches. `order.allow` restricts choices and `order.prefer` adds a bonus. You can also compute paths or continuous values yourself. Load JSON weights from the asset manifest and check the features and reference scores. On failure, use the original rules. Never silently switch to a paid AI call.
- **Language.** Check `sdk.capabilities()` first. Declare a context, then use `sdk.context.run` and offer model selection through `sdk.context.pickModel`. Send only shareable facts. Keep prior knowledge separate from what a player just said. Handle negation and misunderstandings. Recheck conditions before acting. Skip optional advice on timeout and keep a retry path for essential dialogue. In single-player, save `options.idempotencyKey` before sending. After a disconnect, check `sdk.context.list` first. Resume with the same key and parameters. A late reply can still cost credits.
- **Multiplayer.** Check `rooms`. To open a room on the site, declare a nonempty `roomFunding.modes` or enable individual AI questions. Messaging alone costs no credits. Players send choices to the lead. The lead sets readers, locks choices with `room.data.write` and `ifVersion`, then resolves the round once after all choices arrive. Only the current lead calls `room.ai.run` for shared AI. The lead can see shared replies. On handover, read progress first and reuse the same `step` for the same action.
- **Next session.** Check `sdk.save.limits()`. Save the outcome actually used and when it took effect. A guest's successful `set` may still be lost on tab close. Allow a fresh start if no record remains. Replay recorded decisions without calling the model again. Unity Web and Godot Web can compute in the engine or send a batch to JS through game commands.

Try removing one technique. If the player's choices and their consequences stay the same, leave it out.
