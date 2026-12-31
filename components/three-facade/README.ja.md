# レイヤーで作る建物の正面

正面の絵から店を組み立てます。扉を開けたり、窓に明かりをともしたり、屋根だけを雪景色に替えたりできます。

**使いどころ**　通りから見た店先や室内のカウンターに向いています。入店の判定はカード側で行います。裏まで回る場合は立体モデルを使ってください。

![レイヤーで作る建物の正面](media/preview.webp)

*同じ原画から作った閉店中の店、明かりがともった店、雪の積もった店。*

## インストール

```sh
hearthroom component add community/three-facade --dir my-game
hearthroom media manifest my-game
```

`assets/components/community/three-facade@0.1.0/dist/index.mjs` → `facade`

素材一覧で入口に `facade`、画像に `wall`、`door`、`roof` というキーを付けます。素材を変更したら一覧を再生成してください。シーンの Three.js r187 と照明を使います。

## 最小構成の例

64 × 64 の壁の左から 24、上から 32 ピクセルの位置で、幅 16、高さ 32 の扉を切り出します。扉は別の画像にし、開口部は透明にします。下辺の中央が接地点で、16 ピクセルが 1 マスです。屋根は奥行き 2 マスで高さ 3 から 4 に上がります。`ctx` を受け取る非同期関数で作成し、戻り値を保存します。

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
| `createFacade(T, spec, textures)` | 原画上の左、上、右、下の座標を `rect` に指定して各面を配置します。 |
| `root · sockets[id]` | 建物をシーンに追加します。看板を壁の取付点に掛けられます。 |
| `apply({ open, lights, cut })` | 扉や雨戸の開閉、窓の明るさ、隠す手前の面を指定します。 |
| `hits · occluders` | 表示中の面を選べます。`blocked(eye, foot, head, wasCut)` で視界を確認します。 |
| `replaceLayer(id, texture) · dispose()` | 画像を 1 枚だけ交換します。終了時に建物を破棄しても元の画像は残ります。 |

毎回すべての状態を渡します。省略した扉や雨戸は閉じ、明かりは消え、隠した面は再び表示されます。同じ状態を何度渡しても結果は同じです。再構築後に一度渡し直してください。

## よくある質問

**窓だけを光らせるには？**
壁に `light: { id: "room", mask: "mask" }` を追加します。窓ガラスだけ白く塗った黒い画像を同じサイズで用意し、`lights: { room: 1 }` を渡します。

**扉の横でも反応するのはなぜ？**
透明部分も判定に含まれます。`hits` は入口だけに絞り、`raycaster.intersectObjects(shop.hits, false)` の先頭を使います。建物を替える前に入口と地図の立ち位置を照合してください。

**横から見ても大丈夫？**
まず正面から左右 10° 以内で試してください。面の間隔で見え方が変わります。裏側の絵はありません。前後を同じ高さにすると天板になります。曲面屋根の `rows` は AGENTS.md を参照してください。

**描画回数は？**
表示中の面ごとに 1 回、単色の箱を付けるとさらに 1 回です。例では扉を閉めると 3 回、開けると 2 回です。影は別に数えます。
