# 会話・ルール状態同期

このコンポーネント（`community/chat-state-sync`）は、チャット側の変数とコード側のルール台帳を同期し、巻き戻し・分岐・再生成・会話切替が起きても数値がずれないように保ちます。`variables.json`（カードのチャット変数領域。通常形式と MVU 形式の両方に対応）、`[status]` ブロック（AI 応答内の構造化ステータス表記）、`sdk.state` からモデル側の項目を読み取りつつ、体力・所持品・クエスト進行などの確定ルールはコード側で管理します。`revision` 固定の履歴ページ読み込み、1 キー 64 KiB 以内の保存枠管理、会話切替時の書き込みドレインまで自動で処理します。

宣言した項目ごとに管理者は 1 つだけです。`'code'` 項目はスクリプト（`applyOps` または `applyCodePatch`）からのみ変更でき、`'model'` 項目は会話の流れに追従します。AI 応答が `'code'` 項目を上書きしようとした場合は自動でブロックして通知し、台帳を守ります。

**使いどころ**：AI の会話演出とプログラム側のルール台帳（`community/rpg-sheet-kit` など）を同じタイムラインで併用するテキスト冒険や TRPG カードに向いています。全画面コマンド駆動のゲームには `official/game-core`、ビジュアルノベルのページしおりには `community/adv-kit` を選んでください。チャット本文と `variables.json` だけで完結し、確定ルール台帳を持たないカードには不要です。

![community/chat-state-sync で動作する会話・ルール状態同期デモ画面](media/demo-preview.webp)

*`community/chat-state-sync` で動作する会話・ルール状態同期デモ画面*

## インストール

```sh
hearthroom component add community/chat-state-sync --dir my-game
hearthroom media manifest my-game
```

ファイルは `assets/components/community/chat-state-sync@<バージョン>/` に配置されます。素材マニフェストで `dist/index.mjs` に `chat-state-sync` のような短いキー名を付けておくと、将来のアップデートでコードを書き換えずに済みます。

## 最小サンプル

```js
const { createChatStateSync } = await import(url('chat-state-sync'));

const sync = createChatStateSync({
  sdk: window.sdk,
  schema: {
    hp: { owner: 'code', initial: 20, min: 0, max: 20, aliases: ['体力'] },
    clues: { owner: 'code', initial: () => [] },
    mood: { owner: 'model', initial: '平静', aliases: ['気分'] },
    location: { owner: 'model', initial: 'ロビー', aliases: ['場所'] },
  },
  onViolation(v) {
    console.warn('権限外の更新をブロック:', v.key, v.reason);
  },
});

sync.onChange((state, meta) => {
  renderHud(state, meta);
});

await sync.start();

// コード側項目を原子更新。idempotencyKey を付けると再マウント時の二重適用を防げます:
sync.applyOps([
  { op: 'add', path: 'hp', delta: -4 },
  { op: 'push', path: 'clues', value: 'copper-key', unique: true },
], { idempotencyKey: 'turn-drawer-trap' });
```

`url(key)` はカードの素材マニフェストから URL を解決します。

### `community/rpg-sheet-kit` との連携

```js
const { createRpgSheet, parseSheetOpsBlock } = await import(url('rpg-sheet-kit'));
const { createChatStateSync, createRpgSheetAdapter } = await import(url('chat-state-sync'));

const sheet = createRpgSheet(initialSheetData);
const sync = createChatStateSync({
  sdk: window.sdk,
  adapter: createRpgSheetAdapter(sheet, { field: 'sheet' }),
  schema: {
    sheet: { owner: 'code', initial: () => sheet.getSnapshot() },
    mood: { owner: 'model', initial: '平静', aliases: ['気分'] },
  },
});

await sync.start();

const parsed = parseSheetOpsBlock(aiReplyText);
sync.applyOps([
  ...parsed.ops,
  { op: 'item.consume', id: 'tonic', qty: 1 },
  { op: 'stat.adjust', id: 'san', delta: 6 },
  { op: 'quest.advanceStep', id: 'cellar' },
], { idempotencyKey: 'use-tonic-3' });

// 公開項目とネタバレ防止サマリーのみ取得（private: true は自動除外）
const publicSlice = sync.getPublicState();
```

## API

### `createChatStateSync(options)`

プラットフォーム SDK と項目所有権スキーマに紐づく状態同期コントローラーを作成します。

| パラメータ | 必須 | 説明 |
|---|---|---|
| `sdk` | はい | ゲーム環境から渡される SDK オブジェクト（`sdk.history`、`sdk.save`、任意で `sdk.state`） |
| `schema` | はい | 項目ごとの所有権定義 `{ owner: 'code' \| 'model', initial, aliases?, min?, max?, private?, syncToState?, validate? }` |
| `adapter` | いいえ | `createRpgSheetAdapter(sheet, opts?)` で作成したシート連携アダプター |
| `saveKey` | いいえ | 保存先 `sdk.save` キー名。既定は `DEFAULT_SAVE_KEY`（`'chat_state_sync'`） |
| `maxBytes` | いいえ | チェックポイント保存枠の上限バイト数。既定は `DEFAULT_MAX_BYTES`（`58000`） |
| `debounceMs` | いいえ | スナップショット書き込みのデバウンス間隔（ミリ秒） |
| `statusBlock` | いいえ | `[status]` 解析設定。`false` で応答ブロック解析を無効化 |
| `onViolation` | いいえ | AI 応答が `'code'` 項目を書き換えようとした等の権限違反時に呼ばれるコールバック |

### 返却オブジェクトのメソッド

| メソッド | 説明 |
|---|---|
| `start()` | `sdk.history.onChange` と SDK イベントを購読したうえで初回同期を実行 |
| `syncNow()` | `revision` 固定で履歴スナップショットを取得し、コード・モデル状態を再同期 |
| `getState()` | コード側とモデル側を統合した状態のコピーを取得 |
| `getCodeState()`, `getModelState()` | `'code'` または `'model'` の項目のみを取得 |
| `getPublicState()` | ネタバレ防止済みの公開状態を取得（`private: true` を除外し、シート連携時は `sheet.getPublicSummary()` を使用） |
| `getMeta()` | 同期メタ情報（`status`、`transition`、`revision`、`anchorOrder`、`bucketBytes`、`violationsCount` など）を取得 |
| `applyOps(ops, opts?)` | `set`・`add`/`delta`・`push`・`remove`・`merge`・`delete`・独自 `opHandlers`・`rpg-sheet-kit` 操作を原子適用（`idempotencyKey`・`opOptions` 対応） |
| `applyCodePatch(patch, opts?)` | `'code'` 項目を直接更新。`'model'` や未宣言キーは拒否 |
| `ingestModelState(input)` | 通常／MVU オブジェクトまたは `[status]` ブロック付きテキストを手動取り込み |
| `checkpoint()`, `flush()` | 現在のチェックポイントを即時保存、または保留中の `sdk.save` 書き込みを完了させる |
| `onChange(fn)` | 状態・遷移の変更を購読し、解除関数を返す |
| `dispose()` | リスナーを解除し、現在の所有トークンを安全に解放 |

### 補助エクスポート

| エクスポート | 説明 |
|---|---|
| `defineOwnership(schema)` | 単一所有権・エイリアス・上下限を検証し、非公開カードキー（`FORBIDDEN_PRIVATE_KEYS`）を拒否 |
| `createRpgSheetAdapter(sheet, { field?, opOptions? })` | `community/rpg-sheet-kit` 向けゼロ依存アダプター。`sheet.applyOps()` に一括委譲し、失敗時ロールバックと巻き戻し・分岐・再生成時の自動復元を提供 |
| `applyStateOps(state, ownership, ops, opts?)` | コード側状態操作の純粋な原子評価関数 |
| `readHistorySnapshot(history, opts?)` | `revision` 固定ページングと境界再検証・`HISTORY_STALE`/`HISTORY_LIMIT` 再試行付き履歴リーダー |
| `createSnapshotStore(opts?)` | 1 キー・64 KiB 枠内で LRU 退避する直列化スナップショットストア |
| `parseStatusBlock(text, opts?)`, `extractVariablesData(raw, opts?)` | `[status]` ブロックおよび `variables.json`（`plain`/`mvu`）パーサー |

## よくある質問

**AI が `[status]` ブロックや `variables.json` 経由で `'code'` 項目を上書きできますか？**
できません。すべてのモデル取り込み経路でホワイトリスト検証が働き、権限外の項目は破棄されて `onViolation` に通知されます。

**`archive.fork()` で分岐したとき、親会話の台帳はどう引き継がれますか？**
スナップショットはハッシュ済みの `(conversation, message, contentVersion)` と本文プレフィックスの `chainHash` の両方で索引されます。新規分岐にまだ固有スナップショットがない場合は親プレフィックスから自動継承し、オープニングのみ共通する新規プレイは独立して初期化されます。

**プレイヤーが巻き戻しや最新応答の再生成を行うとどうなりますか？**
巻き戻しでは対象メッセージ時点の台帳スナップショットに戻し、不要になった未来チェックポイントを整理します。再生成では破棄された応答の操作を 1 ターン前へきれいに戻してから、新しい応答のモデル項目を反映します。

**`sdk.save` のキー数と容量はどれくらい使いますか？**
10 個ある `sdk.save` キーのうち 1 個（既定 `chat_state_sync`）だけを使い、全体を `58000` バイト以内（64 KiB 上限内）に収めます。上限に近づくと最も古く遊ばれた別会話から順に退避し、現在アクティブな最新地点は退避しません。

**カードの非公開設定を読んだり、生の会話 ID を保存したりしますか？**
しません。`definition`・`lorebook`・`worldbook`・`regex`・`systemPrompt`・`secretTruth` などの非公開キーは拒否され、会話 ID やメッセージ ID は保存前にすべてハッシュ化されます。AI 呼び出しも行いません。

**なぜスクリプトを素材マニフェスト経由で読み込むのですか？**
マニフェスト経由にしておくと、素材をサイト内ライブラリに置いても GitHub でホストしても同じカードがそのまま動きます。
