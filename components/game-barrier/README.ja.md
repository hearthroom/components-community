# 戻るボタンとエラー表示

全画面のゲームは会話ページ全体を覆うので、サイトの戻るボタンも見えなくなります。このコンポーネントは、プレイヤーに必要なものを補います。会話に戻るボタン、閉じたあとの「ゲームに戻る」の入口、AI が完了しなかったときの説明、セーブが見つからないときの選択肢です。5 つの言語が組み込まれていて、配色は会話ページに合わせます。

ゲームのルールは扱わず、AI が考えている間の進み具合も表示しません。

**使いどころ**：全画面に広がるゲームカードに向いています。メッセージ内に小さなカードを表示するだけで、全画面にしないカードには不要です。

![全画面ゲームを閉じたあと、入力欄の上に出る「ゲームに戻る」の入口](media/back-to-game.webp)

*全画面ゲームを閉じたあと、入力欄の上に出る「ゲームに戻る」の入口*

## インストール

いまあるカードに加えるときは、まずコンポーネントを入れます。必要なほかのコンポーネントも一緒に入ります。

```sh
hearthroom component add community/game-barrier --dir my-game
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
hearthroom component add community/game-barrier --dir my-game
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
  const { createGame } = await use('game-core');
  const { createBarrier } = await use('game-barrier');
  const { default: definition } = await import(url('game/definition.mjs'));
  const game = createGame(definition, sdk, { assetManifest: manifest });

  sdk.stage.open('full');
  const stage = sdk.stage.el();
  const root = document.createElement('div');
  root.style.cssText = 'position:relative;height:100dvh;padding:12px';
  stage.replaceChildren(root);

  const view = document.createElement('div');
  view.innerHTML = '<p></p><button style="min-height:44px">集める</button>';
  const [count, button] = view.children;
  const draw = () => {
    count.textContent = game.state.count + ' / 5';
    button.disabled = game.state.count === 5;
  };
  button.onclick = () => {
    if (game.dispatch('collect', {}).ok) game.save.checkpoint();
  };
  game.on('state:change', draw);

  const barrier = createBarrier({
    sdk,
    game,
    root,
    mount: () => { root.append(view); draw(); },
    unmount: () => view.remove(),
    onNewGame: () => game.save.startNew(undefined, { replace: true }),
  });
  root.append(barrier.closeButton());

  if (!(await game.save.restore())) game.save.startNew();
  await barrier.whenPlayable();
  root.append(view);
  draw();
  barrier.mounted();
}
```

`sdk` はどのカードにも用意されるプラットフォームの窓口です。`use('名前')` は素材リストを見て、入っているコンポーネントを読み込みます。バージョン番号を書かないので、更新してもコードを直す必要はありません。

**4. 素材リストを更新して、プレビューを開きます。**

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

ターミナルに表示された URL を開くと画面が見られます。Ctrl-C でプレビューを終了します。

**表示されるもの**：左上に戻るボタンがあり、下に「0 / 5」と「集める」が表示されます。戻るボタンを押すと会話に戻り、入力欄の上に「ゲームに戻る」が出るので、押すと続きから遊べます。

## API

### `createBarrier(options)`

| オプション | 必須 | 説明 |
|---|---|---|
| `sdk`、`game` | はい | プラットフォームの窓口と、`game-core` で作ったゲームです。 |
| `root` | はい | ゲーム画面の外側の要素です。説明画面はこの上に重なります。`position: relative` か `absolute` を指定してください。 |
| `mount()`、`unmount()` | はい | ゲーム画面の表示と片付けです。プレイヤーが「ゲームに戻る」から戻ると、`mount()` をもう一度呼びます。 |
| `onNewGame()` | いいえ | 新しいゲームを始めます。これを渡した場合だけ、セーブが見つからないときに「会話履歴から復元」と「新しいゲームをはじめる」が出ます。始められないときは `false` を返してください。 |
| `onRetry()` | いいえ | 通常の会話の AI の返信が送られなかったと確定したときに、「もう一度」ボタンが追加されます。 |
| `needs` | いいえ | ゲームに欠かせない機能で、既定は `['contexts']` です。通常の会話だけを使い、AI を別に呼び出さないカードは `[]` を渡します。 |
| `canRestore()` | いいえ | `false` を返すと、復元の選択肢を一時的に表示しません。 |
| `onStripChange(height)` | いいえ | 上部の復元の帯が出たり消えたりするときに呼ばれます。`height` は帯の高さです。 |
| `text` | いいえ | `BARRIER_TEXT` の文言を上書きします。 |
| `errorPrefix` | いいえ | エラーコードの先頭部分で、既定は `HR` です。 |

### 返されるオブジェクト

| メンバー | 説明 |
|---|---|
| `closeButton({ className, onClose })` | 会話に戻るボタンです。押すと先に `onClose` を実行し、そのあとゲームを片付けます。 |
| `await whenPlayable()` | 遊べる状態になってから先へ進みます。遊べない間はここで止まり、説明を表示します。 |
| `mounted()` | ゲーム画面を表示したことをコンポーネントに知らせます。 |
| `offerRestore()`、`offerHistoryRestore()` | 復元のダイアログを開きます。上部の復元の帯を表示します。 |
| `blocked`、`restoreOffered` | 説明画面がゲームを覆っているか、復元するかを尋ねているかを示します。 |

順番が大切です。`createBarrier` は `game.save.restore()` より前に呼んでください。そうしないと、再読み込み後に未完了のステップを引き継げません。

## エラー処理

次の場合はコンポーネントが対応するので、画面を自分で作る必要はありません。

| 状況 | プレイヤーに表示されるもの |
|---|---|
| このカードか会話では AI を呼び出せない | 全画面の説明と、会話に戻るボタンです。`whenPlayable()` は待ち続けます。 |
| 通常の会話の AI の返信が失敗したか、結果が確定しない | ポイントが消費されたかどうかの説明と、「ゲームに戻る」です。送られなかったと確定し、`onRetry` を渡している場合は、「もう一度」ボタンも出ます。 |
| この会話のセーブが見つからない | 「会話履歴から復元」と「新しいゲームをはじめる」です。`game-core` 1.9.12 以上では、つなぎ直せることを先に確認してから復元ボタンを表示します。`onNewGame` を渡した場合だけ出ます。 |
| 会話履歴に以前の進行状況があるかもしれない | 上部に案内の帯が出ます。ゲームは中断しません。 |

どの説明にも `HR-NO-CREDITS` のような短いコードが付きます。プレイヤーが不具合を報告するときに添えてもらえます。

次の 2 つは自分で対応してください。

- `game.locked` に値があるときは、ページを再読み込みするようプレイヤーに文章で案内します。
- ゲームのステップで AI の呼び出しに失敗しても（`game.turn.run` の結果が `applied` でない場合）、説明は出ません。画面に表示するか、`community/game-turn-ux` を組み合わせてください。

## 制限とよくある質問

**説明画面の位置がずれる、または全体を覆わないのはなぜですか？**
`root` に `position: relative` か `absolute` があるか、高さがゲーム画面全体になっているかを確認してください。

**ゲームを閉じても「ゲームに戻る」が出ないのはなぜですか？**
`sdk.stage.close()` で閉じています。`closeButton()` を使ってください。画面を片付けて、入口を表示します。

**復元の帯がゲーム上部の見出しに重なる場合は？**
`root` に CSS 変数 `--hr-game-strip-top` を設定し、値を見出しの高さにします。

**「会話履歴から復元」が出ないのはなぜですか？**
この会話の履歴からは、進行状況をすべて導き出せないためです。AI のステップすべてに `replay: 'none'` を指定したゲーム（`community/multi-context-table` を使うゲームなど）では表示されません。

**`onNewGame` を渡した場合も、「セーブがない」画面を自分で作りますか？**
不要です。裏で自動的に復元することもしないでください。コンポーネントが出す選択肢とぶつかります。
