# ドット絵の歩行アニメ

3D 空間を移動すると歩行アニメが再生され、カメラが追っても輪郭がくっきり見えます。

three.js 専用です。プラットフォーム API は不要です。シーン、時間、状態、描画ループはカードが管理します。

**使いどころ**　等間隔のコマに対応します。骨格には AnimationMixer を使います。キャラクターのメッシュを返し、名前を表示する場合だけ Canvas 2D が必要です。

![ドット絵の歩行アニメ](media/preview.webp)

*community/three-pixel-actor · ドット絵の歩行アニメ*

## インストール

```sh
hearthroom component add community/three-pixel-actor --dir my-game
hearthroom media manifest my-game
```

`assets/components/community/three-pixel-actor@0.2.0/` → `use('three-pixel-actor')`

three.js r187 のオブジェクトを渡します。入口に素材一覧の短いキーを割り当て、素材の変更後は次を再実行してください `hearthroom media manifest my-game`。

## 最小の例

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

## API

| API | → |
|---|---|
| `createPixelActor(THREE, {texture, frame, walk?, fps?, height?, sizing?, label?})` | `{ mesh, caster, texture, labelTexture, setHeight, update, reset, dispose }` |
| `setHeight(height)` | `number > 0` |
| `update(position, camera, size, dt, depth?, frame?)` | `Vector3 / [x,y,z], Camera, Vector2 (px), Δs, DepthTexture, 0…N−1` |

`sizing: 'snap'（既定） | 'world' · 32×16 PNG → 2 × 16×16 · walk [0, 1] · dt = 1/60 · depth = null → WebGL`

## よくある質問

- 歩かせるには？ 作成は一度だけです。描画前に update に足元の位置と経過秒数を渡します。左上が最初のコマです。
- `'snap'` と `'world'` はどちらを選ぶ？ 既定の `'snap'` は整数ピクセル倍率に揃えるため、カメラ距離が一定でドットの輪郭をくっきり保ちたいときに向きます。ズームや画質倍率の変化でも 3D の高さに滑らかに合わせたいときは `sizing: 'world'` を使ってください（整数倍にならないため、カメラを引くと輪郭が甘く見えることがあります）。高さ変更は作り直さず `setHeight(h)` を呼びます。
- 素材は？ ソースで npm ci を実行後、空の素材フォルダーで Node 24 を使って生成します。 [fixture.mjs](../../templates/hd2d/fixture.mjs)
- 深度は必要ですか？ シーン内なら不要です。別描画なら同じフレーム、カメラ、解像度の元の深度を渡します。actor.dispose() 後も元画像は使えます。
