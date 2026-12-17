## Component and version

- Component ID and version (e.g. `community/<name>@1.0.0`):
- New component or update to an existing component? (If updating someone else's component, mention the original author with `@handle` and explain the change):
- Catalog rating and preview image(s) (16:9 WebP, ≤ 512 KiB):
- License and attribution for the component and every bundled file (`MIT`, `Apache-2.0`, `BSD-2-Clause`, or `BSD-3-Clause`):
- Build and test commands run (paste actual output summary):
- Published dependencies (non-core components should default to `official/game-core` unless requiring a newer `community/game-core` API):

## Checks

- [ ] I have permission to publish every included file and image, and nothing is copied from another author's private card, Lorebook, prompts, or unpublished rules.
- [ ] The component is self-contained with no external network requests or remote code loading.
- [ ] README follows the `engine-phaser` structure (intro, when to use, 16:9 screenshot + italic caption, Install, Minimal example, API, FAQ — no wishlist/TODO sections) and `AGENTS.md` is complete.
- [ ] `hearthroom component submit --to community components/<name>` and `hearthroom component pack --check --catalog --target community --base "$(git rev-parse upstream/main)"` both passed, and updated `component.json` and `hearthroom-index.json` are committed.
- [ ] Automated tests passed (`npm test`) and a new semantic version was used for any changed released content.
