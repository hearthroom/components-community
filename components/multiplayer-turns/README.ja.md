# オンラインマルチの手番と秒読み

マルチプレイルームでの順番行動や同時選択を、ルーム共通の時計（`sdk.room.now()`）による締切管理、時間切れ時の自動フォールバック、リード交代時の重複防止、離席中の個人履歴（`myMissedSteps`）、無人放置時の自動一時停止とあわせて制御します。

ターン進行と締切管理のみを担当し、画面は描画しません。待合室や離席サマリー UI には `community/multiplayer-lobby` を併用するか、`snapshot()` から描画してください。

**使う場面**: 制限時間付きの発言・同時投票・秘密選択や、誰も操作していないときに進行を止めたいマルチプレイカード。ターン制のない雑談ルームには不要です。

![マルチプレイの夜ターン画面：各役職の視点ごとに自分の手番と、時間切れで自動選択されるまでの残り秒数を表示します](media/cover.webp)

*マルチプレイの夜ターン画面：各役職の視点ごとに自分の手番と、時間切れで自動選択されるまでの残り秒数を表示します*

## インストール

```sh
hearthroom component add community/multiplayer-turns --dir my-game
hearthroom media manifest my-game
```

カードごとに一度 `rules.json`（`pageMode: "sandbox"` と `game-launch`）、`welcome.md`（`⟦hearthroom-game-launch⟧`）、`assets/game/main.mjs` を接続し、変更後にプレビューします：

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

`hearthroom` CLI の導入は[インストールガイド](https://cli.hearthroom.club/guides/install/)を参照してください。

## 最小例

```js
export async function start({ sdk, use }) {
  const { createRoomTurns } = await use('multiplayer-turns');

  const turns = createRoomTurns({
    sdk,
    secretPicks: true,
    defaultAction: () => ({ choice: 'pass' }),
    onStepComplete: (res) => console.log('Step resolved:', res),
  });

  sdk.stage.open('full');
  const root = sdk.stage.el();
  turns.subscribe((snap) => {
    const sec = Math.ceil((snap.remainingMs?.() ?? 0) / 1000);
    root.textContent = `Step ${snap.stepId ?? '-'} · ${snap.status} · ${sec}s · missed ${snap.myMissedSteps.length}`;
  });

  if (sdk.capabilities?.().rooms && sdk.room.info() && sdk.room.lead.get()?.self) {
    await turns.startStep({
      mode: 'simultaneous',
      actors: [{ id: 'p1', memberId: sdk.room.info().self }, { id: 'p2', memberId: null }],
      durationMs: 30_000,
    });
  }
}
```

## API

### `createRoomTurns(options)`

| オプション | 既定値 | 説明 |
|---|---|---|
| `sdk` | 必須 | サンドボックス SDK（`protocol >= 2`、`capabilities().rooms === true`）。 |
| `hiddenInfo` | `false` | `hideOffline: true` を有効にし、時間切れや代行を公開状態から隠します。 |
| `secretPicks` | `false` | 確定まで各プレイヤーの選択を非公開にします。 |
| `defaultAction` | `() => null` | 時間切れ時にリードが適用する既定行動。 |
| `idleRoundsBeforePause` | `1` | 人間の操作がゼロのラウンドが続いた際に一時停止するまでの回数（`null`/`0` で無効）。 |
| `idlePromptMs` | `15000` | 一時停止前の確認表示時間（ミリ秒）。 |
| `onStepComplete` | — | ステップ確定時のコールバック。 |
| `keyPrefix` | `'turns'` | ルームデータキー接頭辞（`DEFAULT_KEY_PREFIX`）。 |

### 主なメソッド

| メソッド | 呼び出し元 | 説明 |
|---|---|---|
| `snapshot()` | 全員 | プレイヤー安全な状態（`stepId`、`status`、`deadlineAt`、`remainingMs(at?)`、`myMissedSteps`、`idleStatus`、`paused`、`canResume`）。 |
| `leadState()` | リードのみ | 実際の `sources` を含むリード端末上の完全な状態（非リードは `null`）。 |
| `startStep(spec)` | リードのみ | `'sequential'` または `'simultaneous'` ステップを開始。一時停止中は `ROOM_PAUSED`。 |
| `submit(action, opts?)` | 行動者 | `to: 'lead'` で選択を送信。 |
| `submitForAi(actorId, action, opts?)` | リードのみ | 代行席の行動を送信。一時停止中は `ROOM_PAUSED`。 |
| `completeRound()` / `updateActorOwner()` | リードのみ | ラウンド終了判定とステップ途中の担当切替。 |
| `resume()` | 参加者全員 | 誰が押したかを明かさず一時停止を解除。 |
| `clearRecap()` / `reset()` / `tick()` / `subscribe(fn)` / `destroy()` | 各種 | 履歴消去・初期化・進行・購読・破棄。 |

## エラー処理

| コード | 原因と対処 |
|---|---|
| `NOT_IN_ROOM` | 入室前またはルーム終了後。`sdk.room.info()` を確認してください。 |
| `NOT_ALLOWED` | 非リードが `startStep()` や `submitForAi()` を呼び出しました。 |
| `ROOM_PAUSED` | 一時停止中にステップ開始や代行送信を行いました。`resume()` を待ってください。 |

## 制限とよくある質問

**締切直前にリードが切断されるとタイマーはリセットされますか？**
いいえ。新しいリードが同じ `deadlineAt` を引き継ぎ、`ifVersion` で重複実行を防ぎながら確定します。

**送信した瞬間に切断され、再接続したときには締切を過ぎていた場合は？**
そのステップはすでに時間切れまたは代行で確定しており、リードが本人専用の `myMissedSteps` に `{ reason: 'missed-deadline', lateSubmit: true, attemptedAction }` を記録します。画面から間に合わなかった旨を案内できます。

**人間操作を `turns.submit` ではなく `sdk.room.send` で直接送る場合は？**
`idleRoundsBeforePause: null` を指定して自動一時停止を無効にしてください。
