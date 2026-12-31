# 像素角色与行走动画

让像素角色在 3D 场景中行走，镜头跟随时轮廓依然清晰。

仅限 three.js，无需平台 API。场景、时钟、状态和渲染循环由卡片管理。

**什么时候用**　适合等格图集。骨骼动画用 AnimationMixer。自带角色网格和可选名牌，只有名牌需要 Canvas 2D。

![像素角色与行走动画](media/preview.webp)

*community/three-pixel-actor · 像素角色与行走动画*

## 安装

```sh
hearthroom component add community/three-pixel-actor --dir my-game
hearthroom media manifest my-game
```

`assets/components/community/three-pixel-actor@0.2.0/` → `use('three-pixel-actor')`

使用自己的 three.js r187 对象。将入口映射到素材清单短键，素材修改后重新运行 `hearthroom media manifest my-game`。

## 最小示例

[examples/only.mjs](examples/only.mjs) · [HD-2D](../../templates/hd2d/README.md)

```js
const use = name => import(url(`components/community/${name}@0.2.0/dist/index.mjs`))
const { createPixelActor } = await use('three-pixel-actor')
const actor = createPixelActor(THREE, { texture, frame: [16, 16], walk: [0, 1], sizing: 'world' })
scene.add(actor.mesh)
const size = new THREE.Vector2()
function update(position, dt) {
  camera.updateMatrixWorld()
  actor.update(position, camera, renderer.getDrawingBufferSize(size), dt)
}
```

## 接口

| 接口 | → |
|---|---|
| `createPixelActor(THREE, {texture, frame, walk?, fps?, height?, sizing?, label?})` | `{ mesh, caster, texture, labelTexture, setHeight, update, reset, dispose }` |
| `setHeight(height)` | `number > 0` |
| `update(position, camera, size, dt, depth?, frame?)` | `Vector3 / [x,y,z], Camera, Vector2 (px), Δs, DepthTexture, 0…N−1` |

`sizing: 'snap'（默认） | 'world' · 32×16 PNG → 2 × 16×16 · walk [0, 1] · dt = 1/60 · depth = null → WebGL`

## 常见问题

- 怎么走路？创建一次，每帧绘制前调用 update，传入脚底坐标和经过的秒数。图格从左上角起算。
- `'snap'` 与 `'world'` 怎么选？默认 `'snap'` 锁定整数像素倍数，镜头距离固定、重视像素锐利边缘时用它；需要平滑缩放镜头、对齐 3D 物件高度或切换画质比例时再改用 `sizing: 'world'`（像素不再是整数倍，拉远时可能不够锐利）。改身高直接调用 `setHeight(h)`，不必重建。
- 素材在哪？在源码仓执行 npm ci，再到空白素材目录用 Node 24 运行生成器。 [fixture.mjs](../../templates/hd2d/fixture.mjs)
- 要传深度图吗？在场景内可以省略。分层绘制时传入同帧、同相机、同尺寸的原始深度图。退出时调用 actor.dispose()，原图集仍可用。
