# 景深与光晕

模糊远景，或让亮处泛光。可以单独绘制角色，保持轮廓清晰。

仅限 three.js，无需平台 API。场景、时钟、状态和渲染循环由卡片管理。

**什么时候用**　适合 WebGL 后期处理，自带全屏合成面。光晕只读线性色图。景深还需要同帧、同尺寸、同一透视相机的深度图；移轴模式无需深度图。

![景深与光晕](media/preview.webp)

*community/three-lens · 景深与光晕*

## 安装

```sh
hearthroom component add community/three-lens --dir my-game
hearthroom media manifest my-game
```

`assets/components/community/three-lens@0.2.0/` → `use('three-lens')`

使用自己的 three.js r187 对象。将入口映射到素材清单短键，素材修改后重新运行 `hearthroom media manifest my-game`。

## 最小示例

[examples/only.mjs](examples/only.mjs) · [HD-2D](../../templates/hd2d/README.md)

```js
const use = name => import(url(`components/community/${name}@0.2.0/dist/index.mjs`))
const { createLens } = await use('three-lens')
const screen = new THREE.Scene()
const lens = createLens(THREE)
screen.add(lens.mesh)
function draw(target, focus) {
  lens.setSize(target.width, target.height)
  lens.render(renderer, { camera, focus, color: target.texture, depth: target.depthTexture })
  renderer.render(screen, camera)
}
```

## 接口

| 接口 | → |
|---|---|
| `createLens(THREE)` | `{ mesh, setSize, render, releaseGPU, dispose }` |
| `setSize(width, height)` | `px × px` |
| `render(renderer, {color, camera, depth?, focus?, nearBand?, farBand?, tilt?, safeZone?, bloom?, downsample?})` | `Texture, Camera, DepthTexture, distance > 0, [nearEnd, nearStart], [farStart, farEnd], {center, band}, {uv, radius}, intensity ≥ 0, integer ≥ 1` |

`focus = null → 仅光晕 · nearBand / farBand → 前后景深带 · tilt → 移轴（免深度图） · safeZone → 焦点保护圈 · downsample = 2 / 4`

## 常见问题

- target 从哪来？把场景绘制一次到带 DepthTexture 的 WebGLRenderTarget，切回输出目标后调用 draw()。
- 怎么用 nearBand、farBand、tilt 与 safeZone？都不传与 0.1.0 完全相同；传 `nearBand`／`farBand` 可分别控制近景和远景模糊区间，传 `tilt: { center, band: [inner, outer] }` 可免深度图做出移轴景深，传 `safeZone: { uv: [u, v], radius: [rx, ry] }` 可在单通道内保持焦点主体清晰。
- 上下怎么算？`tilt.center` 和 `tilt.band` 是画面高度的比例，从上方算起，0.2 靠近上边缘。`safeZone` 用 UV 坐标，`v` 从下方算起，0.2 靠近下边缘。设置了 `tilt` 时，`focus`、`nearBand`、`farBand` 会被忽略。`safeZone` 只保持清晰，光晕照样会叠上去。
- 素材在哪？在源码仓执行 npm ci，再到空白素材目录用 Node 24 运行生成器。 [fixture.mjs](../../templates/hd2d/fixture.mjs)
- 只要光晕？将 bloom 设为 1，省略 focus、景深带、tilt 和 depth。退出时分别释放 lens 和自己的渲染目标。
