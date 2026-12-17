# Contribute to the Community Source

The community source (`community`) is the primary home for Hearthroom game components: UI kits, input controls, audio, effects, AI helpers, templates, and leading-edge iterations of core components.

**Using an AI coding assistant?** Point it directly to [AGENTS.md](AGENTS.md) — it contains the full checklist, `engine-phaser`-style README and screenshot standard, CLI commands, and PR requirements.

## Requirements

- **License**: Use `MIT`, `Apache-2.0`, `BSD-2-Clause`, or `BSD-3-Clause` for the component and every bundled file. Credit bundled third-party files in `files[].license` and root `NOTICE`.
- **Default dependency**: Non-core components should depend on `official/game-core` by default unless they require an API only available in `community/game-core`. All dependencies must already be published in `official` or `community`.
- **Self-contained & respectful**: No external network requests or remote code loading, and never include another author's private card content, Lorebooks, prompts, or unlicensed media.
- **Documentation & tests**: Follow the `engine-phaser` README format (intro, when to use, 16:9 WebP screenshot + italic caption, Install, Minimal example, API, FAQ), provide `AGENTS.md`, and add automated tests under `components/<name>/test/*.test.mjs`.

## Submitting

1. Fork this repository, add your component under `components/<name>/`, and register it in `hearthroom-source.json`.
2. Run `npm test`.
3. Run:
   ```bash
   hearthroom component submit --to community components/<name>
   git fetch upstream
   hearthroom component pack --check --catalog --target community --base "$(git rev-parse upstream/main)"
   ```
4. Commit the updated `components/<name>/component.json` and root `hearthroom-index.json`, then open a pull request.
5. **Editing someone else's component**: Open a PR, `@`-mention the original author, and explain the fix or improvement.

## Review and Automatic Publishing

Community maintainers review PRs for license/attribution compliance, security (no hidden network calls or private card content), declared rating, screenshot/README quality, and maintainer alignment.

Once CI passes and a maintainer approves and merges the PR to `main`, GitHub Actions automatically tags `<name>@<version>` and publishes the release to the Hearthroom catalog through the same indexing pipeline as the official source. Do not reuse an already published version number for changed content.
