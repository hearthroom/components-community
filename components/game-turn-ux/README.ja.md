# AI ターン状態バー

このコンポーネント（`community/game-turn-ux`）は、AI ターンの状態（思考中、入力不足、待機カウントダウン、ポイント不足、ツール非対応モデル、進行確認、進行ロック、失敗）をコンテンツ最上部のバーにまとめて表示します。待機状態（`ready`）では非表示になり、表示中は 1 文で状況を伝え、状況に応じた操作ボタン（手動確認時は「進行を確認」、再試行可能な失敗では「再試行」、モデル切替入口があるときは「モデルを変更」、`onSkip` を渡したときは「スキップ」）を自動で出します。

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
  onSwitchModel: () => roster.pickModel(currentSeatId), // 任意：失敗した席だけモデル変更
  onSkip: () => playRulebookFallback(currentSeatId),    // 任意：省略時は「スキップ」を出さない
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
| `onSwitchModel(state)` | いいえ | — | 「モデルを変更」押下時に呼び出し（例：`community/ai-player-roster` の `roster.pickModel(seatId)`） |
| `onSkip(state)` | いいえ | — | 失敗時の「スキップ」ボタン用フック。未指定時はボタンを出さず、`false` を返すと失敗バーを残します |
| `onOpenSlots()` | いいえ | — | セーブ枠使用時、空きが 1 枠以下になるとターンの合間に状態バーで一度知らせ、「セーブを見る」ボタンでこれを呼びます。ここでセーブ画面を開いてください。枠がすべて埋まって止まったターンにも同じボタンが出ます |
| `autoRetry` | いいえ | `2` | AI ステップが失敗したとき、プレイヤーに案内する前に自動で再試行する回数（1 秒後、3 秒後）。`{ attempts, delaysMs }` も指定でき、`0` で無効。ポイント不足、ツール非対応モデル、拒否されたステップは自動再試行しません |
| `dismissible` | いいえ | `true` | 自動進行テーブルでは `false` にして閉じるボタンを省略できます |
| `locale`、`copy` | いいえ | 自動判定 | 言語指定、または `TURN_TEXT` の一部上書き |
| `errorPrefix` | いいえ | `'HR'` | エラーコードの接頭辞。`'WG'` なら `WG-SAVE-FULL` と表示 |

### 戻り値とその他のエクスポート

| メンバー | 説明 |
|---|---|
| `renderBanner(container)` | `container` の先頭に状態バーを追加し、削除関数を返します |
| `renderSlots(container, { onClose, label })` | `{ slots: true }` で作ったゲーム用。セーブ画面（一覧、保存、ロード、新しいゲーム、削除。置き換えや削除の前に確認）を `container` に描き、削除関数を返します |
| `execute(steps)` | AI ステップを実行し、進行と結果に合わせて状態バーを更新。`game.turn.run` が例外を投げた場合は先にバーを更新してから再送出します |
| `stop()` | カード独自の停止ボタン用（game-core 1.7.0 以降が必要）。送信中の呼び出し、自動再試行前の待機、カウントダウンを止めます。精算が終わるまで状態バーは「停止しています…」と表示します。プレイヤーが操作するまで何も送信しません。既定の動作でステップが終わった場合を除き「再試行」を表示します。何も進行していなければ `false` を返します |
| `retry()` | `game.turn.retry()` で同一ターンの失敗ステップを再試行 |
| `switchModel()` | `onSwitchModel(state)` またはホストのモデル選択を起動 |
| `skip()` | 失敗状態で `onSkip(state)` を呼び出し、`false` 以外ならバーを閉じます |
| `recheck()` | 結果が不明なステップ（`state.canRecheck`）でのみ動作します。ゲームが保持しているステップは確認され、保持された失敗ターンでは「再試行」を表示します。それ以外はバーを `ready` に戻すので、カードはいつもどおり次のターンを始めてください。game-core は送信前に席を確認します。結果が不明なステップでは「スキップ」を出しません |
| `reconcile()` | 未確認ステップを照合（「進行を確認」ボタン押下時のみ通信） |
| `exitFromSave()`、`clearExitFailure()` | ゲームがロックされたとき、またはステップの結果がいつまでも届かないときの抜け道です（game-core 1.10.0 以降と `{ slots: true }` が必要）。ボタンと確認はバーが表示し、`barrier: true` でも同じです。カード独自のロック画面がある場合だけ呼び出します。`state.canExitFromSave` が `true` の間にボタンを出し、保存されていないステップが破棄され、ポイントが使われた可能性があることをプレイヤーが確認してから呼び出してください。`true` は記録できたという意味で、ページの再読み込みを案内します |
| `refresh()` | ローカル状態から再計算（通信は行いません） |
| `setInvalid(message?)`、`clearInvalid()` | カード独自の入力不足メッセージを表示・解除 |
| `dismiss()` | 失敗表示を閉じて `ready` へ戻します |
| `getState()`、`getRunLog()` | 現在の状態オブジェクト、または実行ログを取得 |
| `dispose()` | カウントダウン停止とリスナー解除 |
| `reportText()` | 現在の失敗のエラーレポート文字列（失敗がなければ空文字）。カード独自の報告フォームに使えます |
| `createTurnUxCore`、`STATUSES`、`chargeOf`、`TURN_TEXT`、`turnLocale`、`TURN_ERRORS`、`errorCode`、`VERSION` | UI なしのコアと補助関数 |

## エラーコード

失敗するとステータスバーに「エラーコード HR-…」の行が加わり、開くとエラー詳細と「エラーレポートをコピー」が出ます。レポートにはコード、失敗したステップと席のラベル、プラットフォームが返したコード、例外メッセージ（短縮）、会話モデル名、コンポーネントのバージョンと時刻だけが入り、ゲームの状態・入力・モデルの返答は入りません。`errorPrefix` で `HR` を独自の接頭辞（A–Z・0–9、8 文字まで）に変えられます。`community/game-barrier` のパネルも同じコードを使います。失敗を表示している間、`getState().error` は `{ key, code, step, actorLabel, raw, reason, sent, name, message, attempts }` です。

| コード | 意味 | 再試行ボタン |
|---|---|---|
| `HR-SAVE-FULL` | このゲームのセーブに次のステップが収まらない | なし |
| `HR-SAVE-WRITE` | 送信前の保存に失敗（頻度制限・ネットワーク） | あり |
| `HR-SLOTS-FULL` | セーブ枠がすべて使用中 | あり（「セーブを見る」も表示。1 つ削除すると自動でもう一度試します） |
| `HR-SLOT-BUSY` | この枠に精算待ちのステップがある | なし |
| `HR-SLOT-UNREADABLE` | 枠を読み込めない（破損、または新しいバージョンで保存） | なし |
| `HR-SAVE-OFF` | セーブ機能が使えない | あり |
| `HR-AI-OFF` | AI 機能（contexts）が使えない | あり |
| `HR-NOT-READY` | ゲーム未読み込み、または未完了のターンが先 | あり |
| `HR-BUSY` | 別のターンか復元が実行中 | あり |
| `HR-SWITCHED` | 送信前に会話が切り替わった | なし |
| `HR-NOT-SENT` | その他の理由で送信前に停止 | あり |
| `HR-NO-CREDITS` | ポイント不足 | あり |
| `HR-STEP-COST` | カードの1ターン設定を超えるポイントが必要 | なし |
| `HR-CHATS-FULL` | この会話の AI キャラクターまたは記録がいっぱい | あり |
| `HR-CONTEXT-FULL` | AI 席の記録が、選んだモデルで読める長さを超えた（イベントストリーム履歴） | なし（「モデルを変更」と、最初からやり直すための「セーブを見る」を表示） |
| `HR-RATE` | 呼び出しが多すぎる（カウントダウン後に再試行） | あり |
| `HR-MODEL-TOOLS` | 現在のモデルはツール非対応 | あり |
| `HR-AI-UNAVAILABLE` | この AI コンテキストが見つからない・無効 | あり |
| `HR-CONFLICT` | このステップがプラットフォームの記録と一致しない | あり |
| `HR-EXPIRED` | このラウンドのバッチが終了・期限切れ | あり |
| `HR-SIGNED-OUT` | ログイン切れ | なし |
| `HR-MSG-NOT-SENT` | メイン会話のステップが送信されなかった | あり |
| `HR-AI-NO-MOVE` | モデルが指定のツールを呼ばなかった | あり |
| `HR-AI-BAD-MOVE` | ツール名・引数・ルール検査で不合格 | あり |
| `HR-AI-TOO-LONG` | 出力が長さに達して切れた | あり |
| `HR-AI-FAILED` | 何も受け取れないまま呼び出しが終わった（タイムアウトかどうかは不明） | あり |
| `HR-AI-CUT-OFF` | 返答の一部を受け取ったところで呼び出しが途切れた | あり |
| `HR-AI-STOPPED` | 呼び出しが停止された：プレイヤーが AI 呼び出しパネルで停止した、または会話を戻す・分岐するときにプラットフォームが停止した。自動では送り直さない | あり |
| `HR-AI-BLOCKED` | コンテンツ規約で停止 | あり |
| `HR-NO-RECORD` | このステップの記録がない（送信の証拠なし） | あり |
| `HR-NETWORK` | サーバーから応答がない。再試行はまずこのステップを確認し、完了していなければ送り直す | あり |
| `HR-UNKNOWN` | 送信済み・結果不明 | あり |
| `HR-CARD-UPDATED` | 失敗後にカードがこのステップを変更 | なし |
| `HR-CARD-ERROR` | カードの計画や引数が受け付けられない | なし |
| `HR-NEWER-SAVE` | 別のページにより新しい進行がある | なし。代わりに「最後のセーブから続ける」（game-core 1.10.0 以降） |
| `HR-SAVE-UNCHECKED` | 進行を確認できない | なし。代わりに「最後のセーブから続ける」（game-core 1.10.0 以降） |
| `HR-SLOT-CHANGED` | 読み込んだ後に別のページがこの枠に保存した | なし |
| `HR-UNSAVED` | 前回のセーブ以降の有料ターンを戻せない | なし（代わりに「セーブから続ける」） |
| `HR-OTHER` | 表にないコード（レポートに元のコード） | あり |

## よくある質問

**ページ読み込み時に自動で通信して未完了ターンを確認しますか？**
しません。読み込み時はローカル状態のみ参照し、プレイヤーが「進行を確認」を押したときだけ通信します。

**`community/game-barrier` と併用するとバーが重なりませんか？**
重なりません。`barrier: true` を渡せばロック表示が重複せず、状態バーのコンテナが `game-barrier` の `root` 内にある限り、`game-barrier` の復元バーが出ているときは自動で下に下がります。

**失敗メッセージは自動で消えますか？**
消えません。プレイヤーが閉じるボタンを押すか、次の操作を始めるまで残ります。

**「スキップ」を押すと状態バーが自動で代打ちしますか？**
いいえ。コンポーネントは代打ちを行いません。`onSkip` を渡さないとボタン自体が表示されず、渡した場合はカード側でルール代行や手番スキップを処理します。

**消費ポイント数をバーに表示しないのはなぜですか？**
消費の記録は上部の「履歴」に一本化しているためです。バーでは消費なしが確定したときだけその旨を伝え、それ以外は「履歴」へ案内します。

**AI が失敗したとき自動で再試行しますか？**
はい。上流エラー、タイムアウト、通信切れ、修正後もツール呼び出しがない場合、状態バーに「再試行中（1 回目）…」と表示して自動で再試行します（既定で最大 2 回）。それでも失敗したときだけ「再試行」「モデルを変更」「スキップ」を表示します。再試行は `game.turn.retry()` を使うため、反映済みの結果が二重に反映されることはなく、各回の実際の使用量どおりに課金されます。`autoRetry: 0` で無効にできます。プレイヤーが停止した呼び出しは自動で再試行しません。修正中の停止は game-core 1.6.0 以降で認識されます。
