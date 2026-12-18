# AI 待機演出・エラー復旧

`community/wait-stage` は、AI の応答を待つ 2〜30 秒のあいだをフェーズ案内（`preparing` / `summarizing` / `thinking` / `writing`）、3 秒以降の経過秒数、掛け合いセリフのローテーション、クリックできるミニ演出に変える待機ステージです。全画面やオーバーレイ型のカードで生成が失敗したときは、公式の復旧ボタン（再試行・モデル切替・回線切替など）をそのまま画面内に出し、タップ時に `sdk.generation.act` を同期呼び出しします。

待機中の演出と操作はすべてローカルのみで動き、AI を呼ばず `game-core` の状態や乱数にも触れません。配色はライト／ダークテーマに追従し、5 言語（繁・簡・英・日・韓）を内蔵しています。

**使いどころ**：通常のチャット欄を覆うビジュアルノベル（ADV）、チャット埋め込みミニゲーム、全画面 AI ゲームで、待機時間を楽しく埋めつつ失敗時の復旧を完結させたいときに適しています。すでに `official/game-core` と `community/game-turn-ux` を使うカードでは、復旧ボタンを自動で `community/game-turn-ux` へ譲って待機演出のみを担当します。待機演出なしで 1 行のターン状態バーだけ欲しい場合は `community/game-turn-ux` だけで十分です。

![community/wait-stage で描画した AI 待機ステージの画面](media/preview.webp)

*`community/wait-stage` で描画した AI 待機ステージ（要約フェーズの経過秒数・カスタム演出枠・掛け合い・ローカル操作）*

## インストール

```sh
hearthroom component add community/wait-stage --dir my-card
hearthroom media manifest my-card
```

2 行目のあと、アセットマニフェストで `dist/index.mjs` に短いキー名（例：`wait-stage`）を割り当ててください。

## 最小サンプル

```js
const { createWaitStage } = await import(url('wait-stage'));

const waitStage = createWaitStage({
  sdk,
  banters: {
    default: ['艦橋で通信を確認中…', 'やかんから湯気が立っています。'],
    summarizing: ['これまでの章を要約しています。長い物語ほど少し時間がかかります。'],
  },
  interactions: [
    { id: 'cheer', label: '仲間を応援', reply: '仲間が笑顔で手を振ってくれました！' },
    { id: 'tea', label: 'お茶を淹れる', reply: '温かいお茶が入りました。' },
  ],
});

const unmount = waitStage.mount(document.querySelector('#wait-slot'), {
  mode: 'card',
});

// 任意：送信直後にローカル反応を先出しする場合：
// waitStage.start('preparing', { preview: '判定成功！艦橋が沸き立っています…', previewMs: 2200 });

// 離脱時の後片付け：
// unmount(); waitStage.dispose();
```

## API

### `createWaitStage(options)`

待機ステージコントローラを作成し、凍結されたオブジェクトを返します。

| オプション | 必須 | 既定値 | 説明 |
|---|---|---|---|
| `sdk` | いいえ | `null` | `sdk.generation.get()` と `generation:phase` / `generation:outcome` / `conversation:switch` / `dispose` を自動購読 |
| `game` | いいえ | `null` | 任意の `official/game-core` インスタンス。`state` や `rng` に触れず `turn:step` / `turn:done` / `turn:needs-attention` を反映。渡した場合は `recovery: 'auto'` により復旧ボタンを自動で無効化し、`community/game-turn-ux` へ委譲 |
| `recovery` | いいえ | `'auto'` | 失敗復旧ボタンを `wait-stage` で描画するか：`false` で待機演出のみ；`'auto'` は `game` 指定時または同一ドキュメントに `.hr-turn-bar`（`community/game-turn-ux`）が存在する場合に自動で譲り、二重表示を防ぐ |
| `locale`、`copy` | いいえ | 自動 | 言語の固定や `WAIT_TEXT` の文言上書き |
| `elapsedThresholdSec` | いいえ | `3` | 経過秒数を表示し始めるまでの秒数 |
| `rotateMs` | いいえ | `3800` | 待機セリフを切り替える間隔（ミリ秒） |
| `banters` | いいえ | `[]` | セリフ配列、またはフェーズ別マップ（`default`、`preparing`、`summarizing`、`thinking`、`writing`） |
| `interactions` | いいえ | `[]` | 待機中に押せるローカルミニ操作（`{ id, label, reply?, onTap? }`） |
| `onStateChange(state)` | いいえ | — | フェーズ・秒数・セリフ・操作結果・失敗情報の変化時に呼ばれる |
| `onInteraction(item, ctx)` | いいえ | — | ミニ操作が押されたときに呼ばれる |

### メソッドとエクスポート

| メンバー | 説明 |
|---|---|
| `mount(container, { mode?, renderSlot? })` | 待機 UI（`'card'` / `'overlay'` / `'bar'`）と任意の演出スロットを描画し、解除関数を返す |
| `start(phase?, { since?, preview?, previewMs?, actorLabel? })` | 手動で待機状態へ入る（送信直後の先行演出に最適） |
| `setPhase(phase, since?)` / `stop()` | フェーズ切替または `idle` へ戻して非表示 |
| `setPreview(text, durationMs?)` | 一定時間だけ先行反応を表示したのちローテーションへ戻す |
| `setOutcome(outcome)` / `dismissOutcome()` | プラットフォームの失敗復旧カードを表示／閉じる |
| `nextBanter()` / `triggerInteraction(id)` | 次のセリフへ送る／ローカル操作を実行 |
| `act(action)` | クリック内で `sdk.generation.act(action)` を同期実行し、拒否コードを分かりやすい文言へ変換 |
| `getState()` / `dispose()` | 現在状態の取得またはタイマー・購読の解放 |
| `createWaitStageCore`、`WAIT_PHASES`、`WAIT_TEXT`、`waitLocale`、`phaseCopy`、`mapActionError` | ヘッドレスコアと言語ヘルパー |

## よくある質問

**`community/game-turn-ux` と併用するとき、復旧ボタンはどちらが出しますか？**
単一オーナー原則：`official/game-core` と `community/game-turn-ux` を使うカードでは、**失敗復旧ボタンは `community/game-turn-ux`（および `community/game-barrier`）が担当**し、`community/wait-stage` は待機中の演出のみを行います。既定の `recovery: 'auto'` では `{ game }` を渡すか同一画面に `.hr-turn-bar` があると復旧ボタンを自動抑止する（明示的に `recovery: false` も指定可）ため、再試行ボタンが二重に出て 1 分 3 回の上限を消費する事故を防ぎます。`game-core` を使わないメイン会話 ADV カードでは `community/wait-stage` が公式復旧ボタンを担当します。

**なぜ復旧ボタンはクリック内で同期的に `sdk.generation.act` を呼ぶ必要があるのですか？**
プラットフォームはユーザーの直接クリック以外からの `sdk.generation.act` を `UNAUTHORIZED` で拒否します。本コンポーネントは `await` を挟まず同期呼び出しし、実行中の連打も防いで 1 分 3 回の制限を守ります。
