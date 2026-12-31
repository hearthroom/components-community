# Layered building fronts

One export, `createFacade(T, spec, textures)`. Use the same Three.js r187 namespace as the scene. Pass a record of loaded, uncompressed, upright 2D textures, keyed by the names in the spec. No loader, game loop, event, SDK call, map mutation or persistent state.

```js
const { createFacade } = await import(ctx.url('facade'))
const wall = await ctx.texture('wall')
if (ctx.active()) {
  const house = createFacade(ctx.THREE, {
    canvas: [64,64], anchor: [32,64], p: 16,
    layers: [{id:'front', map:'wall'}],
    sockets: [{id:'entry', at:[32,64]}]
  }, {wall})
  ctx.scene.add(house.root)
  house.apply({})
  // Keep house for updates. Call house.dispose() on teardown.
}
```

See [the shop example](examples/only.mjs) for cutaway, mask and door wiring.

```ts
type Pair = [number, number]
type XYZ = [number, number, number]
type Rect = [number, number, number, number]
type Slope = {depth:number} & ({front:number, back:number} | {rows:XYZ[]})
type Face = {id:string, parent?:string, z?:number, rect?:Rect, slope?:Slope}
type Layer = Face & {
  map:string, uv?:Rect, hit?:string, cut?:string, closed?:string, opened?:string,
  light?:{id:string, mask:string, color?:number, intensity?:number},
  configure?:(material:THREE.MeshLambertMaterial)=>void
}
type Spec = {
  canvas:Pair, anchor:Pair, p:number|Pair, at?:XYZ, layers:Layer[],
  body?:{size:XYZ, center:XYZ, color:number},
  sockets?:{id:string, at:Pair, parent?:string, z?:number, facing?:XYZ}[],
  hits?:Face[]
}
type Flags = Record<string, boolean>
type Snapshot = {open?:Flags, lights?:Record<string, number|boolean>, cut?:Flags}
type Facade = {
  root:THREE.Group, sockets:Record<string,THREE.Group>, hits:THREE.Mesh[],
  occluders:{id:string, blocked:(eye:THREE.Vector3, foot:THREE.Vector3,
    head:THREE.Vector3, wasCut?:boolean, margin?:number)=>boolean}[],
  apply(snapshot:Snapshot):void, replaceLayer(id:string, texture:THREE.Texture):void,
  dispose():void
}
```

- One tile is one world unit. +X right, +Y up, +Z toward the camera. With anchor [ox,oy], pixel boundary [u,v] maps to [(u-ox)/px,(oy-v)/py,z]. p is pixels per tile on both axes or [px,py]. at positions the root under an identity parent. Put parents before children. Their z offsets add. A socket's position is local and its +Z follows facing. Attach card-owned props to the socket. Read world points with getWorldPosition after updating transforms.
- Rect is [left,top,right,bottom] on the original canvas, default full. The whole image fills this rect. To sample an atlas give uv in the same order, normalized to 0…1 from top left. Cut a transparent hole in the wall behind a door. A solid body is optional and has no doorway. Keep it behind the opening or omit it for a walk-through interior.
- Slope uses the rect's horizontal span. The bottom of the texture is at z, the top at z-depth. Heights are local world units from the anchor. Equal heights make a counter. Negative depth makes the other roof face. For a shaped slope supply rows instead of front/back, each [fraction, halfWidth, height] from 0 to 1 in strictly increasing order, width and height in world units. The first and last row are required.
- Use alpha cutouts, not blended transparency. Each light uses one co-registered white-on-black or white-on-transparent mask (red × alpha). Power is the initial intensity (default 1) times the current nonnegative level. configure can install a prior onBeforeCompile and matching cache key. Keep the Lambert map UV and emissivemap_fragment include. The light hook runs after yours.
- Apply a full snapshot before drawing. Missing keys close doors, switch lights off and restore cut groups. A closed layer shows when the corresponding open flag is false, an opened layer when true. Cut hides a subtree from color, depth, shadow and hits. Refresh cached shadow maps when changing visibility. No point lights are created.
- Update world matrices before testing camera-to-foot and camera-to-head segments. blocked is a read-only test of the declared cut faces, including a group already cut. Pass the prior cut flag to expand the exit edge by margin (default 0.05 world units). Use a tight rect for each solid face. No texture alpha sampling in CPU tests. The card chooses when to cut.
- For picking use raycaster.intersectObjects(house.hits, false), nearest first, and read object.name. The live array contains only active proxies. Give a layer hit only if its entire surface is solid. For gaps, supply separate hits around the hole and an independent door target. Combine with other scene hits by distance. Reachability and entry belong to the map.
- Replace a color image in place with replaceLayer. For a layout or mask change, build the next facade off scene and validate its sockets and map height first. On failure keep the old root. Cancel stale loads in the card. Reapply state on rebuild. Missing textures throw TypeError, invalid geometry and unknown layer IDs throw RangeError. Call dispose once on exit or on a stale result. It detaches the root and frees owned geometry, materials and texture copies. Source textures and attached props remain the caller's responsibility.
