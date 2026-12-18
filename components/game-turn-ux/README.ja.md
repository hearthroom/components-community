# AI ターン状態バー

このコンポーネント（`community/game-turn-ux`）は、AI ターンの状態（思考中、入力不足、待機カウントダウン、ポイント不足、ツール非対応モデル、進行確認、進行ロック、失敗）をコンテンツ最上部のバーにまとめて表示します。待機状態（`ready`）では非表示になり、表示中は 1 文で状況を伝え、状況に応じた操作ボタン（手動確認時は「進行を確認」、再試行可能な失敗では「再試行」、モデル切替入口があるときは「モデルを変更」）を自動で出します。

バーには金額を表示せず、実際の消費は画面上部の「履歴」で確認します。5 言語を内蔵し、配色は会話ページのテーマに自動で合わせます。

**使いどころ**：AI ステップがあり、実行中・カウントダウン・失敗案内をわかりやすく見せたいゲームカードに向いています。`official/game-core` と組み合わせて使います。AI 呼び出しのないカードには不要です。

![community/game-turn-ux でコンテンツ上部に表示した AI ターン状態バー](media/preview.webp)

*`community/game-turn-ux` でコンテンツ上部に表示した AI ターン状態バー*

## インストール

```sh
hearthroom component add community/game-turn-ux --dir my-game
hearthroom media manifest my-game
```

インストール時に `official/game-core` も入ります。2 行目の実行後、素材マニフェストで `dist/index.mjs` に短いキー名（例：`turn-ux`）を付けてください。

## 最小サンプル

```js
const { createTurnUx } = await import(url('turn-ux'));

const turnUx = createTurnUx({
  game,
  sdk,
  barrier: true,                                      // community/game-barrier 併用時にロック表示の重複を防ぐ
  onStatusChange: (state) => {
    playButton.disabled = ['running', 'needs_reconcile', 'locked', 'rate_limited'].includes(state.status);
  },
});

const removeBanner = turnUx.renderBanner(document.querySelector('#content'));

playButton.onclick = async () => {
  await turnUx.execute(steps).catch(() => {});
};

// 終了時に片付け：removeBanner(); turnUx.dispose();
```

## API

### `createTurnUx(options)`

ターン状態コントローラーを作成し、凍結オブジェクトを返します。

| パラメータ | 必須 | 既定値 | 説明 |
|---|---|---|---|
| `game` | はい | — | `official/game-core` で作成したゲームインスタンス |
| `sdk` | いいえ | `null` | プレイヤーの言語判定に使用 |
| `barrier` | いいえ | `false` | `community/game-barrier` と併用する場合は `true` にして初回ロック・確認を委譲 |
| `onStatusChange(state)` | いいえ | — | 状態変化時に呼び出し（主ボタンの有効／無効切替に利用） |
| `locale`、`copy` | いいえ | 自動判定 | 言語指定、または `TURN_TEXT` の一部上書き |

### 戻り値とその他のエクスポート

| メンバー | 説明 |
|---|---|
| `renderBanner(container)` | `container` の先頭に状態バーを追加し、削除関数を返します |
| `execute(steps)` | AI ステップを実行し、進行と結果に合わせて状態バーを更新。`game.turn.run` が例外を投げた場合は先にバーを更新してから再送出します |
| `reconcile()` | 未確認ステップを照合（「進行を確認」ボタン押下時のみ通信） |
| `refresh()` | ローカル状態から再計算（通信は行いません） |
| `setInvalid(message?)`、`clearInvalid()` | カード独自の入力不足メッセージを表示・解除 |
| `dismiss()` | 失敗表示を閉じて `ready` へ戻します |
| `getState()`、`getRunLog()` | 現在の状態オブジェクト、または実行ログを取得 |
| `dispose()` | カウントダウン停止とリスナー解除 |
| `createTurnUxCore`、`STATUSES`、`chargeOf`、`TURN_TEXT`、`turnLocale` | UI なしのコアと補助関数 |

## よくある質問

**ページ読み込み時に自動で通信して未完了ターンを確認しますか？**
しません。読み込み時はローカル状態のみ参照し、プレイヤーが「進行を確認」を押したときだけ通信します。

**`community/game-barrier` と併用するとバーが重なりませんか？**
重なりません。`barrier: true` を渡せばロック表示が重複せず、状態バーのコンテナが `game-barrier` の `root` 内にある限り、`game-barrier` の復元バーが出ているときは自動で下に下がります。

**失敗メッセージは自動で消えますか？**
消えません。プレイヤーが閉じるボタンを押すか、次の操作を始めるまで残ります。

**消費ポイント数をバーに表示しないのはなぜですか？**
消費の記録は上部の「履歴」に一本化しているためです。バーでは消費なしが確定したときだけその旨を伝え、それ以外は「履歴」へ案内します。
