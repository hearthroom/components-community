# Layered building fronts

Build a shopfront from a drawing. Open the door, light the windows or swap just the roof.

**When to use it**　Use a street view or a shop counter. Your card decides when the player can enter. Use a complete model for a walk around the back.

![Layered building fronts](media/preview.webp)

*One drawing, three shops. Closed, open with lights on, and a snow-covered roof.*

## Install

```sh
hearthroom component add community/three-facade --dir my-game
hearthroom media manifest my-game
```

`assets/components/community/three-facade@0.1.0/dist/index.mjs` → `facade`

Map the entry to `facade` in the asset manifest. Name the images `wall`, `door` and `roof`. Regenerate the manifest after asset changes. Use the scene’s Three.js r187 and lights.

## Minimal example

Start with a 64 × 64 wall. Cut out a 16 × 32 door starting 24 pixels from the left and 32 from the top. Save the door separately and leave its opening transparent. The bottom center rests on the ground, with 16 pixels per tile. The roof rises from 3 to 4 tiles over a depth of 2. Run this in an async scene setup function with `ctx` and keep the returned shop.

```js
async function makeShop(ctx) {
  const { createFacade } = await import(ctx.url('facade'))
  const [wall, door, roof] = await Promise.all(
    ['wall', 'door', 'roof'].map(key => ctx.texture(key))
  )
  if (!ctx.active()) return
  const shop = createFacade(ctx.THREE, {
    canvas: [64, 64], anchor: [32, 64], p: 16,
    layers: [
      { id: 'wall', map: 'wall' },
      { id: 'door', map: 'door', rect: [24, 32, 40, 64],
        z: .02, closed: 'entry', hit: 'leaf' },
      { id: 'roof', map: 'roof', z: .2, hit: 'roof', cut: 'roof',
        slope: { front: 3, back: 4, depth: 2 } }
    ],
    sockets: [{ id: 'entry', at: [32, 64] }],
    hits: [{ id: 'entry', rect: [24, 32, 40, 64] }]
  }, { wall, door, roof })
  ctx.scene.add(shop.root)
  shop.apply({ open: { entry: true } })
  return shop
}
```

[examples/only.mjs](examples/only.mjs) · [AGENTS.md](AGENTS.md)

## API

| API | → |
|---|---|
| `createFacade(T, spec, textures)` | Stand the images up. Give each crop its left, top, right and bottom edges on the original drawing in `rect`. |
| `root · sockets[id]` | Add the whole building to the scene. Hang a sign from a wall socket. |
| `apply({ open, lights, cut })` | Set doors and shutters, window brightness and cutaway groups. |
| `hits · occluders` | Pick active faces. Check sight with `blocked(eye, foot, head, wasCut)`. |
| `replaceLayer(id, texture) · dispose()` | Swap one image. Dispose on exit. The original textures stay usable. |

Send the entire state each time. Omitted doors and shutters close, lights go to zero and cutaways return. Repeating a snapshot gives the same result. Reapply once after rebuilding.

## FAQ

**How do I light just the panes?**
Give the wall `light: { id: "room", mask: "mask" }`. Add a matching mask texture with white panes on black. Send `lights: { room: 1 }`. Keep the bars black.

**Why does a tap beside the door register?**
Mark just the opening in `hits`. Take the closest result from `raycaster.intersectObjects(shop.hits, false)`. Transparent pixels still count inside hit faces. When swapping a building, check the new threshold socket against the map before detaching the old root.

**How far can I turn the camera?**
Start within 10° either side of straight ahead. Layer spacing affects the illusion. There is no painted back. For a counter, give the slope equal heights. Only shaped roofs need `rows` (see AGENTS.md).

**How many draw calls?**
One per visible layer plus one for an optional solid body. This example takes three calls with the door shut and two with it open, excluding shadows.
