# Harbor template

A minimal game for the game core: sail a boat on a 6×6 grid, pick up crates,
sell them at the dock and reach 10 coins before the fuel runs out.

- Commands: start (system), move and dock (player), weather (model or system).
- The forecast step asks the harbormaster context to call the weather tool.
  Copy templates/contexts/harbormaster.json and its preset into the card's
  contexts/ folder and the tool in templates/tools.json into card.json tools.
  The tool schema is the weather command schema, so the core validates the
  model's call like any other command.
- When the model gives no valid call, the step falls back to a rule that
  rotates the weather by coins, so the game never waits on the model.
- For a scene, use dist/templates/harbor.mjs from official/engine-phaser or
  official/engine-three. It includes this definition.
- Local preview: run `hearthroom game preview <card-dir>` to render the full-page
  game locally with a synthetic SDK (zero credits, mock AI weather reply), capture
  phone (`390x844`) and desktop (`1440x900`) screenshots, and list console errors
  (add `--serve` for an interactive local URL).
