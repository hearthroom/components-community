# ゲーム上部バー

全画面ゲームの上に置く上部バーです。ゲーム名、現在の段階、設定、音、そして「コンポーネント」ボタンがあり、押すとこのカードで使っているコンポーネントが一覧で表示されます。操作のヒントや段階の見出しも表示できます。

点数や体力は表示せず、音も鳴らしません。音のボタンが押されたら、ミュートするようにコード側へ知らせます。

**使いどころ**：上部バーをそろえたい全画面のゲームに向いています。タイトル・一時停止・結果の画面には `community/game-flow-shell` を使います。

![game-hud-kit で表示したゲームの上部バーと、開いたコンポーネント一覧](media/cover.webp)

*game-hud-kit で表示したゲームの上部バーと、開いたコンポーネント一覧*

## インストール

いまあるカードに加えるときは、まずコンポーネントを入れます。必要なほかのコンポーネントも一緒に入ります。

```sh
hearthroom component add community/game-hud-kit --dir my-game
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
hearthroom component add community/game-hud-kit --dir my-game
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
  const { createGameHud } = await use('game-hud-kit');

  sdk.stage.open('full');
  const root = document.createElement('div');
  root.style.height = '100dvh';
  sdk.stage.el().append(root);

  const hud = createGameHud({
    container: root,
    sdk,
    title: '星港の操縦演習場',
    audio: { muted: false, onToggle: (muted) => console.log(muted) },
    components: [
      { id: 'community/game-hud-kit', name: 'ゲーム上部バー', role: 'この上部バーとコンポーネント一覧です。' },
    ],
  });
  hud.setPhase('第 1 ウェーブ');
  hud.showTip('右上の「コンポーネント」を押してみてください', { autoHideMs: 0 });
}
```

`sdk` はどのカードにも用意されるプラットフォームの窓口です。`use('名前')` は素材リストを見て、入っているコンポーネントを読み込みます。バージョン番号を書かないので、更新してもコードを直す必要はありません。

**4. 素材リストを更新して、プレビューを開きます。**

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

ターミナルに表示された URL を開くと画面が見られます。Ctrl-C でプレビューを終了します。

**表示されるもの**：上にバーがあり、ゲーム名と「第 1 ウェーブ」が表示され、その下にヒントが 1 つ出ます。「コンポーネント」を押すと一覧が開き、各項目のインストールコマンドをコピーできます。

## API

### `createGameHud(options)`

| オプション | 初期値 | 説明 |
|---|---|---|
| `container` | 必須 | バーはこの要素の一番上に置かれ、コンポーネント一覧は全体を覆うので、高さが必要です。 |
| `title` | 空欄 | ゲーム名です。 |
| `components` | `[]` | 自分で記入するコンポーネント一覧：`{ id, name, role }`。`id` は `community/game-hud-kit` のように省略せずに書きます。 |
| `barrier` | なし | `community/game-barrier` の `createBarrier()` で作ったオブジェクトです。渡した場合にだけ戻るボタンが表示されます。 |
| `field` | `container` と同じ | ヒントと見出しを表示する要素です。 |
| `settingsAction` | なし | `{ onClick, label }`。渡した場合にだけ設定ボタンが表示されます。 |
| `audio` | なし | `{ muted, onToggle(muted) }`。渡した場合にだけ音のボタンが表示されます。 |
| `drawerToggle` | なし | 一覧の一番上に置くスイッチ：`{ label, checked, onChange }`。 |
| `header`、`buttons` | すべて表示 | `header` を `false` にするとバー全体を隠し、`{ sound: false }` のように指定すると特定のボタンを隠します。 |
| `icons` | 内蔵 | アイコンを差し替えます。SVG の文字列か要素を指定します。 |
| `sdk`、`locale`、`copy` | プレイヤーの言語 | 画面の言語と文言です。`sdk` も `locale` も渡さないと英語になります。 |

| メンバー | 説明 |
|---|---|
| `setTitle(text)`、`setPhase(text)` | 名前や段階を変えます。段階は空欄にすると非表示になります。 |
| `setMuted(on)` | 音のボタンの見た目を更新します。 |
| `showTip(text, { autoHideMs, dismissOnAction, inline, host })` | ヒントを表示します。一度に 1 つ、最大 2 行です。初期設定では 5 秒で閉じ、0 にすると自動では閉じません。 |
| `hideTip()`、`playerActed()` | ヒントを閉じます。プレイヤーが操作したときに `playerActed()` を呼ぶと、ヒントが自然に閉じます。 |
| `showBanner(text, subtitle?, ms?)` | 見出しを表示します。初期設定は 1.2 秒です。 |
| `openComponentsDrawer()`、`closeComponentsDrawer()`、`drawerOpen` | 一覧の開閉と、今開いているかどうかです。 |
| `statusSlot` | バーの下の空きスペースです。`community/game-turn-ux` のような独自の状態表示を置けます。 |
| `destroy()` | 取り除きます。 |

ほかに `installCommand(id)`、`componentUrl(id, options)`、`guideUrl(options)`、`drawerItems`、`copyText`、`siteOf`、`headerButtons`、`iconSource`、`hudLocale` と、`HUD_TEXT`、`HUD_BUTTONS`、`HUD_CSS_VARS`（`--hr-hud-bg` など、変更できる色の変数）もエクスポートしています。

## エラー処理

| メッセージや状況 | 原因と対処 |
|---|---|
| `createGameHud needs a container` | コンテナがありません。 |
| `Component ids look like official/<name>` | いずれかのコンポーネントの `id` に `official/` か `community/` が付いていません。このエラーは「コンポーネント」を押したときに初めて出るので、先に自分で一度押してください。 |
| `components must be an array` | `components` が配列ではありません。このエラーも「コンポーネント」を押したときに初めて出ます。 |
| コピーの失敗 | エラーは投げず、画面が選択できるテキストに切り替わります。 |

## 制限とよくある質問

**戻るボタンがないのはなぜですか？**
戻るボタンは `community/game-barrier` が提供します。このコンポーネントを入れると一緒に入るので、作成して `barrier` に渡してください。

**一覧は、カードに入っているコンポーネントを自動で見つけますか？**
いいえ。`components` は自分で記入してください。

**一覧を開いている間、ゲームは止まりますか？**
止まりません。ゲームループの中で `hud.drawerOpen` を確認してください。

**途中で言語を変えられますか？**
先に `destroy()` してから、新しい `locale` で作り直します。
