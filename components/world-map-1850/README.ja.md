# 1850年の世界地図

10 行ほどのコードで、ドラッグ、拡大縮小、地域の選択、領有権の変更ができる 1850 年の世界地図をカードに組み込めます。コンポーネントには 255 の地域、129 の勢力、363 の都市に加え、地形、河川や湖、陸路と海路の隣接関係が入っています。地域・勢力・都市の名前は繁体字中国語、簡体字中国語、英語、日本語、韓国語の 5 言語に対応しており、プレイヤーの言語に合わせて自動で切り替わります。このコンポーネントは `community/map-render`（インタラクティブ地図）の上に作られており、インストール時に一緒に入ります。

**使いどころ**：戦略ゲーム、歴史シナリオ、外交や戦争のシミュレーション、出身国を選ぶ画面に向いています。現代を舞台にした作品、正確な国境が求められる教材や研究、街区レベルの地図には向きません。オリジナルの地図を描きたい場合は `community/map-render` を使ってください。ターン進行、経済、AI、セーブの管理はカード側で行います。

スマートフォンでの初回読み込みは約 600 KB で、スマートフォンのシミュレーション環境（CPU 4 倍減速、回線速度 10 Mbps）では約 3 秒で描画が終わります。約 750 KB の河川・湖データとより細かい地形は、プレイヤーが地図を拡大したタイミングで初めてダウンロードされます。地形ファイルの読み込みに失敗しても、地域、色、地名はそのまま表示され、選択も問題なくできます。コンポーネントには約 250 個のファイルがあるため、作者が最初に `hearthroom card push` を実行するときは数分かかることがあります。中断した場合はもう一度実行すると、残りのファイルだけがアップロードされます。

地図上の名称には 1850 年前後に広く使われていた呼称を採り、境界は 1850 年時点の実効支配と宗属関係に統一しています。ゲーム向けに簡略化しているため、境界線の多くは当時の位置の目安にすぎず、直線で大まかに区切った箇所もあり、歴史的考証の根拠にはなりません。また、いかなる現代の立場を示すものでもありません。

![西ヨーロッパに拡大し、南フランスを選んだ状態の 1850 年の世界地図](media/preview.en.webp)

*西ヨーロッパに拡大し、南フランスを選んだ状態の 1850 年の世界地図*

## インストール

いまあるカードに加えるときは、まずコンポーネントを入れます。必要なほかのコンポーネントも一緒に入ります。

```sh
hearthroom component add community/world-map-1850 --dir my-game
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
hearthroom component add community/world-map-1850 --dir my-game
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
export async function start({ sdk, manifest, url, use }) {
  const { createWorldMap } = await use('world-map-1850');

  sdk.stage.open('full');
  const root = sdk.stage.el();
  root.innerHTML = '<canvas style="display:block;width:100%;height:80vh;touch-action:none"></canvas><p style="margin:8px 12px">地域をタップ</p>';
  const [canvas, note] = root.children;

  const map = await createWorldMap({
    canvas, manifest, url, use, sdk,
    onPick(region, power) {
      map.select(region?.id);
      note.textContent = region ? `${region.name}（${power?.name ?? '無所属'}）` : '海';
    },
  });
}
```

`sdk` はどのカードにも用意されるプラットフォームの窓口です。`use('名前')` は素材リストを見て、入っているコンポーネントを読み込みます。バージョン番号を書かないので、更新してもコードを直す必要はありません。`manifest`、`url`、`use` はそのまま `createWorldMap` に渡し、地図データとインタラクティブ地図コンポーネントを読み込ませます。

`<canvas>` には必ず幅と高さを指定し、スマートフォンでドラッグできるように `touch-action:none` も付けます。

**4. 素材リストを更新して、プレビューを開きます。**

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

ターミナルに表示された URL を開くと画面が見られます。Ctrl-C でプレビューを終了します。

**表示されるもの**：1850 年の世界地図が表示されます。好きな地域をタップすると選択枠が付き、下に地域名と所属勢力が出ます。海をタップすると下に「海」と出ます。ドラッグで移動でき、ホイールや 2 本指で拡大縮小もできます。

## API

### `createWorldMap(options)`

`createWorldMap(options)` は非同期関数（`async`）なので、`await` を付けて呼び出します。完了すると地図オブジェクトが返ります。

| オプション | 標準値 | 説明 |
|---|---|---|
| `canvas` | 必須 | 描画先の `<canvas>` です。 |
| `manifest`、`url`、`use` | 必須 | `start()` で受け取った引数をそのまま渡します。 |
| `sdk` | なし | プレイヤーの言語に合わせるために使います。 |
| `language` | `sdk` またはブラウザーに従う | 表示言語を指定します。`'zh-Hant'`、`'zh-Hans'`、`'en'`、`'ja'`、`'ko'` が使えます。`sdk` も `language` も渡さない場合はブラウザーに従います。 |
| `owners` | なし | 開始時点で領有権を変えておく地域を `{ 地域 ID: 勢力 ID }` で指定します。セーブデータの読み込みにも使います。 |
| `powers` | なし | 勢力を追加・上書きします。形式は `{ ID: { name, color, capital } }` です。`name` には文字列か、`{ 'zh-Hant': …, en: … }` のようなオブジェクトを渡します。 |
| `layers` | すべてオン | 最初からオフにしておくレイヤーを指定します（例：`{ cities: false }`）。`powers`（勢力の色）、`terrain`（地形）、`water`（河川・湖）、`cities`（都市）、`names`（名称）を指定できます。 |
| `view` | `'fill'` | 最初に表示する範囲です。`'fill'` は縦長画面では高さに合わせ、横長画面では地図全体を表示します。`'all'`、勢力 ID、地域 ID、地域 ID の配列も指定できます。 |
| `insets()` | なし | 四辺がほかの画面部品に隠れるピクセル数を `{ top, right, bottom, left }` で返します。 |
| `font` | セリフ体 | 名称のフォントです。CSS の `font-family` と同じ書式で指定します。 |
| `onPick(region, power, { x, y, city, hits })` | なし | プレイヤーが地図をタップしたときに呼ばれます。海をタップすると `region` と `power` は `null` になり、都市の近くをタップすると `city` に値が入ります。`hits` は、タップ位置にある自作マーカーの ID です。`draw` の中で `view.hit(ID, x, y)` を使って登録します。 |
| `draw(view)` | なし | 軍隊やルートなど、独自の要素をいちばん上に描きます。`view` の使い方はインタラクティブ地図の「自分で描くレイヤー」を見てください。 |
| `era` | なし | 別の時代の勢力データに差し替えます。形式は `data/powers-1850.json` と同じです。 |
| `mapRender` | なし | `use` を使わず、インタラクティブ地図モジュールを直接渡すときに使います。 |

| メンバー | 説明 |
|---|---|
| `region(ID)` | `{ id, name, owner, indirect, areaKm2, land, sea, cities }` を返します。`indirect` は斜線が付くかどうか、`land` と `sea` は陸路・海路で隣接する地域 ID です。 |
| `power(ID)` | `{ id, name, color, kind, relation, suzerain, capital, regions }` を返します。`kind` は `'state'` または `'group'`、`relation` は `'dependency'`、`'tributary'`、`null` のいずれかです。 |
| `city(ID)` | `{ id, name, region, rank, port }` を返します。 |
| `regionIds()`、`powerIds()` | すべての地域 ID または勢力 ID を返します。 |
| `neighbors(地域 ID, { sea })` | 隣接する地域 ID を返します。`{ sea: false }` にすると陸路のみになります。 |
| `owner(地域 ID)` | 所属する勢力 ID を返します。無所属のときは `null` です。 |
| `setOwner(地域, 勢力 ID)` | 領有権を変えて描き直します。地域は 1 つの ID、ID の配列、または `setOwner({ 地域: 勢力 })` の形で渡せます。勢力に `null` を渡すと無所属になります。 |
| `changes()` | 開始時点から領有権が変わった地域を返します。そのままセーブしておき、次回 `owners` に渡して復元できます。 |
| `select(地域 ID または配列)` | 選択枠を描きます。引数なしで解除します。 |
| `show({ names: false })` | レイヤーの表示・非表示を切り替えます。 |
| `setLanguage('ja')` | 言語を切り替えます。非同期関数（`async`）です。 |
| `fit(対象)` | カメラを `'all'`、`'fill'`、勢力、地域、または地域の組に合わせます。海外領土を持つ勢力では、それらも一緒に収めます。 |
| `render()` | 地図を描き直します。`draw` で使うデータが変わったときに呼びます。 |
| `map` | 下層にあるインタラクティブ地図オブジェクトです。`zoom` や `getCamera` などが必要なときに使います。 |
| `destroy()` | リスナーを解除します。 |

### 領有権の変更とセーブ

ゲーム中に領土の所属を変えたあと、`changes()` を呼ぶと開始時点から変わった地域の一覧が取れます。これを保存しておき、次回地図を作るときに `owners` へ渡せば続きを復元できます。

```js
map.setOwner(['korea', 'ryukyu'], 'japan');

const saved = map.changes();

map.destroy();
const restored = await createWorldMap({
  canvas, manifest, url, use, sdk,
  owners: saved,
});
```

## 別の時代への差し替え

組み込みの地理データに年代は含まれていません。別の時代を扱いたいときは、新しい勢力データを用意して `era` オプションに渡します。形式は `data/powers-1850.json` と同じです。

```json
{
  "version": 1,
  "year": 1900,
  "powers": [
    {
      "id": "example",
      "name": "サンプル勢力",
      "color": "#4a7fc1",
      "kind": "state",
      "capital": "city-id",
      "relation": null,
      "suzerain": null
    }
  ],
  "owners": { "region-id": "example" },
  "dependencies": { "region-id": "suzerain-id" }
}
```

`owners` にはすべての地域の所属を指定してください。`dependencies` に内容がない場合は `{}` と書きます。`powers` の `capital`、`relation`、`suzerain` は省略できます。地域と都市の名称は 1850 年の呼称のままです。

## エラー処理

| 状況 | 原因と対処 |
|---|---|
| `… is not in the card's asset list` | 素材リストがまだ更新されていません。`hearthroom media manifest` を実行してください。 |
| `there is no region` / `no power` | ID の書き間違いです。その回の操作はまとめて反映されません。自作の新しい勢力を使う場合は、先に `powers` に書いてください。 |
| `could not be downloaded` | ファイルのダウンロードに失敗し、エラーが投げられます。もう一度呼び出せば再試行できます。 |
| `pass use from start()…` | `createWorldMap` を呼ぶときに `use` を渡していません。 |
| `map.map.getState().artwork.status` が `'unavailable'` | 地形ファイルの読み込みに失敗しています。ほかの地域、色、名称はそのまま表示されます。 |
| 地図が真っ白になる | `<canvas>` に高さが指定されていません。 |

## よくある質問

**斜線が入っている地域があるのはなぜですか？**
世界全体で同じ斜線を使い、「単一の国家による直接統治下にない」地域を示しています。諸民族・諸政体、属国、朝貢国、および藩属として支配されている地域がこれにあたります。属国は宗主国の色で、朝貢国は自国の色で塗られます。地域の領有権が変わると、藩属の斜線は消えます。

**名前が表示されない都市があるのはなぜですか？**
地図を拡大すると表示されます。画面が混み合っているときは、首都が優先して表示されます。

**勢力の色は変えられますか？**
変えられます。地図を作るときに `powers` で新しい色を指定してください（例：`powers: { qing: { color: '#…' } }`）。

**地域や勢力の ID はどこで確認できますか？**
`regionIds()` や `powerIds()` を呼んで出力するか、コンポーネント内の `data/names.ja.json` と `data/powers-1850.json` を直接見てください。

**地図のデータソースは何ですか？**
自然地理にはパブリックドメインの Natural Earth データ、地形には NOAA ETOPO 2022（CC0）を使っています。都市の史料出典は `SOURCES.md` にまとめています。この地図はナビゲーションには使用できず、正確性も保証されません。
