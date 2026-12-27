# Action selection

Score allowed actions for allies, opponents or events. Give orders and replay the choices offline.

**When to use it**　Use this for NPCs, allies or event selection. A fixed sequence needs only a list. The game stores the returned state and checks actions again before execution.

![Eight reserves follow a required order in the capture example.](media/cover.webp)

*Eight reserves follow a required order in the capture example.*

## Install

```sh
hearthroom component add community/local-decision --dir my-game
hearthroom media manifest my-game
```

`assets/components/community/local-decision@1.0.0/dist/index.mjs`

Map the installed file to a short asset key in your manifest loader. Pass that key to url so a version change only needs one update.

## Minimal example

A preference can lose to a higher score. An allow list restricts the choices.

```js
export async function start({ manifest, url }) {
  const key = Object.keys(manifest.assets).find(k =>
    k.includes('/local-decision@') && k.endsWith('/dist/index.mjs'))
  const { pick } = await import(url(key))
  const actions = [
    { id: 'guard', legal: true, score: 5 },
    { id: 'aid', legal: true, score: 2 }
  ]
  const soft = pick(actions, { order: { prefer: { aid: 1 } } })
  const hard = pick(actions, { order: { allow: ['aid'] } })
  console.log(soft.id, hard.id) // guard aid
}
```

## API

| JS | Action selection |
|---|---|
| `pick(actions, options)` | Choose one eligible ID or null. Inspect trace with debug enabled. |
| `step(state, {tick, actors}, options)` | Rotate a roster by simulation tick. Save state. Send wake on an attack or order change. |
| `resolvePlan(previous, request, reply, now)` | Accept a complete, settled, unexpired strategy in both lists. Otherwise keep the previous legal strategy, then fallback, then null. |

```js
const { step } = await use('local-decision')
const actions = [{id:'aid', legal:true, score:4, estimate:{score:5, expiresAt:12}}]
const actors = [{id:'ally', actions, wake:true}]
const {state, choices} = step(null, {tick:10, actors}, {seed:'team', interval:4, batchSize:2})
```

## FAQ

**What if orders conflict?** Only legal actions in allow can win. An empty list means idle.

**How do I adjust difficulty?** Increase interval for slower reactions. Set mistake to {chance:0.1, top:3, gap:1} to occasionally choose a close alternative. Set margin to resist unnecessary switching. Reuse the same seed, ordered inputs and ticks for replay.

**Can I use a small model?** Keep scoreFn synchronous. Run a Worker or GPU ahead of time and attach estimate to each matching action. Discard old observations. At expiresAt the original score takes over. Local selection calls no model service. An optional general uses the existing platform context and can cost credits.
