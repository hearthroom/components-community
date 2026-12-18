# インタラクティブ地域マップ

このコンポーネント（`community/map-render`）は、国・州・地区・部屋などのエリア分けされた地図を `<canvas>` に描画します。プレイヤーはドラッグ移動、ピンチやホイールでの拡大縮小、タップ選択ができ、PC ではホバープレビューにも対応します。各エリアの形状や意味、色はカード側で決め、カメラ操作、タッチ・マウス入力、当たり判定、ページを固まらせないフレーム分割描画はこのコンポーネントが担当します。

必要に応じて検証済みの手描き背景（拡大すると高精細タイルや川・湖を読み込み）を敷いたり、同じ陣営の複数エリアを 1 つの外枠にまとめたり、重ならないラベル位置を計算したりできます。

**使いどころ**：戦略、領土争い、旅、エリア探索など、多くの地域をスマホでも快適に操作させたいカードに向いています。タイルグリッドやスプライトのゲームは `official/engine-phaser` か `official/engine-three` を使い、静止画 1 枚だけなら通常の `<img>` のほうが簡単です。

![community/map-render で描画した勢力色分け・選択枠・地域ラベル付きのインタラクティブ地域マップ](media/preview.webp)

*`community/map-render` で描画した勢力色分け・選択枠・地域ラベル付きのインタラクティブ地域マップ*

## インストール

```sh
hearthroom component add community/map-render --dir my-game
hearthroom media manifest my-game
```

`official/game-core` への依存はなく、単体でも他の状態管理と組み合わせても使えます。2 行目の実行後、素材マニフェストで `dist/index.mjs` に短いキー名（例：`map-render`）を付けておくと読み込みやすくなります。

## 最小サンプル

```js
const { createMap, regionLayer, createLOD } = await import(url('map-render'));

// 地域データは ensureResource() で検証付き読み込みも可能
const data = await (await fetch(url('regions'))).json();
// data = { viewBox: [0, 0, 1000, 600], regions: [{ id: 'north', path: 'M0,0L500,0L500,300L0,300Z' }, ...] }

const owner = { north: 'red' };                       // カードの状態（例：game-core）
const colours = { red: '#c0392b', blue: '#2e86c1' };

const map = createMap({
  canvas: document.querySelector('#map'),
  data,
  lod: createLOD([{ enter: 2, leave: 1.6 }]),
  layers: [regionLayer({ fill: (r) => colours[owner[r.id]] ?? null, stroke: '#333' })],
  onPick: (ids) => { if (ids[0]) showRegionPanel(ids[0]); },
});
// 更新時：owner.north = 'blue'; map.render();   終了時：map.destroy();
```

## API

### `createMap(options)`

キャンバスマップを生成し、ポインター／ホイール入力を登録してフレーム分割でジオメトリを構築します。`canvas`、`data.viewBox`、`data.regions` が欠けると `TypeError` を投げます。

| パラメータ | 必須 | 既定値 | 説明 |
|---|---|---|---|
| `canvas` | はい | — | 描画先の `<canvas>`。CSS サイズを自動計測します |
| `data` | はい | — | `{ viewBox: [x,y,w,h], regions: [{ id, path, label? }], reference?, adjacency? }`。`adjacency` は `boundaries` 有効時のみ必要 |
| `assetUrl` | いいえ | — | `(key, purpose) => string`。`artwork` を使う場合は必須（未指定だと `artwork` は無視） |
| `artwork` | いいえ | `null` | 手描き背景設定 `{ descriptor: { key, sha256 }, layout: { bases, scales }, limits?, water? }` |
| `layers` | いいえ | `['artwork', 'water']` | 描画順。`'artwork'`、`'water'`、または `{ draw(view) }` を並べます。`draw` が `false` を返すと次フレームに継続 |
| `background` | いいえ | `'#e7e2d6'` | キャンバスの背景色 |
| `insets` | いいえ | すべて `0` | `() => { top, right, bottom, left }`。カード UI で隠れる余白（CSS px） |
| `lod` | いいえ | レベル `0` | `(zoom, previous) => level`。`createLOD()` の戻り値を渡します |
| `zoomRange` | いいえ | `[0.5, 30]` | 全体表示を基準とした最小・最大ズーム倍率 |
| `fitPadding` | いいえ | `1.35` | `fit()` 時の余白係数 |
| `initialView` | いいえ | `'all'` | 初期表示。`'all'` または地域 ID 配列 |
| `maxDpr` | いいえ | `2` | デバイスピクセル比の上限 |
| `maxPixels` | いいえ | 背景あり 180 万／なし無制限 | キャンバス画素数の上限 |
| `boundaries` | いいえ | `false` | `true` にするとグループ外枠インデックスを `view.boundaries` に用意 |
| `onPick` | いいえ | — | `(ids, { x, y }) => void`。タップ選択時に発火 |
| `onHover` | いいえ | — | `(ids, { x, y } \| null) => void`。マウスで 300 ms 静止時に発火、離脱時は `([], null)` |

### 戻り値とレイヤーの `view`

| メンバー | 説明 |
|---|---|
| `setCamera(c)`、`getCamera()` | カメラ位置と倍率の設定・取得 |
| `fit(target)` | `'all'` または指定 ID 群に視点を合わせます（手動呼び出し後は自動フィットを停止） |
| `zoom(factor, x?, y?)` | ズーム操作。`factor < 1` で拡大 |
| `resize(size?)` | キャンバスサイズを再計測または指定 |
| `pick(x, y)` | 指定座標でヒットした ID 配列を返します |
| `render()` | 再描画を予約します |
| `getState()` | カメラ、サイズ、DPR、LOD、構築完了状態、背景ステータスを取得 |
| `destroy()` | リスナー解除とリソース解放 |

カスタムレイヤー `draw(view)` に渡る `view` は `ctx`、`camera`、`scale`、`dpr`、`width`、`height`、`viewport`、`lod`、`frame`、`artwork`（背景描画済みか）、`regions`、`paths`、`boxes`、`boundaries`、`visible(id)`、`toScreen([x, y])`、`world()`、`screen()`、`clipBounds()`、および `hit(id, x, y)`（半径 22 CSS px のタップ点を登録。地域判定より優先）を持ちます。

### 補助関数と既定定数

| エクスポート | 説明 |
|---|---|
| `regionLayer(options)` | 地域の塗り・枠線レイヤーを作成。`fill(region, view)` は色か `null`（スキップ）を返します。背景上は既定で `multiply`（透過 `0.64`）、不透明にするには `blend: null` |
| `createLOD(steps)` | 昇順の `{ enter, leave }` しきい値からヒステリシス付き LOD 関数を作成 |
| `createLabelLayout(options)` | グループ名の配置（領域内、または最大 33 px の引き出し線）を計算。描画自体はカード側で行います |
| `createTextMeasure(ctx, font)` | 文字サイズ計測をキャッシュ。`(text, size)` を返すため、`place()` へは `(s) => m(name, s)` で渡します |
| `createBoundaries(options)` | 同じグループ内の隣接境界を除き、1 本の外枠パスを生成 |
| `ensureResource(identity, options)`、`sameResource(a, b)` | 素材キーから地域 JSON を取得・検証（ID と SHA-256 確認、上限 1 MiB、同時呼び出しは共有） |
| `createCoordinateTransform(metadata, { proj })` | 注入した投影エンジンで緯度経度と地図座標を相互変換 |
| `ringsOf`、`pointInRing`、`regionContains`、`crossesBox` | ポリゴンと線分のジオメトリ補助関数 |
| `DEFAULT_WATER_STYLE`、`DEFAULT_LIMITS`、`DEFAULT_LABEL_THRESHOLD` | 水系スタイル、背景メモリ上限、ラベルしきい値の既定定数 |

## よくある質問

**地域のパスに曲線（ベジェ曲線や円弧）は使えますか？**
使えません。`path` 文字列は絶対座標の `M`・`L` 直線と `Z` 閉じ（カンマ区切り `x,y`）のみ解析します。曲線は描画されても当たり判定・ラベル・外枠がずれてしまいます。

**開いた直後に地図が真っ白なのはなぜですか？**
画面を固まらせないため、ジオメトリ構築と描画は約 6 ms ずつ分割実行されます。全地域のインデックス化とフォント読み込みが終わり、キャンバスサイズが 0 より大きくなるまでは白紙になります。

**手描き背景の読み込みに失敗しても地図は動きますか？**
はい。ハッシュ不一致、サイズ超過、通信エラーが起きても例外は投げず、`getState().artwork.status` が `'unavailable'` になるだけで、ベクター地域はそのまま描画されます。

**背景とタイルのメモリ上限はどれくらいですか？**
既定では保持タイル最大 6 枚（コア 512 px＋余白 2 px）、マニフェスト上限 96 KiB、初回読み込み上限 1.5 MB、1 タイルセット上限 1 MB、キャンバス最大 180 万画素（超過時は DPR を自動低下）です。タイルはカメラが 90 ms 静止してから 1 枚ずつ取得します。

**ダブルタップ拡大のときに `onPick` も呼ばれるのはなぜですか？**
300 ms 以内のダブルタップで拡大しますが、1 回目のタップ時点で `onPick` が発火します。また、`view.hit()` で登録したマーカー判定は毎フレーム消えるため、描画のたびに再登録してください。
