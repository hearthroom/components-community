[English](README.md) · [繁體中文](README.zh-Hant.md) · [简体中文](README.zh-Hans.md) · [日本語](README.ja.md) · [한국어](README.ko.md)

# Hearthroom Community Components

Ready-made parts for cards of every kind on [Hearthroom](https://sukisuki.ai), from chat cards to full games: dice rolls and character sheets in the chat, line-by-line dialogue boxes, character art and scene changes, sound effects, saves, and 2D and 3D game engines. Each part is a **component**: a folder of code with a guide, a version number and an open licence. You add it to your card instead of writing that part yourself.

The community and the authors maintain these components and decide what goes in and how it works. Hearthroom provides the platform they are published on.

The game core and the engines here are only a first version. Change them, take one over, or publish a different one of your own. Changes to them are made here; the [`official` source](https://github.com/hearthroom/components) only copies stable versions from this repository, so the versions here can be newer. Cards that already use a component keep the version they installed until their author updates it.

## Use a component

1. Browse the [component catalog](https://sukisuki.ai/components). Each page shows what the component does and how to call it.
2. Install the [Hearthroom CLI](https://github.com/hearthroom/cli#install).
3. Add the component to your card folder:

   ```sh
   hearthroom component add community/sfx-synth --dir my-card
   ```

4. Follow the "Minimal example" in that component's README. If an AI assistant writes your card, have it run `hearthroom component guide community/sfx-synth`, which prints the guide written for assistants.

Want game characters to make their own choices? Share the [decision guide](docs/decisions.md) with your card-writing assistant, or [train a partner with six examples](docs/examples/decision-model/README.md) on your computer.

## Find your way around

To understand one component, read its `README.md`, then `AGENTS.md`, then `src/`. [sfx-synth](components/sfx-synth/README.md) is a good first one: it needs no other component.

| Path | What it holds |
|---|---|
| `components/` | One folder per component: guides, code, tests, images |
| `cards/` | Card source. [wolf6](cards/wolf6/README.md) is a complete werewolf game |
| `contracts/` | The formats that `component.json` and the other data files follow |
| `scripts/` | Runs the tests, publishes releases, builds werewolf character packs |
| `templates/` | A bare README outline |
| `test/` | Tests for the cards and the publishing script. Component tests sit with each component |
| `tools/` | Helper code for preparing map data |
| `hearthroom-source.json` | The list of components in this repository, edited by hand |
| `hearthroom-index.json` | The published index, written by the CLI. Do not edit it by hand |

## How a change gets published

1. **Idea or issue.** Talk an idea over in Discussions. Open an issue for a bug or for work that is agreed. A small fix can skip this step.
2. **Branch.** Make the change in your own fork.
3. **Checks.** Run them on your computer. They run again on the pull request.
4. **Agreement.** For an existing component, its owner agrees to the change. For a new one, a community maintainer checks the licence, safety, and that it works as its README says.
5. **Merge.** A community maintainer approves and merges. Merging is publishing: every new component version is tagged and listed in the catalog automatically. A published version cannot be changed, so a later fix needs a new version number.

## Take part

From small to large:

- Answer a question, or add what you know to an [open issue](https://github.com/hearthroom/components-community/issues).
- [Report a problem](https://github.com/hearthroom/components-community/issues/new/choose).
- Correct a guide or improve a translation.
- Fix a bug and add a test for it.
- Propose a component, then build it.

[CONTRIBUTING.md](CONTRIBUTING.md) has the steps. There is a worked example of [an issue](docs/examples/issue.md) and of [a pull request](docs/examples/pull-request.md). AI assistants should read [AGENTS.md](AGENTS.md). [GOVERNANCE.md](GOVERNANCE.md) explains who decides what and how to become a maintainer. [OWNERS.md](OWNERS.md) lists who looks after each component, and which ones are looking for someone.

## Where to talk

Any language is fine.

- **Questions:** [Q&A](https://github.com/hearthroom/components-community/discussions/categories/q-a)
- **Ideas:** [Ideas](https://github.com/hearthroom/components-community/discussions/categories/ideas)
- **Something you finished:** [Show and tell](https://github.com/hearthroom/components-community/discussions/categories/show-and-tell)
- **Chat:** [Discord channel](https://discord.com/channels/1547534113601224764/1585587095039377498)

Please follow the [code of conduct](CODE_OF_CONDUCT.md). The code is under the [MIT licence](LICENSE); bundled third-party files are credited in [NOTICE](NOTICE).
