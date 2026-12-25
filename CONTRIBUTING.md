# Contribute to the Community Source

The community source (`community`) is the primary home for Hearthroom components: UI kits, input controls, audio, effects, AI helpers, templates, and cutting-edge versions of core components.

**Using an AI coding assistant?** Point it directly to [AGENTS.md](AGENTS.md) — it contains the full checklist, `engine-phaser`-style README and screenshot standard, CLI commands, and PR requirements.

## Pick your path

| You want to | Do this |
|---|---|
| Ask a question | Post in [Q&A](https://github.com/hearthroom/components-community/discussions/categories/q-a) |
| Report a problem | [Open a bug report](https://github.com/hearthroom/components-community/issues/new/choose). [Example](docs/examples/issue.md) |
| Propose a component | Start in [Ideas](https://github.com/hearthroom/components-community/discussions/categories/ideas), then [open an issue](https://github.com/hearthroom/components-community/issues/new/choose) |
| Fix or improve someone else's component | See [below](#fix-someone-elses-component) |
| Submit a new component | Read the [requirements](#requirements), then [submit](#submitting) |
| Show what you made | Post in [Show and tell](https://github.com/hearthroom/components-community/discussions/categories/show-and-tell) |

Issues are for bugs and for work that is agreed. Write in any language you are comfortable with.

### Report a problem

Search the [existing issues](https://github.com/hearthroom/components-community/issues?q=is%3Aissue) first. Give the component and its version, what you did, and what happened. Issues are public: leave out private card text, keys and account details.

### Propose a component

Check the [catalog](https://sukisuki.ai/components) first, since improving an existing component is often quicker. In Ideas, say what card authors cannot do today and who would use it. Once people agree it is worth building, open an issue so others can see that the work is taken.

### Fix someone else's component

1. For anything larger than a small fix, open an issue first, so the component's owner can say whether it fits.
2. Change that component only, and add a test that fails without your fix.
3. If a file listed under `files` in `component.json` changes (usually `dist/`), raise the version. If the component has a `src/` folder, change the source as well as `dist/`.
4. Open a pull request, `@`-mention the component's owner from [OWNERS.md](OWNERS.md), and explain the fix or improvement.

A correction to a README, a guide or a test can be merged without a new version. It is released with the component's next version.

## Requirements

- **License**: Use `MIT`, `Apache-2.0`, `BSD-2-Clause`, or `BSD-3-Clause` for the component and every bundled file. Credit bundled third-party files in `files[].license` and root `NOTICE`.
- **Dependencies**: Use other components only when they help. `game-core` saves you work on saves, turns and AI calls, but nothing here has to use it, and you may publish a different core or engine. If you do use it, prefer `official/game-core` unless you need something only `community/game-core` has. Every dependency must already be published in `official` or `community`.
- **Self-contained & respectful**: No external network requests or remote code loading, and never include another author's private card content, Lorebooks, prompts, or unlicensed media.
- **Names**: Give it a short noun phrase as a title, such as "Dice checks", and share the same words with related components. See [Names and summaries](AGENTS.md#names-and-summaries); the tests check length and duplicates.
- **Documentation & tests**: Follow the `engine-phaser` README format (intro, when to use, 16:9 WebP screenshot + italic caption, Install, Minimal example, API, FAQ), provide `AGENTS.md`, and add automated tests under `components/<name>/test/*.test.mjs`.

## Submitting

You need [Node.js](https://nodejs.org) (the checks use version 24) and the [Hearthroom CLI](https://github.com/hearthroom/cli#install).

1. Fork this repository, clone your fork, and start a branch from the latest `main`:
   ```bash
   git remote add upstream https://github.com/hearthroom/components-community.git
   git fetch upstream
   git checkout -b my-change upstream/main
   ```
2. Make your change. A new component goes under `components/<name>/` and is registered in `hearthroom-source.json`. Add yourself as its owner in [OWNERS.md](OWNERS.md).
3. Run the tests:
   ```bash
   npm ci
   npm test
   ```
4. If you added a component or a new version, update the index and run the source check:
   ```bash
   hearthroom component submit --to community components/<name>
   hearthroom component pack --check --catalog --target community --base "$(git rev-parse upstream/main)"
   ```
5. Commit the updated `components/<name>/component.json` and root `hearthroom-index.json` with your files, then open a pull request. [Example](docs/examples/pull-request.md).

Keep one pull request to one component. If component B needs a new component A, get A published first.

## What it takes to merge

**A change to an existing component** needs passing checks and the agreement of that component's owner. There is no second in-depth review. If the owner wrote the pull request, they have already agreed.

**A new component** gets a check by a community maintainer:

- The licence and credits are complete, and nothing comes from someone else's private card.
- It is safe: no hidden network calls, no remote code.
- It installs and works as its README says.

A community maintainer then approves the pull request on GitHub and merges it. GitHub does not let anyone approve their own pull request, so another maintainer does this for a maintainer's own work.

`game-core`, the `engine-*` components and `multi-context-table` follow the same rules. Their issues and pull requests belong here too: the [`official` source](https://github.com/hearthroom/components) only copies stable versions from this repository. A change that breaks existing use gets a new major version, so cards stay on the version they installed until their author updates.

GitHub blocks a merge until the `source` check passes and one approval is given. The tests should pass too. If one fails for a reason that is not yours, say so in the pull request.

## If nobody answers

Nobody here has a fixed reply time.

- **The checks have not started.** On your first pull request, a maintainer has to allow them to run. You do not need to do anything.
- **A week has passed.** Leave one comment that says what you are waiting for: the owner's agreement, an approval, or an answer.
- **Still nothing.** Post the link in [General](https://github.com/hearthroom/components-community/discussions/categories/general). If the component's owner is gone, [GOVERNANCE.md](GOVERNANCE.md#stepping-back) says how someone else can take it over.
- **You need it now.** The licences allow you to keep a changed copy in your own card. Keep the licence and credits with it.

## Publishing

Merging is publishing. After a merge to `main`, GitHub Actions tags each new version as `<name>@<version>` and lists it in the Hearthroom catalog. A merge without a new version publishes no release.

Published versions cannot be changed. If something is wrong, submit a new version. Do not reuse an already published version number for changed content.

## Conduct and decisions

Follow the [code of conduct](CODE_OF_CONDUCT.md). [GOVERNANCE.md](GOVERNANCE.md) says who decides what. The community can change this guide too: open a pull request.
