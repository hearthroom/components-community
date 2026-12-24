# AI ターンの状態バー

`game-core` で作ったゲームで、AI が行動するときに 1 行の状態を表示します。誰が考えているか、あと何秒待つか、なぜ失敗したかと、再試行やモデル変更のボタンです。伝えることがないときは隠れます。

失敗にも対応します。一時的な問題はまず自動で再試行し、ページを開き直したときは結果を受け取れなかったターンを確認します。ポイントが二重に使われることはありません。AI に何をさせるか、誰の番かはゲーム側で決めます。

**使いどころ**：`official/game-core` で AI のターンを実行するゲームに向いています。待っている間に短いセリフやちょっとした操作を見せたいときは `community/wait-stage` を使ってください。ゲームに AI のターンがなければ必要ありません。

![game-turn-ux が表示する 3 つの状態：考え中、カウントダウン、失敗後の再試行またはモデル変更](media/cover.webp)

*game-turn-ux が表示する 3 つの状態：考え中、カウントダウン、失敗後の再試行またはモデル変更*

## インストール

いまあるカードに加えるときは、まずコンポーネントを入れます。必要なほかのコンポーネントも一緒に入ります。

```sh
hearthroom component add community/game-turn-ux --dir my-game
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
hearthroom component add community/game-turn-ux --dir my-game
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
export async function start({ sdk, manifest, use }) {
  const { createGame } = await use('game-core');
  const { createTurnUx } = await use('game-turn-ux');

  const game = createGame({
    id: 'turn-demo',
    saveVersion: 1,
    initial: () => ({ coins: 10 }),
    commands: {
      collect: {
        description: 'Take one coin',
        sources: ['player', 'model'],
        schema: { type: 'object', additionalProperties: false },
        validate: (state) => (state.coins > 0 ? null : 'No coins left'),
        apply(state) {
          state.coins -= 1;
          return [{ type: 'coin:taken' }];
        },
      },
    },
    steps: {
      slime: { version: 1, channel: 'context', context: 'starter', tool: 'collect', vars: (state) => ({ coins: state.coins }) },
    },
  }, sdk, { assetManifest: manifest });
  if (!(await game.save.restore())) await game.save.startNew();

  sdk.stage.open('full');
  const root = sdk.stage.el();
  root.innerHTML = '<div></div><button style="min-height:44px"></button>';
  const [slot, button] = root.children;

  const render = () => {
    button.textContent = `コインを 1 枚取る · 残り ${game.state.coins}`;
    button.disabled = ux.getState().status !== 'ready' || game.state.coins === 0;
  };
  const ux = createTurnUx({ game, sdk, onStatusChange: () => queueMicrotask(render) });
  ux.renderBanner(slot);
  game.on('state:change', render);
  render();

  button.onclick = async () => {
    if (game.dispatch('collect', {}).ok) await game.save.checkpoint();
    if (game.state.coins > 0) await ux.execute([{ step: 'slime', actorLabel: 'スライム' }]);
  };
}
```

`sdk` はどのカードにも用意されるプラットフォームの窓口です。`use('名前')` は素材リストを見て、入っているコンポーネントを読み込みます。バージョン番号を書かないので、更新してもコードを直す必要はありません。`manifest` は素材リストで、`game-core` に渡します。`game-core` は新しいカードを作った時点で入っています。

`steps` には AI ができる行動を 1 つ登録します。`context` は `my-game/contexts/` にある AI の設定ファイル、`tool` は AI が呼び出すコマンド、`vars` は AI に見せるデータです。サンプルで使う `starter` と `collect` は新しいカードに最初からあります。自分のコマンドに変えるときは、`card.json` の `tools` と AI の設定ファイルの `tools` にも同じ名前を書いてください。

AI のターンは必ず `ux.execute()` で実行します。`game.turn.run()` を直接呼ぶと、状態バーは反応しません。

**4. 素材リストを更新して、プレビューを開きます。**

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

ターミナルに表示された URL を開くと画面が見られます。Ctrl-C でプレビューを終了します。

**表示されるもの**：「コインを 1 枚取る · 残り 10」と書かれたボタンが 1 つ表示されます。1 回押すと、あなたが 1 枚、AI も 1 枚取り、残りは 8 枚になります。手元のプレビューの偽の AI は返答が速すぎて、「スライム が考え中…」は見えません。プレビューのコマンドを `hearthroom game preview my-game --serve --mode limited-run` に変えると、カウントダウンと自動再試行が見られます。

## API

### `createTurnUx(options)`

| オプション | 既定値 | 説明 |
|---|---|---|
| `game` | 必須 | `createGame` で作ったゲームです。 |
| `sdk` | なし | プレイヤーの言語を読み取ります。省くと画面は英語になります。 |
| `onStatusChange(state)` | なし | 状態が変わると呼ばれ、カウントダウン中は 1 秒ごとに呼ばれます。操作ボタンを無効にするときに使います。 |
| `onSwitchModel(state)` | なし | 渡した場合だけ「モデルを変更」ボタンが出ます。中で `community/ai-player-roster` の `pickModel()` を呼べます。 |
| `onSkip(state)` | なし | 渡した場合だけ「スキップ」ボタンが出ます。中でゲームを先へ進めます（例：AI の代わりにプログラムが 1 手進める）。`false` を返すと失敗メッセージが残ります。 |
| `onOpenSlots()` | なし | 渡した場合だけ「セーブを見る」ボタンが出ます。複数のセーブ枠を使うゲーム向けです。 |
| `autoRetry` | 右を参照 | 自動再試行です：`{ attempts: 2, toolFailures: 0, delaysMs: [1000, 3000] }`。`attempts` は通信などの問題で再試行する回数（最大 5）、`toolFailures` は AI がルールどおりに行動しなかったときの回数です。`false` ですべて無効になります。 |
| `autoCheck` | `true` | ページを開いたとき、タブに戻ったとき、接続が回復したときに、結果を受け取れなかったターンを自動で確認します。 |
| `barrier` | `false` | `community/game-barrier` を併用するときは `true` にします。進行のロックとメインの会話の失敗はそちらが表示します。入れていない場合は有効にしないでください。これらの状況が表示されなくなります。 |
| `dismissible` | `true` | 失敗メッセージを閉じられるかどうかです。 |
| `locale`、`copy`、`slotsCopy` | プレイヤーの言語 | 画面の言語と文言です。 |
| `errorPrefix` | `'HR'` | エラーコードの先頭部分です。英大文字で始め、数字も使えます。8 文字までです。条件に合わない場合は `HR` になります。 |
| `seatModel(state)` | なし | この AI のモデル名を返すと、エラーレポートに書き込まれます。 |

| メンバー | 説明 |
|---|---|
| `renderBanner(element)` | 状態バーをこの要素の一番上に置き、取り除くための関数を返します。 |
| `await execute(steps)` | AI のターンを実行します（例：`[{ step: 'slime', actorLabel: 'スライム' }]`）。複数のステップを続けて実行できます。今は実行できないときは `null` を返します。 |
| `getState()` | 現在の状態です。下の表を見てください。 |
| `await retry()`、`stop()` | 再試行、実行中のターンの停止です。 |
| `await switchModel()`、`await skip()`、`dismiss()` | 対応するボタンを押すのと同じです。 |
| `await reconcile()`、`await recheck()`、`await continueFromSave()`、`refresh()` | 未確認のターンの確認、進行の再確認、セーブからの再開、状態の読み直しです。 |
| `setInvalid(message)`、`clearInvalid()` | 「まだ入力が足りません」のようなお知らせを表示、消去します。 |
| `renderSlots(element, { onClose, label })` | セーブ画面を描きます。ゲームは `{ slots: true }` で作る必要があります。 |
| `reportText()`、`getRunLog()` | エラーレポートの本文と、今回実行したステップです。 |
| `text`、`slotsText`、`locale` | 現在の言語の文言です。 |
| `dispose()` | 停止します。画面の要素は `renderBanner` が返した関数で別に取り除きます。 |

`getState().status`：

| 値 | 意味 |
|---|---|
| `ready` | 行動できます。 |
| `running` | AI が行動中です。 |
| `rate_limited` | 呼び出しが多すぎるため、カウントダウン中です。 |
| `invalid_input` | `setInvalid()` で渡したお知らせを表示します。 |
| `insufficient` | ポイントが足りません。 |
| `tool_unsupported` | 今のモデルはカードのツールを使えません。モデルの変更が必要です。 |
| `needs_reconcile` | 前のステップの結果がまだ分かりません。「再試行」を押すと先に確認します。 |
| `locked` | 別のページで進行が更新されました。再読み込みが必要です。 |
| `failed_uncharged`、`failed_charged` | 失敗です。前者はポイント消費なし、後者は消費ありか、消費されたかまだ分からない場合です。 |

`createTurnUxCore(options)` は画面のない版です。ほかに `STATUSES`、`TURN_ERRORS`、`TURN_TEXT`、`SLOT_TEXT`、`VERSION`、`chargeOf`、`stepChargeOf`、`isToolFailure`、`turnLocale`、`errorCode`、`slotRows`、`slotFailure` もエクスポートしています。

## エラー処理

AI の失敗、ポイント不足、呼び出しすぎでは、`execute()` はエラーを投げません。`getState()` を確認してください。ゲームの設定に誤りがあるときや接続が切れたときは、先に状態バーを更新してからエラーを投げるので、`try` で受け取ってください。

| メッセージ | 原因と対処 |
|---|---|
| `game-turn-ux: game with turn.run and turn.pending is required` | `game` を渡していないか、別のものを渡しています。 |
| `renderSlots needs a game created with { slots: true }` | ゲームで複数のセーブ枠が有効になっていません。 |

失敗すると状態バーにエラーコードが付き、プレイヤーはエラーレポートをコピーして送れます。レポートにはゲームの内容も AI の返答も含まれません。

**セーブ**

| コード | 意味 |
|---|---|
| `HR-SAVE-FULL` | このプレイのセーブに、次のステップが入りきりません。 |
| `HR-SAVE-WRITE` | 送信前のセーブが書き込めませんでした。 |
| `HR-SAVE-OFF` | セーブ機能が読み込まれていません。 |
| `HR-SAVE-UNCHECKED` | 今は進行を確認できません。 |
| `HR-NEWER-SAVE` | 別のページに新しい進行があります。 |
| `HR-UNSAVED` | 前回のセーブより後のターンは復元できません。セーブから続けられます。 |
| `HR-SLOTS-FULL` | セーブ枠をすべて使っています。 |
| `HR-SLOT-BUSY`、`HR-SLOT-UNREADABLE`、`HR-SLOT-CHANGED` | この枠に結果待ちのステップがある、読み込めない、別のページで変更された、のいずれかです。 |

**送信前**

| コード | 意味 |
|---|---|
| `HR-NOT-SENT` | 送信する前に止まりました。多くは `steps` にそのステップがないためです。 |
| `HR-NOT-READY`、`HR-BUSY` | ゲームの読み込みが終わっていないか、別のターンが実行中です。 |
| `HR-SWITCHED` | 送信前にプレイヤーが会話を切り替えました。 |
| `HR-NO-CREDITS`、`HR-STEP-COST` | ポイント不足か、カードで設定した 1 ステップの上限超過です。 |
| `HR-RATE` | 呼び出しが多すぎます。 |
| `HR-SIGNED-OUT` | ログインが無効になりました。 |
| `HR-MODEL-TOOLS` | 今のモデルはカードのツールを使えません。モデルを変更すると「再試行」が出ます。 |
| `HR-AI-OFF`、`HR-AI-UNAVAILABLE` | 追加の AI 呼び出しが有効でないか、この AI 設定が見つかりません。 |
| `HR-CHATS-FULL`、`HR-CONTEXT-FULL` | AI の会話記録がいっぱいか、モデルが読める長さを超えています。 |
| `HR-MSG-NOT-SENT` | メインの会話のステップが送信されませんでした。 |

**AI の返答**

| コード | 意味 |
|---|---|
| `HR-AI-NO-MOVE` | AI が指定のコマンドを呼び出しませんでした。 |
| `HR-AI-BAD-MOVE` | AI の呼び出し内容がルールに合っていません。 |
| `HR-AI-TOO-LONG`、`HR-AI-CUT-OFF` | 返答が長すぎて切れたか、途中で途切れました。 |
| `HR-AI-FAILED`、`HR-LINE-DOWN` | 何も受け取れなかったか、モデルが一時的に使えません。 |
| `HR-AI-STOPPED` | プレイヤーが停止したか、会話が巻き戻されました。 |
| `HR-AI-BLOCKED` | コンテンツの規定により返答がブロックされました。 |

**結果が不明な場合とその他**

| コード | 意味 |
|---|---|
| `HR-NETWORK`、`HR-UNKNOWN`、`HR-NO-RECORD` | 結果を受け取れませんでした。再試行は先に確認し、完了していなければ送り直します。 |
| `HR-CONFLICT`、`HR-EXPIRED` | プラットフォームの記録と合わないか、この回の期限が切れています。 |
| `HR-CARD-UPDATED`、`HR-CARD-ERROR` | カード側でこのステップが変更されたか、カードが送った内容が受け付けられませんでした。 |
| `HR-OTHER` | その他の問題です。レポートに元のコードがあります。 |

## 制限とよくある質問

**AI がルールどおりに行動しないとき、自動で再試行しますか？**
`game-core` がまず一度だけ修正を求めます。それでもだめなら停止して、プレイヤーに任せます。自動でもう一度試したいときは `autoRetry: { toolFailures: 1 }` を設定してください。毎回、使用量に応じてポイントがかかります。

**「モデルを変更」ボタンが出ません。**
`onSwitchModel` を渡す必要があります。失敗メッセージがモデル変更に触れている場合も同じです。

**AI が失敗したのに、状態バーが表示されません。**
ステップに `fallback` があると、そのままそちらに進み、失敗とは扱いません。`ux.execute()` で実行していること、`barrier` を誤って有効にしていないことも確認してください。

**失敗メッセージを閉じたのに、また出るのはなぜですか？**
そのステップがまだ解決していないため、再読み込みやセーブの読み込みの後にもう一度表示されます。再試行、スキップ、またはゲームを先へ進めると消えます。

**ゲームを自動で進め続けるにはどうしますか？**
`execute()` のたびに `getState().status` を確認し、`'ready'` のときだけ次のターンを始めます。カウントダウンや自動再試行の間は呼び直さないでください。
