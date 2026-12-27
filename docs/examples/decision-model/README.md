[English](README.md) · [繁體中文](README.zh-Hant.md) · [简体中文](README.zh-Hans.md) · [日本語](README.ja.md) · [한국어](README.ko.md)

# Teach a partner whom to rescue first with six examples

Change the examples and your partner picks a different person from the same group. This two-feature linear model trains and runs locally without spending platform credits. Use it when you can list the candidates and want to teach a preference by example. If distance is all that matters, a rule is simpler.

## Try both policies on your computer

Copy this directory and run the commands inside it with Node.js 22 or later. No packages are required. These shell commands use standard input and output. Write each result to a new file to keep the training examples intact.

```sh
node train.mjs near.json > near-weights.json
node check.mjs < near-weights.json
# model near

node train.mjs urgent.json > urgent-weights.json
node check.mjs < urgent-weights.json
# model urgent

echo '{}' | node check.mjs
# rules near
```

[check.mjs](check.mjs) always presents the same three people. One is two tiles away with danger 0.1. Another is eight tiles away with danger 0.9. The closest person is in the most danger, but the route is blocked. Only the first two can be ranked. In the last run the file is invalid, so the nearest eligible person wins.

## Train on your own examples

Copy [near.json](near.json). Each row gives distance in tiles (0–10), danger (0–1) and whether you would give this person priority (1 or 0). For example, `[2, 0.9, 1]`. Include both labels. Try holding distance constant while varying danger, as in [urgent.json](urgent.json). Run the training and check commands again with your new filenames.

[train.mjs](train.mjs) divides distance by 10 and finds the mean point for each label. For each candidate, subtract the squared distance to the priority center from the squared distance to the other center. The largest difference wins. This expands to `w[0] × distance / 10 + w[1] × danger + bias`. Training fails if the centers coincide. A linear model cannot learn a preference such as “choose only when exactly one of two conditions holds.” Compare it with your rule on situations you left out of training.

## Use it in a game

Add only [policy.mjs](policy.mjs) and the chosen weights JSON to your card assets. Keep training data and Node scripts on your computer. Treat downloadable weights as public. After adding or replacing assets, run `hearthroom media manifest my-game` from outside the card directory, replacing my-game with its path. Look up the keys in your manifest.

At the start of a round, supply a synchronous asset URL resolver `url(key)`. With game-core you can pass `key => game.assets.url(key)`. Use the manifest keys for the module and weights as `policyKey` and `weightsKey` respectively. The optional `signal` lets you cancel loading with AbortController when leaving.

```js
export async function prepare(url, policyKey, weightsKey, signal) {
  const { loadPolicy } = await import(url(policyKey))
  return loadPolicy(() => url(weightsKey), { signal })
}
```

```js
const policy = await prepare(url, policyKey, weightsKey, signal)
const next = policy.choose([
  { id: 'near',   legal: true, distance: 2, danger: 0.1 },
  { id: 'urgent', legal: true, distance: 8, danger: 0.9 }
])
```

- Load once per round. `policy.source` is `model` or `rules`. Give each candidate a stable, unique, nonempty string ID and set legal according to the game rules. Only candidates with legal strictly equal to true and features in range qualify. Ties go to the first candidate. An empty selection returns null. Discard results after leaving or starting a new game. Recheck legality before acting.
- The loader checks version, feature order, numbers and dimensions. It compares scores on three known inputs against the squared distance differences computed during training. This catches format and scoring errors. It cannot establish provenance or tell you if the game is fun.
- This example limits weights to 4 KiB and defaults to a one-second fetch timeout. Missing weights, failed or cancelled requests, timeouts and score mismatches all fall back to the nearest eligible target. The module itself must load. If features or units change, update training, loading and verification together and bump the version.
