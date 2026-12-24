# Character packs

A character pack puts another work's cast at the table: portraits, names, how they sound, colours, the
day and night backgrounds, and a few fixed lines. It never changes the rules, the strategy guide, the
tools or what a seat is told about the match.

A pack is a DLC by the card's own author. Only the author's DLCs may carry display rules, so nobody
else can put words in front of the AI seats this way.

## From a file to a DLC

```
node scripts/build-wolf-pack.mjs base.json lines.json voices.json > rule.json
```

The files are laid over each other in order; people are matched by `key`. To change a voice, change
its file, raise `version` and build again: the game's program does not change. The script makes the
same check as the game and also refuses words for roles in any language ("hunter", "騎士"), because
the page and the table read "I am the hunter" as a claim. Put the rule it prints into the DLC's
`rules`; the DLC needs no opening, lorebook, contexts or tools.

## Format 1

| Field | What it is | Limit |
|---|---|---|
| `format` | `1`. A higher number is told to the player as "needs a newer version of this game" | |
| `id` | the pack's code, the same in every version | `a-z`, `0-9`, `_`; 32 |
| `version` | `1.2.3` | |
| `work` | the work's name alone, on the setup page's button, 5 languages | 24 each |
| `name` | the whole pack's name, under the faces, 5 languages | 24 each |
| `people` | exactly 12 (the deal then draws as it does for the game's own cast) | |
| `people[].key` | the person's code, once in a pack | `a-z`, `0-9`, `_`; 32 |
| `people[].label` | the nickname **the AI seats read**, in Latin letters | 14 |
| `people[].play` | how the person sounds, **the AI seat reads it**; one line | 240 |
| `people[].name`, `.style` | shown to the player, 5 languages | 24, 60 |
| `people[].color` | `#rrggbb`, behind the portrait | |
| `people[].art` | portrait, 3:4, in the platform's library | |
| `people[].lines` | `out`, `win`, `voted`, 5 languages each | 120 |
| `bonds` | optional: `{ who, about, when, text }`, `who` says it about `about`; `when` is `out`, `voted` or `win` | 24; text 120 |
| `small` | optional: `true` when the library has a small picture beside every portrait, `x.webp` and `x-s.webp` (288×384). The setup page's faces use it; the match keeps the portrait. An older game leaves it out | |
| `backgrounds` | optional, with `theme`: `day`, `night`, `daySoft`, `nightSoft`, all four | |
| `theme` | optional, with `backgrounds`: `day` and `night`, each any of `bg paper raise field soft line foot bar0 bar bar2 bar3 barl` | `#rrggbb` |

`play` says how the person sounds and nothing else. A word on how to play, whom to trust, what to
look at or when to speak is read by the seat as an instruction, and makes it play worse or give
itself away. No check can tell the two apart: read every voice for it before a pack goes out.

Texts are one line of what can be seen: control characters, invisible ones (but the two joiners) and
half pairs are refused.

The 5 languages are `zh-Hant`, `zh-Hans`, `en`, `ja`, `ko`; none may be missing. A whole pack is at
most 32 KB. Pictures must be `https://assets.arkolink.com/…`. A match already dealt keeps
the pictures it was dealt with, so one a published pack once named must stay in the library. The page
shows them from there even when the match was dealt while the library had another name.

`theme` sets surfaces only. The text and role colours are the game's own, and a surface they do not
read on (4.5:1) drops them. `theme` and `backgrounds` come together: one without the other, or a
background that does not load, and the page keeps the game's own of both. The pack still plays.

## What the player sees

- The setup page has a row for the cast only while a pack is on. It starts on the pack last picked
  if that is still on, else on the game's own cast: a pack may have come on by itself.
- A pack that is broken or too new is left out with a sentence saying so. The match can always start.
- A fixed line shows only on a page whose result everyone has just been told: who left, a day vote,
  the end. What one person says to another comes before the person's own line. The player's own seat
  never speaks. Lines are not in the record of the match and are never sent to an AI seat.
- No portrait: the person's colour with the first letter of the name. No background: the game's own.

## A cast the player picks

While a pack is on, "Pick your own" lets the player choose people from every pack that is on and from
the game's own twelve, and who the player is (`own-cast.mjs`).

- The page draws who sits down and sends only them to the deal, which checks every person again
  (`readMix()` in `packs.mjs`). Seats left over go to people of the works picked from; when more are
  picked than there are seats, the deal draws from them.
- Nobody sits twice, and neither do two people under one nickname (`label`, whatever its case): the
  AI seats tell people apart by it alone. Give the people of a new pack nicknames no other pack uses.
- The table wears the game's own colours and backgrounds.
- The seats and roles are drawn as for any other cast. That the player chose who they are is not
  written anywhere an AI seat reads.
- The people of a pack that is off are skipped, not forgotten: they are back when the pack is.
- The size limit of one pack holds for a picked table too. When the people picked are larger, the
  lines between two of them are left out first, then the longest fixed lines. The voices never are.

## What a match keeps

The deal copies the pack's name, version, look and the people dealt in into the match
(`state.pack`). For a picked cast that is the people from packs, under the pack's id and their own key
(`star_rail:kafka`); the game's own people keep their plain key. A match goes on with the same people after the DLC is turned off, updated or taken
down; the next deal reads what is on then. So **a picture that was ever published must stay in the
library under the same name**: old matches still point at it. Give a changed picture a new name.

## Known limits

Two ways a pack can go missing without a word on the setup page. Both take a script the build script
did not write, and the match still starts with the game's own cast or the packs that did arrive.

- A rule written by hand whose script stops before it adds the pack: the game never learns there was one.
- Another script that freezes `window.__wolf6Packs`: the packs after it cannot be
  added, whoever wrote their rules.
