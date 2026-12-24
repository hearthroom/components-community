# タイトルと結果の画面

ミニゲームに欠かせないタイトル・一時停止・結果・読み込みの 4 つの画面です。ボタン、難易度の選択、遊び方の説明、セーブコードの書き出しと読み込み、戦績のコピーまで用意されています。

受け持つのは画面だけです。遊び方、点数の付け方、一時停止するタイミングはコード側で決めます。

**使いどころ**：始まりと終わりがある全画面のゲームに向いています。プレイ中に上部バーを出すには `community/game-hud-kit` を組み合わせます。チャットだけのカードには不要です。

![難易度、遊び方、開始ボタンがある、game-flow-shell で表示したゲームのタイトル画面](media/cover.webp)

*難易度、遊び方、開始ボタンがある、game-flow-shell で表示したゲームのタイトル画面*

## インストール

いまあるカードに加えるときは、まずコンポーネントを入れます。必要なほかのコンポーネントも一緒に入ります。

```sh
hearthroom component add community/game-flow-shell --dir my-game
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
hearthroom component add community/game-flow-shell --dir my-game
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
  const { createFlowShell } = await use('game-flow-shell');

  sdk.stage.open('full');
  const root = document.createElement('div');
  root.style.height = '100dvh';
  sdk.stage.el().append(root);
  root.innerHTML = '<p></p><button data-act="pause" style="min-height:44px">一時停止</button> <button data-act="end" style="min-height:44px">この回を終える</button>';
  const score = root.querySelector('p');

  let points = 0;
  const play = () => {
    points = Math.ceil(Math.random() * 100);
    score.textContent = `スコア ${points}`;
  };

  const shell = createFlowShell({
    container: root,
    sdk,
    title: '灯台防衛戦',
    subtitle: '夜明けまで守り抜け',
    rules: ['毎ターン 2 回行動できます。'],
    onStart: play,
    onRestart: play,
  });

  root.querySelector('[data-act=pause]').onclick = () => shell.openPause();
  root.querySelector('[data-act=end]').onclick = () => shell.showResult({
    outcome: 'victory',
    stats: [{ label: 'スコア', value: points }],
  });
  shell.showTitle();
}
```

`sdk` はどのカードにも用意されるプラットフォームの窓口です。`use('名前')` は素材リストを見て、入っているコンポーネントを読み込みます。バージョン番号を書かないので、更新してもコードを直す必要はありません。

**4. 素材リストを更新して、プレビューを開きます。**

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

ターミナルに表示された URL を開くと画面が見られます。Ctrl-C でプレビューを終了します。

**表示されるもの**：タイトル画面が表示されます。「ゲーム開始」を押すとスコアが出て、「一時停止」で一時停止メニューが開き、「この回を終える」で結果画面になり、もう一度遊べます。

## API

### `createFlowShell(options)`

| オプション | 初期値 | 説明 |
|---|---|---|
| `container` | 必須 | 画面はこの要素全体を覆います。高さが必要です。 |
| `onStart({ mode, difficulty })` | 必須 | プレイヤーが開始を押したときに呼ばれます。`mode` は `'new'` か `'continue'` です。処理が終わると画面は自動で閉じます。 |
| `onRestart()` | 必須 | プレイヤーがやり直しか、もう一度遊ぶを押したときに呼ばれます。 |
| `title`、`subtitle` | 空欄 | ゲーム名と副題です。 |
| `rules` | `[]` | 遊び方の説明です。表示は 3 つまでです。 |
| `difficulties`、`defaultDifficulty` | なし、最初の項目 | 難易度：`[{ id, label }]`。 |
| `game` | なし | `game-core` のゲームです。渡した場合にだけ「つづきから」とセーブコードが使えます。 |
| `sdk`、`locale`、`copy` | プレイヤーの言語 | 画面の言語と文言です。`sdk` も `locale` も渡さないと英語になります。 |
| `canContinue` | セーブの有無で判断 | 「つづきから」を表示するかを自分で決められます。 |
| `autoRestore` | `true` | 「つづきから」を押すと、先にセーブを読み込みます。 |
| `confirmRestart` | `true` | やり直す前に確認します。 |
| `showSaveTransfer`、`showBackToTitle` | `true` | セーブコードと、タイトルに戻る操作を用意するかどうかです。 |
| `onPauseChange(paused)` | なし | 一時停止メニューが開閉したときに呼ばれます。 |
| `onOpenSettings()` | なし | 渡した場合にだけ設定ボタンが表示されます。 |
| `onSaveImport()` | なし | セーブコードを読み込んだ後に呼ばれます。 |

| メンバー | 説明 |
|---|---|
| `showTitle()` | タイトルを表示します。 |
| `openPause()`、`closePause()` | 一時停止メニューを開閉します。 |
| `showResult({ outcome, headline, grade, stats, summary, shareText })` | 結果を表示します。`outcome` は必須で、`'victory'`、`'defeat'`、`'complete'` のいずれかです。`stats` は `[{ label, value }]` です。コピーボタンは `shareText` がある場合にだけ表示されます。 |
| `showLoading({ tip, progress })` | 読み込み画面を表示します。`progress` は 0 から 100 で、`null` は進み具合が不明という意味です。 |
| `await loadAssetGroup(group, options?)` | 素材のグループを読み込み、進み具合を表示します。オプションは `tips`、`tipIntervalMs`、`loader(report)`、`onLoaded()`、`waitForRetry` です。 |
| `hideAll()` | 画面を閉じます。 |
| `setGame(game)`、`setLocale(locale)` | ゲームや言語を切り替えます。 |
| `screen`、`paused`、`difficulty` | 現在の画面、一時停止中かどうか、選んだ難易度です。 |
| `destroy()` | 取り除きます。 |

ほかに補助関数の `normalizeProgress`、`sanitizeOutcome`、`hasAvailableSave`、`formatResultStats`、`copyPlainText`、`flowLocale` と、`FLOW_TEXT`、`OUTCOMES`、`FLOW_CSS_VARS`（変更できる色の変数）もエクスポートしています。

## エラー処理

| メッセージや状況 | 原因と対処 |
|---|---|
| `createFlowShell requires a container element` | コンテナがありません。ページ上にすでにあることを確認してください。 |
| `createFlowShell requires an onStart callback`、`… onRestart callback` | 必須の関数がありません。 |
| `showResult outcome must be one of victory, defeat, complete` | `outcome` の指定が間違っています。 |
| `loadAssetGroup` の失敗 | 画面には「再読み込み」が出ますが、`await` はすぐにエラーを投げます。`waitForRetry: true` を付けると、プレイヤーの再試行が成功するまで待ってから先へ進みます。 |
| `onStart`、`onRestart` がエラーを投げた | エラーは外へ投げられず、画面に「操作を完了できませんでした。もう一度お試しください。」と表示されます。 |

セーブコードが違う場合や、セーブが見つからない場合は、画面でプレイヤーに知らせます。

## 制限とよくある質問

**一時停止メニューを開いてもゲームが動き続けるのはなぜですか？**
`onPauseChange` の中でゲームを止めてください。タイトルや結果を開いたときは呼ばれないので、`shell.screen !== 'none'` もあわせて確認します。

**Esc キーで一時停止を開けますか？**
Esc は一時停止メニューを閉じるだけです。キーで開くには、自分でキー入力を受け取って `openPause()` を呼び出してください。

**`onStart` で素材を読み込むと、画面が閉じないのはなぜですか？**
読み込み画面を一度表示すると、自動では閉じません。読み込みが終わったら `hideAll()` を呼び出してください。

**画面が表示されないのはなぜですか？**
コンテナに高さがないか、`sdk.stage.el()` を直接使っています。サンプルのように中に要素を 1 つ置き、高さを指定してください。
