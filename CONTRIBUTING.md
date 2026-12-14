# Contributing to the community source

The community source is the place for components their authors maintain. The Hearthroom team merges them after a short check, and a merged component is listed in the catalog on the Games page under the community source.

## Requirements

- **License.** MIT, Apache-2.0, BSD-2-Clause or BSD-3-Clause, for the component and every bundled file. Licenses that require cards using the component to release their own source, such as the GPL family, are not accepted. Bundled files by others name their license in the `license` of their `files` entry and are credited in the component's README.
- **Package.** A folder under `components/` with `component.json`, `README.md`, the agent guide named in `agentGuide`, and the catalog cover and up to four screenshots (PNG, JPEG or WebP, 512 KiB each). The entry file stays within the 2 MiB startup budget; a component's files stay within 20 MiB.
- **Dependencies.** Every dependency, at every level, is a version already listed in the official or community catalog.
- **Self-contained.** The component connects to no host and loads no remote code.
- **Your own work.** Nothing in the package or its images is taken from someone else's card: no lorebook, prompts, display rules, character art or writing.

## Review

CI builds the Hearthroom CLI and runs `hearthroom component pack --check --catalog --target community`: manifest format, license, file sizes and SHA-256 digests, the source index, catalog dependencies, image formats, the agent guide, and that released versions keep their content.

A maintainer then checks one fixed list: the rating matches the content, there are no outside connections or remote code, licenses and credits are complete, the cover and screenshots are acceptable, and nothing comes from another person's card. Code quality and design are not reviewed. You maintain the component; the team does not take over its upkeep.

## Submitting

1. Fork this repository, add your folder under `components/` and list it in `hearthroom-source.json`.
2. From the repository root, run `hearthroom component submit --to community components/<name>`. It checks the package and its catalog dependencies, then updates `component.json` and `hearthroom-index.json`; commit both with your files.
3. Open a pull request and fill in the template: build steps, licenses and credits for bundled files, and the reason for the rating.

After the pull request is merged and the version is approved for release, an upstream maintainer tags the release commit `<name>@<version>`.

## New versions

Each new version is its own pull request and goes through the same checks. Use a new semantic version whenever released files change; a version number already published cannot be reused for different content.

## Withdrawn components

A version with a problem is withdrawn, or the component is moved out of this source. Cards that already include its files keep them.

## READMEs

The catalog shows `README.md` from the repository root and from each component folder, read at the same commit as the index. `README.zh-Hant.md`, `README.zh-Hans.md`, `README.en.md`, `README.ja.md` and `README.ko.md` are shown in that language. Each file can be up to 64 KiB. Markdown only: embedded HTML is shown as text, and relative links and images point to this repository at that commit.
