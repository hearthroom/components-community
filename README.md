# Hearthroom Community Components

The community source (`community`) is the main iteration channel for Hearthroom game components:

- **All non-core components** (UI kits, virtual input, HUD, audio, effects, AI judges/rosters, templates, and utility libraries) live and release here.
- **Core components** (`game-core`, `engine-phaser`, `engine-three`, `engine-godot`, `multi-context-table`) also iterate here on the same version line before stable releases are manually synced to the `official` source.

Contributors maintain their own components. Community maintainers review pull requests for licenses, attribution, security, declared ratings, and quality; once approved and merged to `main`, releases are tagged and indexed automatically into the platform catalog.

## Stage as canvas, features in components

The play stage and sandbox host act only as a canvas exposing foundational SDK capabilities; they do not render game-specific UI or change shared stage behaviour across other cards. Build gameplay UI and higher-level wrappers (such as an in-game model picker) as reusable components here on top of existing SDK capabilities, letting each card decide where and how to mount them. If your component needs a foundational capability the stage does not yet expose, request that base capability rather than asking for card-specific UI in the stage.

- Human guide: [CONTRIBUTING.md](CONTRIBUTING.md)
- AI coding assistant guide: [AGENTS.md](AGENTS.md)
- Shared contract schemas: [hearthroom/components/contracts](https://github.com/hearthroom/components/tree/main/contracts)
