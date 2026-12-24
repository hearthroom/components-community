# インタラクティブ地図

`<canvas>` に地図を描きます。プレイヤーはドラッグ、拡大縮小、地域の選択ができます。各地域の形と色は自分で指定します。細かい地形を見せたい場合は、下に自作の下地画像を敷くこともできます。

地図データは付属せず、地名も自動では書き込みませんが、地名をどこに置くといちばん見やすいかを計算する関数があります。

**使いどころ**：勢力図、町の地図、ステージ選択マップのように、地域をタップして選ぶ画面に向いています。固定のボタンがいくつかあるだけの場面画像なら、普通の Web のボタンで十分です。動くキャラクターや当たり判定には `official/engine-phaser` を使ってください。

![選んだ地域に枠線が付いた、map-render の勢力地図](media/cover.webp)

*選んだ地域に枠線が付いた、map-render の勢力地図*

## インストール

いまあるカードに加えるときは、まずコンポーネントを入れます。必要なほかのコンポーネントも一緒に入ります。

```sh
hearthroom component add community/map-render --dir my-game
hearthroom media manifest my-game
```

次に 3 つのファイルを設定します。カードごとに一度だけで、ほかのコンポーネントを足すときにやり直す必要はありません。

1. `rules.json`：ない場合は、最小サンプルの内容をそのまま使います。すでにある場合は、`game-launch` のルールを `rules` に足し、`pageMode` を `sandbox` にします。`classic` だったときは、変更後に元のスタイルを確認してください。
2. `welcome.md`：`⟦hearthroom-game-launch⟧` を 1 行加えます。プレイヤーには見えません。別の書き出しがあるときは、それぞれに加えます。
3. `assets/game/main.mjs`：自分のコードを置きます。書き方は最小サンプルと同じです。サンプルに `contexts/` のファイルや `card.json` のツールがあれば、それも加えます。

3 つのファイルを置いたら、素材リストを更新してプレビューを開きます。`assets/` のファイルを追加、変更、削除したときも、同じ手順をやり直します。

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

`Cannot read properties of undefined (reading 'url')` と出るときは、素材リストがまだ更新されていません。書き出しに `⟦hearthroom-game-launch⟧` が見えるときは、`rules.json` に `game-launch` のルールがあるかを確かめてから、素材リストを更新します。既存のカードの確認には `hearthroom card check` を使います。`game check` が使えるのは `game init` で作ったカードだけです。

`hearthroom` コマンドがまだない場合は、[インストール方法](https://cli.hearthroom.club/ja/)を見てください。

## 最小サンプル

空のフォルダーから、手元のプレビューで動くところまでを 4 つの手順で進めます。ポイントは使いません。

**1. 新しいカードを作り、コンポーネントを入れます。**

```sh
hearthroom game init my-game --engine dom --language ja
hearthroom component add community/map-render --dir my-game
```

**2. `my-game/rules.json` の中身をすべて次の内容に置き換えます。** コードを起動するためのルールで、設定は一度だけです。

```json
{
  "pageMode": "sandbox",
  "cardFormat": "tavern",
  "mountLayer": "over",
  "rules": [
    {
      "id": "game-launch",
      "name": "Launch game",
      "find": "⟦hearthroom-game-launch⟧",
      "enabled": true,
      "replace": "<script type=\"module\">\nconst manifest = /*hr:manifest*/{\"version\":1,\"assets\":{}}/*/hr:manifest*/;\nconst url = (key) => new URL(manifest.assets[key].url, location.origin).href;\nconst use = (name, file = 'dist/index.mjs') => import(url(Object.keys(manifest.assets).find((k) => k.includes('/' + name + '@') && k.endsWith('/' + file))));\nconst { start } = await import(url('game/main.mjs'));\nawait start({ sdk: window.sdk, manifest, url, use });\n</script>"
    }
  ]
}
```

**3. `my-game/assets/game/main.mjs` を作り、次のコードを貼り付けます。**

```js
export async function start({ sdk, use }) {
  const { createMap, regionLayer } = await use('map-render');

  sdk.stage.open('full');
  const root = sdk.stage.el();
  root.innerHTML = '<canvas style="display:block;width:100%;height:60vh;touch-action:none"></canvas><p>地域をタップ</p>';
  const [canvas, note] = root.children;

  const names = { north: '霜岩の砦', west: '碧林の平原', east: '金砂の岬' };
  const colors = { north: '#4a7fc1', west: '#2f9d77', east: '#d9793a' };

  createMap({
    canvas,
    background: '#14233c',
    data: {
      viewBox: [0, 0, 200, 120],
      regions: [
        { id: 'north', path: 'M20,10L180,10L150,50L50,50Z' },
        { id: 'west', path: 'M50,50L100,50L100,110L20,110Z' },
        { id: 'east', path: 'M100,50L150,50L180,110L100,110Z' },
      ],
    },
    layers: [regionLayer({ fill: (region) => colors[region.id], stroke: '#fff', width: 1.5 })],
    onPick: (ids) => { note.textContent = names[ids[0]] ?? '地域をタップ'; },
  });
}
```

`sdk` はどのカードにも用意されるプラットフォームの窓口です。`use('名前')` は素材リストを見て、入っているコンポーネントを読み込みます。バージョン番号を書かないので、更新してもコードを直す必要はありません。`viewBox` は地図全体の範囲、`path` は地域の輪郭で、`Mx,yLx,y…Z` の形で書きます。座標はカンマで区切り、すべての点の前に `L` を付けます。文字と数字の間に空白は入れません。隣り合う地域で同じ座標を使うと、境界がぴったり合います。

`<canvas>` には必ず幅と高さを指定し、スマートフォンでドラッグできるように `touch-action:none` も付けます。

**4. 素材リストを更新して、プレビューを開きます。**

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

ターミナルに表示された URL を開くと画面が見られます。Ctrl-C でプレビューを終了します。

**表示されるもの**：色の違う 3 つの地域が表示されます。どれかをタップすると、下にその名前が出ます。ドラッグで移動でき、ホイールや 2 本指で拡大縮小もできます。

## API

### `createMap(options)`

| オプション | 標準値 | 説明 |
|---|---|---|
| `canvas` | 必須 | 描画先の `<canvas>` です。 |
| `data` | 必須 | `{ viewBox: [x, y, 幅, 高さ], regions: [{ id, path, label }] }`。`label` は地名を置くおすすめの位置で、省略できます。 |
| `layers` | 下地画像のみ | 描くレイヤーを下から順に指定します。地域の色塗りには `regionLayer()` を使い、`{ draw(view) }` を入れて自分で描くこともできます。 |
| `onPick(ids, { x, y })` | なし | プレイヤーが地図をタップしたときです。何もない場所では `ids` が空の配列になります。 |
| `onHover(ids, point)` | なし | マウスが地域の上で止まったときです。 |
| `background` | `'#e7e2d6'` | 地域の外側の色です。 |
| `initialView` | `'all'` | 最初に表示する範囲です。地域 ID の組を指定できます。 |
| `zoomRange` | `[0.5, 30]` | 拡大縮小できる範囲です。1 は地図全体がちょうど収まる大きさです。 |
| `fitPadding` | `1.35` | 特定の地域に合わせるときの余白です。 |
| `insets()` | 0 | 四辺がほかの画面部品に隠れる幅を `{ top, right, bottom, left }` で返します。 |
| `lod(zoom, previous)` | 常に 0 | 拡大率に応じて細かさの段階を決めます。`createLOD()` で作ります。 |
| `boundaries` | `false` | 複数の地域をまとめた外枠を描く場合は `true` にします。 |
| `artwork`、`assetUrl` | なし | 自分で用意する下地画像とタイルです。 |
| `maxDpr`、`maxPixels` | `2`、無制限（下地画像がある場合は約 180 万ピクセル） | キャンバスの解像度を制限します。スマートフォンで重いときは下げます。 |

| メンバー | 説明 |
|---|---|
| `fit('all' または地域 ID の配列)` | ちょうど見える位置にカメラを動かします。 |
| `zoom(倍率, x?, y?)` | 拡大縮小します。`zoom(0.5)` は 2 倍に拡大し、`zoom(2)` は半分に縮小します。 |
| `getCamera()`、`setCamera({ x, y, w })` | カメラの位置を読み書きします。 |
| `pick(x, y)` | その位置がどの地域かを調べ、ID の配列を返します。 |
| `render()` | 描き直します。色を変えたあとは自分で呼びます。 |
| `resize({ width, height })` | サイズを指定します。通常は要素の大きさに自動で合わせます。 |
| `getState()`、`destroy()` | 今の状態、リスナーの解除。 |

### `regionLayer(options)`

| オプション | 標準値 | 説明 |
|---|---|---|
| `fill(region, view)` | なし | その地域の色を返します。返さなければ塗りません。 |
| `stroke`、`width` | なし、`0.55` | 枠線の色と太さです。 |
| `blend` | 半透明で重ねる | 下地画像との混ぜ方です。`null` にすると完全に覆います。 |

### 自分で描くレイヤー

`draw(view)` は `ctx`、`camera`、`scale`、`width`、`height`、`lod`、`regions`、`paths`、`boundaries` と、次の関数を受け取ります。

| 関数 | 説明 |
|---|---|
| `view.toScreen([x, y])` | 地図の座標を画面上の位置に変換します。 |
| `view.screen()`、`view.world()` | 画面の座標で描くか、地図の座標で描くかを切り替えます。 |
| `view.visible(id)` | その地域が今見えているかを返します。 |
| `view.hit(id, x, y)` | タップできる印を登録します。半径は 22 ピクセルです。 |
| `view.boundaries.update(groupOf).outline(id)` | 地域のまとまりの外枠を `{ path }` の組として取得します。1 つずつ `ctx.stroke(path)` で描きます。先に `boundaries` をオンにします。 |

### そのほかの関数

| 関数 | 説明 |
|---|---|
| `createLOD([{ enter, leave }])` | `lod` オプションを作ります。 |
| `createLabelLayout(options?)` | 地名を置く場所を計算します。先に `prepare()`、次にまとまりごとに `place()` を呼びます。置けないときは理由がわかります。 |
| `createTextMeasure(ctx, font)` | 上の関数で使う文字の大きさを測ります。`font` は `(size) => size + 'px sans-serif'` のような関数です。 |
| `createBoundaries(options?)` | 外枠の計算だけを行います。 |
| `ringsOf`、`pointInRing`、`regionContains`、`crossesBox` | 図形の計算です。 |
| `createCoordinateTransform(meta, { proj })` | 緯度・経度を地図の座標に変換します。`mproj` は自分で用意します。 |
| `ensureResource(identity, options)`、`sameResource(a, b)` | 大きな地図データをダウンロードして照合します。 |

下地画像まわりには、ほかに `createArtwork`、`validateManifest`、`selectTiles`、`unpackHydro`、`viewportFor` と、標準値の `DEFAULT_LIMITS`、`DEFAULT_LABEL_THRESHOLD`、`DEFAULT_WATER_STYLE` があります。

## エラー処理

| 状況 | 原因と対処 |
|---|---|
| `createMap: canvas and data { viewBox, regions } are required` | キャンバス、範囲、地域のどれかがありません。`<canvas>` がページにあるかを先に確認してください。 |
| 地域が表示されない | `path` の座標をカンマではなく空白で区切っているか、色を塗るレイヤーがありません。 |
| 見えるのにタップできない | `path` で `L` を省略しているか、文字の後ろに空白があるか、`H`、`V`、小文字を使っています。すべての点を `Lx,y` で書いてください。 |
| `getState().artwork.status` が `'unavailable'` | 下地画像の一覧か、最初の下地画像の読み込みに失敗しています。地域は表示され、タップもできます。 |
| `ensureResource` が `MAP_MISMATCH`、`MAP_NETWORK`、`MAP_STALE` を投げる | 順に、内容が登録と一致しません。ダウンロードに失敗しました。読み込み終わったときには不要になっていました。 |

`draw` と `fill` の中のエラーはそのまま外に投げられ、その回の描画は途中で終わります。

## 制限とよくある質問

**曲線は使えますか？**
使えません。直線だけです。先に描画ソフトで、曲線を点の多い折れ線に変換してください。

**スマートフォンを横にしても、位置が合わせ直されないのはなぜですか？**
自動で合わせるのは最初だけで、その後はプレイヤーが見ている位置を保ちます。全体を表示し直すには、向きが変わったときに `fit('all')` を呼びます。

**`layers` を渡したら下地画像が消えました。**
`layers` は標準の指定をまるごと置き換えます。下地画像を残すには `['artwork', 'water', regionLayer(…)]` と書きます。

**下地画像にサイズの制限はありますか？**
タイルは一度に 6 枚まで、一覧・下地画像・水面ファイル・タイルの合計は 1.5 MB 以内で、そのうちタイルは 1 MB 以内です。超えると下地画像は表示されません。

**離れるときは何をしますか？**
`destroy()` を呼びます。
