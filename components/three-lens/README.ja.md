# 被写界深度と光のにじみ

遠景をぼかしたり、明るい部分をにじませたりできます。キャラクターは別に描けます。

three.js 専用です。プラットフォーム API は不要です。シーン、時間、状態、描画ループはカードが管理します。

**使いどころ**　WebGL の後処理用に全画面メッシュを返します。光のにじみにはリニア色、ぼかしには同じフレーム、解像度、透視カメラの深度も必要です。

![被写界深度と光のにじみ](media/preview.webp)

*community/three-lens · 被写界深度と光のにじみ*

## インストール

```sh
hearthroom component add community/three-lens --dir my-game
hearthroom media manifest my-game
```

`assets/components/community/three-lens@0.1.0/` → `use('three-lens')`

three.js r187 のオブジェクトを渡します。入口に素材一覧の短いキーを割り当て、素材の変更後は次を再実行してください `hearthroom media manifest my-game`。

## 最小の例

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

## API

| API | → |
|---|---|
| `createLens(THREE)` | `{ mesh, setSize, render, releaseGPU, dispose }` |
| `setSize(width, height)` | `px × px` |
| `render(renderer, {color, camera, depth?, focus?, bloom?, downsample?})` | `Texture, Camera, DepthTexture, distance > 0, intensity ≥ 0, integer ≥ 1` |

`focus = null → bloom only · bloom = 0 → focus only · downsample = 2 / 4`

## よくある質問

- target の作り方は？ DepthTexture 付きの WebGLRenderTarget にシーンを一度描き、出力先を戻してから draw() を呼びます。
- 素材は？ ソースで npm ci を実行後、空の素材フォルダーで Node 24 を使って生成します。 [fixture.mjs](../../templates/hd2d/fixture.mjs)
- 光のにじみだけ出すには？ bloom を 1 にして focus と depth を省きます。終了時は lens と描画先を別々に解放します。
