# HD-2D with three.js

Copy [main.mjs](main.mjs) to the card's `assets/game/main.mjs`. The example uses the same `start({ sdk, manifest })` hook as the local game preview. Your copy stays yours to edit. Library updates do not rewrite it. Keep the card's manifest injection and game launch rule. Install one version of each dependency into the card from the matching source.

```sh
hearthroom component add community/engine-three --dir my-game
hearthroom component add community/three-assets --dir my-game
hearthroom component add community/three-pixel-actor --dir my-game
hearthroom component add community/three-lens --dir my-game
```

With Node 24 and the source checkout's dependencies installed via `npm ci`, run [fixture.mjs](fixture.mjs) from an empty `my-game/assets/art/` directory. It writes `scene.glb`, `red.png` and `blue.png`. Return to the parent of `my-game` and regenerate the manifest after each asset or script change.

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

The card uses the stage and the adapter's existing clock. It has one game-core instance through engine-three. The three libraries below only need the same three.js namespace. Each has a standalone example.

| Entry | Runs in | Required inputs beyond three.js | Visual output |
|---|---|---|---|
| loadModel | three.js | GLB URL, active renderer, cancellation and decoder URLs | None. Returns an object tree |
| loadKTX2 | three.js | KTX2 URL, supported renderer, cancellation and decoder URLs | None. Returns a texture |
| createPixelActor | three.js | Grid sheet, pose and camera. Optional labels use Canvas 2D | Actor mesh |
| createLens | three.js | WebGL color target. Focus needs perspective depth | Screen mesh |

None requires a platform API or opens a stage. The card handles that part.

| To change | Keep or copy |
|---|---|
| Models | [three-assets](../../components/three-assets/examples/only.mjs) returns a model root. The card adds it to the world. Swap in your own Object3D and remove the loader if you already have one. |
| Walking animation | [three-pixel-actor](../../components/three-pixel-actor/examples/only.mjs) returns a mesh. Supply the sheet and update the feet in world space. Omit depth when the actor lives in your own world. |
| Focus and bloom | [three-lens](../../components/three-lens/examples/only.mjs) takes the world's linear color and original depth. It outputs a screen mesh. Sprites and labels sample the same depth and stay outside the blur. |
| Camera and effects | Edit `pose`, remove `camera` to follow the first actor, or replace the example's water and dust in `ambient`. These are card choices. |

Keep the returned handle from `await start({ sdk, manifest })`. Call `handle.setQuality('high' | 'medium' | 'low')` to switch detail. Low keeps a sharp image and skips blur, bloom, particles, fog and shadows. `handle.setLens(false)` moves the world back to the adapter's scene on the next update. `handle.setLens(true)` restores the offscreen pass. The adapter always draws the final scene once. To omit the package entirely, remove its import in start and the createLens option. Call `handle.dispose()` when leaving. Stage closure also aborts pending loads.
