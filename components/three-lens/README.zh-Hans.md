# 景深与光晕

模糊远景，或让亮处泛光。可以单独绘制角色，保持轮廓清晰。

仅限 three.js，无需平台 API。场景、时钟、状态和渲染循环由卡片管理。

**什么时候用**　适合 WebGL 后期处理，自带全屏合成面。光晕只读线性色图。景深还需要同帧、同尺寸、同一透视相机的深度图。

![景深与光晕](media/preview.webp)

*community/three-lens · 景深与光晕*

## 安装

```sh
hearthroom component add community/three-lens --dir my-game
hearthroom media manifest my-game
```

`assets/components/community/three-lens@0.1.0/` → `use('three-lens')`

使用自己的 three.js r187 对象。将入口映射到素材清单短键，素材修改后重新运行 `hearthroom media manifest my-game`。

## 最小示例

[examples/only.mjs](examples/only.mjs) · [HD-2D](../../templates/hd2d/README.md)

```js
const use = name => import(url(`components/community/${name}@0.1.0/dist/index.mjs`))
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
| `render(renderer, {color, camera, depth?, focus?, bloom?, downsample?})` | `Texture, Camera, DepthTexture, distance > 0, intensity ≥ 0, integer ≥ 1` |

`focus = null → bloom only · bloom = 0 → focus only · downsample = 2 / 4`

## 常见问题

- target 从哪来？把场景绘制一次到带 DepthTexture 的 WebGLRenderTarget，切回输出目标后调用 draw()。
- 素材在哪？在源码仓执行 npm ci，再到空白素材目录用 Node 24 运行生成器。 [fixture.mjs](../../templates/hd2d/fixture.mjs)
- 只要光晕？将 bloom 设为 1，省略 focus 和 depth。退出时分别释放 lens 和自己的渲染目标。
