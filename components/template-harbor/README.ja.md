# 港ミニゲームのひな形

そのまま遊べて、作り替えて自分のゲームにもできる、完成した小さなゲームです。プレイヤーは 6×6 の海で船を進め、貨物箱を拾い、埠頭に戻って売ります。燃料がなくなる前にコインを 10 枚稼げば勝ちです。途中で、AI が演じる港長に次の天気を決めてもらえます。

含まれるのはルールだけで、画面は自分で書きます。学習用のひな形で、そのまま公開できる作品ではありません。

**使いどころ**：初めてゲームカードを作るときに、ルール、乱数、イベント、AI のステップをどう組み合わせて書くかを見たい場合に向いています。すでに自分のルールがある場合は不要です。

![港長の天気予報が反映され、海が嵐になった画面](media/forecast.webp)

*港長の天気予報が反映され、海が嵐になった画面*

## インストール

いまあるカードに加えるときは、まずコンポーネントを入れます。必要なほかのコンポーネントも一緒に入ります。

```sh
hearthroom component add community/template-harbor --dir my-game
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
hearthroom component add community/template-harbor --dir my-game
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

インストールすると、港長の AI 設定（`contexts/harbormaster.json`）と `card.json` の `weather` ツールも一緒に追加されるので、自分でコピーする必要はありません。

**3. `my-game/assets/game/main.mjs` を作り、次のコードを貼り付けます。**

```js
export async function start({ sdk, manifest, use }) {
  const { createGame } = await use('game-core');
  const { harbor, SIZE, DOCK, GOAL, crateCells } = await use('template-harbor', 'dist/harbor.mjs');
  const game = createGame(harbor, sdk, { assetManifest: manifest });

  sdk.stage.open('full');
  const root = sdk.stage.el();
  root.innerHTML = `
    <pre style="font-size:22px;line-height:1.5"></pre>
    <p id="info"></p>
    <button data-dir="n">↑</button> <button data-dir="s">↓</button> <button data-dir="w">←</button> <button data-dir="e">→</button>
    <button id="dock">接岸して売る</button> <button id="ask">港長に天気を聞く</button>
    <p id="line"></p>`;
  const $ = (q) => root.querySelector(q);

  const draw = () => {
    const { boat, coins, cargo, fuel, weather, over } = game.state;
    const crates = crateCells(game.state).map(([x, y]) => x + ',' + y);
    let map = '';
    for (let y = 0; y < SIZE; y += 1) {
      for (let x = 0; x < SIZE; x += 1) {
        if (x === boat.x && y === boat.y) map += '⛵';
        else if (crates.includes(x + ',' + y)) map += '📦';
        else map += x === DOCK.x && y === DOCK.y ? '⚓' : '🌊';
      }
      map += '\n';
    }
    $('pre').textContent = map;
    $('#info').textContent = `コイン ${coins}/${GOAL}  積み荷 ${cargo}  燃料 ${fuel}  天気 ${weather}  ${over ?? ''}`;
  };
  game.on('state:change', draw);

  for (const button of root.querySelectorAll('[data-dir]')) {
    button.onclick = () => game.dispatch('move', { dir: button.dataset.dir });
  }
  $('#dock').onclick = () => {
    if (game.dispatch('dock', {}).ok) game.save.checkpoint();
  };
  game.on('weather:changed', (event) => { $('#line').textContent = event.line || event.kind; });
  $('#ask').onclick = async () => {
    $('#ask').disabled = true;
    try {
      await game.turn.run([{ step: 'forecast' }]);
    } catch (err) {
      $('#line').textContent = '港長から返事がありません ' + (err.code ?? '');
    }
    $('#ask').disabled = false;
  };

  if (!(await game.save.restore())) {
    game.save.startNew();
    game.dispatch('start', {});
  }
  draw();
}
```

`sdk` はどのカードにも用意されるプラットフォームの窓口です。`use('名前')` は素材リストを見て、入っているコンポーネントを読み込みます。バージョン番号を書かないので、更新してもコードを直す必要はありません。

**4. 素材リストを更新して、プレビューを開きます。**

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

ターミナルに表示された URL を開くと画面が見られます。Ctrl-C でプレビューを終了します。

**表示されるもの**：アイコンを並べた海と、コインと燃料の数字、方向ボタンが表示されます。方向ボタンで貨物箱の上に進むと拾えます。錨の位置に戻って「接岸して売る」を押すとコインになります。「港長に天気を聞く」を押すと、天気と港長の言葉が更新されます。売ったときと天気を聞いたときに保存され、再読み込みするとその時点に戻ります。貨物箱の位置はゲームごとに変わります。プレビューの AI は模擬なので、ポイントは使いません。

## API

### `dist/harbor.mjs` のエクスポート

| 名前 | 説明 |
|---|---|
| `harbor` | `createGame` に渡すゲームのルール |
| `SIZE`、`DOCK`、`GOAL` | 海の一辺の長さ 6、埠頭の座標 `{ x, y }`、クリアに必要なコイン 10 |
| `crateCells(state)` | 貨物箱の位置、`[[x, y], …]` |

### コマンド

| コマンド | 使える人 | 説明 |
|---|---|---|
| `start` | プレイヤー、システム | 最初の貨物箱を置きます。新しいゲームを始めたあとに 1 回呼びます。 |
| `move` | プレイヤー | `{ dir }`（`n`、`s`、`e`、`w`）です。1 マスごとに燃料を 1、嵐のときは 2 使います。霧のときに積めるのは 2 箱までです。 |
| `dock` | プレイヤー | 埠頭で積み荷を売り、燃料を 4 補給します。穏やかな天気（`calm`）では値段が 2 倍になります。 |
| `weather` | AI、システム | `{ kind, line }` です。`kind` は `calm`、`fog`、`storm` のいずれかで、`line` は港長の一言です。 |

AI のステップ名は `forecast` です。`game.turn.run([{ step: 'forecast' }])` で実行します。

### イベント

`harbor:started`、`boat:moved`、`crate:picked`、`cargo:sold`、`weather:changed`、`harbor:over`（`result` は `won` か `lost`）。

## エラー処理

ルールに合わないコマンドには、`game.dispatch` が `{ ok: false, error }` を返します。

| `error` | 原因 |
|---|---|
| `not started`、`not playing` | まだ `start` を呼んでいないか、ゲームが終わっています。 |
| `already started` | `start` を 2 回呼んでいます。セーブを読み込んだときは、もう一度呼ばないでください。 |
| `off the map` | 海の外に出ようとしました。 |
| `not at the dock`、`no cargo` | 埠頭にいないか、船に積み荷がありません。 |
| `game over` | ゲームが終わっています。新しいゲームを始めてください。 |

港長の返答が形式に合わない場合は、コインの数に応じて天気を選ぶので、ゲームは止まりません。呼び出し全体が失敗すると `game.turn.run` がエラーを投げます。サンプルのように `try` で受け取ってください。

## 制限とよくある質問

**2D や 3D の画面にしたい場合は？**
`community/engine-phaser` か `community/engine-three` を追加で入れてください。それぞれの `dist/templates/harbor.mjs` に対応するシーン `harborScene` があり、このルールも含まれています。

**自分のゲームに作り替えるには？**
[ルールのソースコード](https://github.com/hearthroom/components-community/blob/main/components/template-harbor/src/harbor.mjs)を自分のファイルにコピーしてから編集し、`id` も忘れずに変えてください。インストールされたファイルを直接編集すると、更新時に上書きされます。

**天気を聞くとポイントは消費されますか？**
実際のカードでは消費され、呼び出しごとに実際の使用量で計算されます。呼び出すのはプレイヤーがボタンを押したときだけです。
