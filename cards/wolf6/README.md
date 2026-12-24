# Werewolf (狼人殺大亂鬥)

The full source of the werewolf card played on Hearthroom: rules, pages, texts in five languages, the
AI seats' prompts, art and tests (`test/wolf6*.test.mjs`). It is a copy of the version that is live,
updated with each release. MIT, like the rest of this repository; the art here is AI-generated.

- Rules: `rules.mjs`. Texts: `text.mjs`. AI seats: `contexts/`. Your own cast: `docs/character-packs.md`.
- Build a card folder with `scripts/build-demo-card.mjs --card cards/wolf6 --engine dom --hosting library`
  from [hearthroom/components](https://github.com/hearthroom/components).
- The fan-made character packs are separate and are not part of this source.
