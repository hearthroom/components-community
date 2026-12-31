# Governance

Hearthroom provides the platform. The components here are maintained by the community and their authors, who use them and know best what they need. So the community decides.

## Who decides what

**The community decides** which components are accepted, how they work, where they are heading, who maintains them, and the rules in this file and in [CONTRIBUTING.md](CONTRIBUTING.md). This includes the core components in this repository: `game-core`, the `engine-*` components and `multi-context-table`. What Hearthroom made is a first version. Anyone may improve it, take it over, or publish a different core or engine under a new name. Issue forms, labels, the pull request template and the documentation belong to the community too.

**Hearthroom keeps** only what running the platform needs:

- the publishing automation (`.github/workflows/` and `scripts/index-community.mjs`), its secrets, and `.github/CODEOWNERS`
- the catalog and the website
- removing something for a legal, licence or safety reason, with the reason given in public where possible

The [`official` source](https://github.com/hearthroom/components) holds stable copies of the five core components. It is synced from this repository and is not edited directly, so the versions here can be newer. To report a problem or change a core component, do it here.

## Roles

| Role | How you usually get there | What you do | GitHub access |
|---|---|---|---|
| **Contributor** | Open an issue or a pull request, or help in a discussion | Take part | None needed |
| **Component owner** | Write a component, or take one over | Decide on changes to that component | None needed |
| **Reviewer** | About 5 merged pull requests or 10 useful reviews within 2 months | Sort issues, review pull requests | Triage |
| **Community maintainer** | About 3 months as a reviewer, with 10 careful reviews | Approve and merge | Write |

The numbers are a guide, not a gate. The Hearthroom team invites the first reviewers and maintainers from the community.

**Every component is meant to have a named owner.** [OWNERS.md](OWNERS.md) is the list. Whoever adds a component adds their GitHub name there. To take over one that is looking for an owner, open a pull request that changes its line.

**Reviewers** give advice. GitHub counts an approval towards the one it requires only when it comes from someone with write access, so a community maintainer gives that one.

## Merging

- **Existing component:** the checks pass and the component's owner agrees. If the owner wrote the change, that agreement is already given.
- **New component:** a community maintainer checks the licence, safety, and that it installs and works as its README says.
- **Core components:** the same rules as any other component.

Existing cards are protected by versions, not by extra approval. A published version never changes, and a card keeps the version it installed until its author updates it. A change that breaks existing use gets a new major version.

A community maintainer gives the GitHub approval and merges. Nobody merges their own pull request; for a maintainer's own work, another maintainer does it.

**Conflict of interest:** if you have a personal or paid stake in someone else's change, say so and let another person decide.

## Becoming a community maintainer

1. A community maintainer nominates someone in a public issue, with links to their work.
2. Anyone has 7 days to raise objections, with reasons.
3. The current community maintainers decide, by a simple majority of those who respond.

**Account security:** reviewers and maintainers use two-factor authentication on GitHub.

## When people disagree

1. Discuss it in the issue or pull request, where others can follow.
2. If that does not settle it, the community maintainers vote. A simple majority of those who respond decides, and that decision is final.

## Stepping back

After 3 months without activity, another maintainer asks the person whether they want to continue. With no answer after 2 weeks, they become emeritus: thanked for their work, without access. To return, they only have to ask.

If a component's owner cannot be reached, a public issue gives 30 days' notice. After that, a volunteer may take the component over. The original author stays credited.

## Changing these rules

Open a pull request. It is merged when the community maintainers agree, by the same majority.
