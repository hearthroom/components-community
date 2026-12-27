# Capture three points locally

Serve the repository root on loopback with `python3 -m http.server 8093 --bind 127.0.0.1` and open [the example](http://127.0.0.1:8093/templates/capture-points/). The page runs offline after loading. It calls no model.

Each point scores for the larger group inside the zone. Circles are allies and squares are opponents. Select C with 優先支援 to add two points to C for the eight reserves. Switch to 只准支援 to restrict their orders to C. The counts at the edges are arrivals. Targets below the map include actors still traveling. Pausing stops automatic ticks. Pressing an order advances one decision step. The first batch can leave two reserves idle until the next step.

## Optional strategy context

When adapting simulation.mjs to a card, load step and resolvePlan from the installed component. Declare a context named `general` with an input object containing `options` (array of allowed strings) and `summary` (string). Ask for exactly one available identifier. The context receives only the allowed point names and aggregate counts. Do not pass private card configuration or player messages.

```js
const sim = game()
const ask = general(sim, sdk)
// Bind once to an authorized strategy event. Keep advancing the game separately.
requestStrategyButton.onclick = () => { void ask() }
```

This uses the card's existing context, permissions and billing. A local deadline never proves cancellation. No automatic retries. The game checks the request and the current list on the next step. Player orders supersede outstanding advice. Save the applied ID and tick for replay. Keep this example single-player.
