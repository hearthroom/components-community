# マルチAI 独立記憶

このコンポーネント（`community/multi-context-table`）は、複数の AI キャラクターを同じテーブルに着かせ、それぞれが「自分の知るべきこと」だけを把握したまま順番に発言・行動できるようにします。人狼の夜会話、オークションの伏せ札、交渉の裏条件、宮廷劇の暗躍などでも情報が他席へ混ざらず、終局後には各 AI が何を考え何を知っていたかを席ごとに振り返れます。

内部では各 AI 席がそれぞれ独立して宣言した context（`history: "append"`）と対局ごとの `instanceKey` を使い、手番では自分のチャンネル許可リストに含まれる新着イベントだけを受け取ります。状態はすべて純粋な JSON なので、`community/game-core` の状態へそのまま保存し、コマンドの `apply(draft)` 内で直接更新できます。セーブ復元とリプレイに対応しており、画面描画や外部通信は行いません。

**使いどころ**：2 人以上の AI キャラが各自の秘密や陣営チャットを持ち、順番に判断したり終局後に記憶を振り返ったりするカードに向いています。`community/game-core`、`community/game-turn-ux`、`community/ai-player-roster` と組み合わせて使えます。すべての情報が公開されているカードや、共有 AI コンテキスト 1 つだけのカードには不要です。

![community/multi-context-table で公開イベントを共有しつつ各 AI 席の秘密記憶を分離する構成](media/cover.webp)

*`community/multi-context-table` で公開イベントを共有しつつ各 AI 席の秘密記憶を分離する構成*

## インストール

```sh
hearthroom component add community/multi-context-table --dir my-game
hearthroom media manifest my-game
```

`community/game-core` も一緒に入ります。2 行目の実行後、素材マニフェストで `dist/index.mjs` に短いキー名（例：`table`）を付けてください。

## 最小サンプル

```js
const {
  createTableState,
  attachTable,
  defineTableStep,
  deriveRunId,
  validateSeatTarget,
  assertAllStepsIsolated,
} = await import(url('table'));

const def = {
  id: 'werewolf-demo',
  saveVersion: 1,
  requires: ['contexts', 'cardTools', 'saves'],
  initial(seed) {
    const table = createTableState({
      runId: deriveRunId(seed, 1),
      seats: [
        { seatId: 'seat_1', isHuman: true, channels: ['public'], label: 'あなた' },
        { seatId: 'seat_2', isHuman: false, contextId: 'ai_1', channels: ['public', 'private:seat_2'], label: '占い師' },
        { seatId: 'seat_5', isHuman: false, contextId: 'ai_4', channels: ['public', 'wolves', 'private:seat_5'], label: '人狼' },
      ],
    });
    return { round: 1, matchNo: 1, seed, table };
  },
  project(state) {
    return attachTable(state.table).publicView();
  },
  commands: {
    begin_turn: {
      description: 'Bind the acting AI seat before running its step',
      schema: { type: 'object', required: ['actor'], additionalProperties: false, properties: { actor: { type: 'string' } } },
      sources: ['system'],
      apply(draft, args) {
        attachTable(draft.table).beginSeatTurn(args.actor);
        return [{ type: 'turn:bound', actor: args.actor }];
      },
    },
    night_act: {
      description: 'Record the active AI seat night decision',
      schema: { type: 'object', required: ['target'], additionalProperties: false, properties: { target: { type: ['string', 'null'] }, privateNote: { type: 'string' } } },
      sources: ['model'],
      apply(draft, args, ctx) {
        const t = attachTable(draft.table);
        const actor = t.requireActiveSeat();
        const allowed = t.getAliveSeats().map((s) => s.seatId);
        const checked = validateSeatTarget(args.target, allowed, {
          selfSeatId: actor,
          excludeSelf: true,
          rng: ctx.rng,
        });
        if (args.privateNote) {
          t.pushThought(actor, { round: draft.round, phase: 'night', text: args.privateNote, target: checked.target });
        }
        t.endSeatTurn({ advanceCursor: true });
        return [{ type: 'night:acted', seatId: actor }];
      },
    },
    night_fallback: {
      description: 'Fallback on failed AI turn without advancing the cursor',
      schema: { type: 'object', additionalProperties: false, properties: {} },
      sources: ['system'],
      apply(draft, _args, ctx) {
        const t = attachTable(draft.table);
        const actor = t.getActiveSeat();
        if (actor) {
          validateSeatTarget(null, t.getAliveSeats().map((s) => s.seatId), { selfSeatId: actor, excludeSelf: true, rng: ctx.rng });
        }
        t.endSeatTurn({ advanceCursor: false });
        return [{ type: 'night:fallback', seatId: actor }];
      },
    },
  },
  steps: {
    wolf_night: defineTableStep({
      context: 'ai_4',
      tool: 'night_act',
      purpose: 'wolf_night',
      extraVars: (state) => ({ round: state.round }),
      fallback: () => ({ name: 'night_fallback', args: {} }),
    }),
  },
};

assertAllStepsIsolated(def.steps);

// community/game-turn-ux で手番を実行する例：
game.dispatch('begin_turn', { actor: 'seat_5' }, { source: 'system' });
const table = attachTable(game.state.table);
await turnUx.execute([table.buildTurnStep('seat_5', { step: 'wolf_night' })]);
```

## 入力方式とプロンプトキャッシュ

- **差分（既定、`input: 'delta'`）**：context は `history: "append"`。毎回、その席がまだ見ていないイベントだけを送り、席ごとの履歴はプラットフォームが保持します。
- **スナップショット（`input: 'snapshot'`）**：context は `history: "none"`。毎回、その席が今回の対局で見られる記録をすべて送ります。席が複数のツール（夜の行動、発言、投票）を使う場合はこちらを推奨します。プラットフォームは各ステップのツールだけを送るため、差分の履歴はツールが変わるたびにキャッシュが効かなくなります。

- **カードストリーム（`input: 'channel'`、1.4.0、`community/game-core` 1.3.0 と併用）**：テーブルが会話のカードストリームにイベントを記録し、各 AI 席の記憶はプラットフォーム側に置かれます。セーブにゲームのコピーは入らず、テーブルが要約や削除をすることもなく、セーブをロードすれば全席がその時点に戻ります。[カードストリーム](#カードストリーム)を参照してください。

スナップショットは `brief`（対局中変わらない：役職、人物設定、ルール）、`chronicle`（見えるイベント、追記のみ）、`now`（毎ターン変わる：タスク、生存席、新しい行数 `unseen`）の順に組み立てられます。プラットフォームは送信前に入力のキーを並べ替えますが、この 3 つの最上位キーはこの順に並び、作者のキーはその内側に入るため前に割り込みません。同じ席の次のリクエストは前回と同じ先頭から始まり、プロンプトキャッシュ対応の回線ではその部分がキャッシュ価格で課金されます。古いイベントが削除されるとき、記録の先頭は 24 件ごとにしか動かず、`now.olderOmitted` で示されます。設定は不要です。

```js
steps[`speak_${ctx}`] = defineTableStep({
  context: ctx, tool: 'day_speak', purpose: 'An AI seat speaks', input: 'snapshot',
  brief: (s, _input, { seatId }) => ({ role: s.roles[seatId], persona: s.personas[seatId] }),
  now: (s) => ({ task: 'speak', day: s.day }),
});
```

## カードストリーム

`createTableState({ runId, seats, channel: true })` でテーブルを作り、ゲーム定義に `channel: tableChannel()` を渡します。AI を呼ぶたびに、`game-core` がストリームにまだないイベントを書き込みます。セーブ、ロード、新規ゲーム、削除では、それぞれストリームの固定、復元、初期化、固定の解除を行います。ホストにストリームがない場合（`sdk.capabilities().channels` が false）、そのステップは `withoutChannel`（既定は `'delta'`）に戻ります。

- AI 席ごとに固有の `contextId` が必要です（席ごとに宣言を 1 つ、`public` は不可）。ロードや新規ゲームをまたいでも同じインスタンスを使い続けます。ストリームのテーブルに置ける AI 席は最大 16 です。
- 記録時にすべての AI 席が見られたイベントは audience `["public"]` で、それ以外のイベントは見られた AI 席の context id で送られます。そのため各席の宣言は `history: { from: "channel", select: { audience: ["public", "<its id>"] }, render: "{{text}}" }` と `assembly: "platform"` になり、`fold` は付けません。
- 各イベントのテキストは、`row`（既定は `defaultChronicleRow`）が作る JSON 1 行、または `row` が返す文字列で、2,048 バイトで切り詰められます。
- `table.pushBrief(seatId, brief)` は、その席の役職と人物設定を非公開イベントとして 1 件渡します。brief は削除されないので、新しいストリームにも再度渡されます。
- `resetRun` は次の対局を始め、ストリームもそこから新しくなります。ロードに備えて、例のとおり定義に `branch` を渡してください。ホストにストリームがない場合も、`rotate: !channels` で各席が新しいインスタンスに移ります。
- テーブル自身の `events` は画面とルール判定（`publicView`、`getVotes`）のために残り、これまでどおり `limits` に従います。各席の記憶ではなくなります。これらはテーブルを通って送り出されます。次の AI 呼び出しの前に削除されたイベントはストリームに届かず、テキストは `maxTextChars`（既定 240）で切り詰められます。AI の 2 回の呼び出しの間の 1 ラウンド分が収まるよう `limits` を設定してください。たとえばプレイヤーの発言が 500 文字なら `{ maxTextChars: 600, maxStateBytes: 48000 }` です。
- プラットフォームはストリームの履歴を圧縮しません。席の履歴が `contextBudget` に収まらなくなると、課金の前に拒否されます（`game-core` はその行に `reason: 'context_full'` を付けます）。最も長い対局に合わせて `contextBudget` を決めてください。
```js
const definition = {
  // ...
  initial: (seed) => ({ table: createTableState({ runId: deriveRunId(seed), seats, channel: true }) }),
  channel: tableChannel({ row: (e) => `D${e.round} ${e.phase} ${e.from}: ${e.text}` }),
  branch: (state, { execution, channels }) => {
    attachTable(state.table).branchRun(deriveRunId(execution), { rotate: !channels });
    return state;
  },
  steps: {
    speak_ai_1: defineTableStep({ seatId: 's3', context: 'ai_1', tool: 'day_speak', purpose: 'speak',
      input: 'channel', now: (s) => ({ task: 'speak', day: s.day }) }),
  },
};
```

## API

### 状態の作成と接続

| 関数 | 説明 |
|---|---|
| `createTableState({ runId, seats, limits?, channel? })` | `game-core` の `initial(seed)` にそのまま置ける純粋な JSON の `TableState` を生成します。`channel: true` でカードストリームに記録します |
| `attachTable(tableState)` | 既存の `TableState` または `apply(draft)` のドラフトに直接接続して操作します |
| `createMultiContextTable(configOrState)` | 設定オブジェクトから新規作成、または既存の `TableState` に接続します |
| `restoreMultiContextTable(snapshot)` | 保存済みの `TableSnapshot` を複製・検証（席・カーソル・個別チャンネル権限を確認）し、新しい操作ハンドルを返します |

### テーブルメソッド

| メンバー | 説明 |
|---|---|
| `pushEvent(event)` | イベント（`round`、`phase`、`channel`、`speaker`、`text`、任意の `kind`、`target`、`visibleTo`、`action`）を記録し、書き込み時点で閲覧できる席を固定します |
| `pushBrief(seatId, brief)` | ストリームのテーブル用：その席の非公開 brief（オブジェクトまたは文字列、最大 2,048 バイト）。削除されません |
| `channelOutbox(afterSeq, { row?, at? })` | ストリームのテーブル用：テーブルの seq が `afterSeq` より後のイベントを `sdk.channel.append` のイベントとして返し、`seqs`、`ids`、`through`、`tail` を添えます。`stale` は、`at` が指す行をテーブルがもう持っていない（別の対局、または状態が置き換わった）ことを示します。`game-core` が `tableChannel()` 経由で呼びます |
| `pushThought(seatId, { round, phase, text, target?, action? })` | `seatId` 本人だけに見える夜のメモを `private:<seatId>` に記録します。他席の差分や振り返りには入りません |
| `recordVote({ round, phase?, voter, target, text?, privateReason? })` | 公開投票（`voter -> target`、棄権は `null`。生存確認は先に `validateSeatTarget` で行います）を記録し、必要に応じて投票者本人のみの理由も残します |
| `getVotes(round?)` | 指定ラウンド（省略時は全ラウンド）の公開投票一覧 `[{ seq, round, phase, voter, target, text }]` を返します |
| `getVisibleDelta(seatId)` | 前回カーソル以降に `seatId` へ届いた新着イベントだけを返します（脱落席は空配列です） |
| `recordTurnCursor(seatId, lastSeenSeq, { source })` | `seatId` の既読カーソルを閲覧できる範囲内で単調に前へ進めます（`source` は必須で、`'model'` のときだけ進めます） |
| `beginSeatTurn(seatId)`、`getActiveSeat()`、`requireActiveSeat()`、`endSeatTurn({ advanceCursor? })`、`advanceCursor(seatId)` | 現在の行動 AI 席を状態に固定して他席のなりすましを防ぎ、モデル確定時だけカーソルを進めます（フォールバック時は `advanceCursor: false` を指定します）。手番中に自席が脱落した場合や未固定フォールバック時も `endSeatTurn` は静かに終了します |
| `buildVars(seatId, extra?)` | `seatId`・`runId`・`instanceKey`・`alive`・`aliveSeats`・`cursor`・`lastSeenSeq`・`evictedThroughSeq`・`deltaTruncated`・`delta` と任意の `extra` をまとめた純粋 JSON の `vars` を作ります（作者の非公開設定キーや危険なプロトタイプキーを拒否します） |
| `buildSeatInput(seatId, { brief?, now?, row?, chronicleStep? })` | スナップショット入力 `{ brief, chronicle, now }` を組み立てます。`chronicle` はその席が見られるイベント（脱落席は脱落まで、`row` で各行の項目を指定可）、`now` には `alive`、`aliveSeats`、`unseen` が付きます。作者の非公開キーはここでも拒否します |
| `buildTurnStep(seatId, { step, input?, actorLabel? })` | `community/game-turn-ux` と `game.turn.run` 用の `{ step, input?, instance, actorLabel }` を生成します。人間席・脱落席はエラーになります |
| `getPrivateTranscript(seatId, opts?)` | 終局後の記憶振り返り向けに、`seatId` が閲覧できたイベントを時系列で返します（脱落席は脱落時点までです）。`opts`：`privateOnly`、`kinds`、`round`、`phase` |
| `publicView()` | 公開イベント・公開投票・席の生存状態だけを返す読み取り専用ビューです。画面表示や `game-core` の `project(state)` に安全に渡せます |
| `eliminateSeat(seatId)` | 席を脱落済みにします。以降の差分配信と手番生成を止め、脱落前までの振り返りを保持します |
| `setSeatChannels(seatId, channels)` | 今後のイベントに対するチャンネル許可リストを更新します（過去イベントへ遡っては公開されません） |
| `resetRun(newRunId, newSeats?)` | 新しい `runId` で新規対局を始め、イベントとカーソルを初期化して全 AI 席の `instanceKey` を差し替えます（ストリームのテーブルはインスタンスを維持します） |
| `branchRun(newRunId, { rotate? })` | セーブをロードした後、新しい `runId` で同じ対局を続けます。イベントは残し、各 AI 席に新しい `instanceKey` を与えてカーソルを戻すので、席は見えるイベントを受け取り直し、ロードで置き換わったターンは引き継ぎません。game-core の `definition.branch` から呼びます。ストリームのテーブルは新しい `runId` だけを取り込み（各席はストリームに従います）、`rotate: true` を渡したときだけ差し替えます。game-core の `branch` からは `rotate: !channels` を渡します |
| `snapshot()`、`restore(snapshot)` | 純粋 JSON スナップショットを書き出し／復元します |
| `getSeat(seatId)`、`getSeats()`、`getAliveSeats()`、`getInstanceKey(seatId)`、`getCursor(seatId)`、`getRunId()`、`getEvictedThroughSeq()`、`validateSeatTarget(...)` | 読み取り専用ゲッターと、生存席に紐づく対象チェックです |

### 単体ヘルパー

| エクスポート | 説明 |
|---|---|
| `tableChannel({ selectTable?, row? })` | ストリームのテーブル用の `game-core` `definition.channel` です |
| `defineTableStep(options)` | `input: 'snapshot'` では `brief` と `now` を渡し、`vars` は `buildSeatInput` が作ります。`input: 'channel'` では `vars` は `now` に `seatId`、`alive`、`aliveSeats` を加えたもので、ホストにストリームがなければ `withoutChannel` を使います。`channel: 'context'` と `replay: 'none'` を固定した `game-core` の `StepDef` を組み立てます（単一ステップで `seatId` 省略時は `activeSeat` を参照し、複数ステップの `game.turn.plan([stepA, stepB])` では各ステップに `seatId` を明示します。`fallback` は未固定でもエラーを出さず降格します） |
| `deriveRunId(seed, matchNo?)` | `seed` と対局回数から決定論的に `runId` を生成し、新規対局での衝突を防ぎます |
| `redactTableState(tableState)` | `attachTable(tableState).publicView()` を単体で呼び出します |
| `validateSeatTarget(target, allowedSeatIds, options?)` | 生存・自分除外・許可リストを確認し、無効値やタイムアウト時は `ctx.rng`（または棄権／先頭）で結果を補完します |
| `seatsFromRoster(rosterState, { runId?, channelsForSeat? })` | `community/ai-player-roster` の `getState()` を `TableSeatConfig[]` に変換します（空席を除外し、`promptVars` はコピーしません） |
| `assertContextConfig(contextDecl, stepDef?)`、`assertAllStepsIsolated(steps)` | テストで `history`（差分ステップは `'append'`、スナップショットは `'none'`、ストリームのステップは `public` と席を選ぶ指定）と、`def.steps` 全ステップの `replay: 'none'` を検証します |
| `makeInstanceKey(runId, seatId)`、`channelInstanceKey(contextId)`、`DEFAULT_LIMITS`、`FORBIDDEN_VAR_KEYS`、`TABLE_STATE_VERSION`、`CHANNEL_PUBLIC_TAG`、`CHANNEL_TEXT_MAX_BYTES`、`CHANNEL_APPEND_MAX` | 衝突しない `instanceKey` 生成関数（`^[A-Za-z0-9_-]{1,64}$` 準拠）と定数です |

### 状態サイズの制限

`community/game-core` の 64 KiB セーブ領域に余裕をもって収めるため、`TableState` は既定の件数・バイト数制限を適用します（`createTableState` の `limits` で変更できます）：

| 設定 | 既定値 | 挙動 |
|---|---|---|
| `maxEvents` | `120` | 超過時は古いイベントから FIFO で削除し、`evictedThroughSeq` を更新します（`seq` は単調増加を維持します） |
| `maxStateBytes` | `32768` | `TableState` の UTF-8 JSON バイト数を抑え、超過時は古いイベントから FIFO で削除して `buildVars` に `deltaTruncated` を立てます |
| `maxTextChars` | `240` | サロゲートペアを壊さずに切り詰め、末尾に `…` を付けます |
| `maxThoughtChars` | `160` | 夜のメモの文字数を安全に切り詰め、末尾に `…` を付けます |
| `maxMetaBytes` | `512` | バイト数を超える `action.meta` の書き込みを拒否します（`phase`・`kind`・`action.kind` は 48 文字、`seat.label` は 64 文字まで、非 null の `target` は既知の `seatId` に限ります） |

## よくある質問

**対局の途中でチャンネル許可を広げたら、過去の秘密メッセージも見えてしまいますか？**
いいえ。`pushEvent` 実行時点で閲覧できる席リストを固定するため、`setSeatChannels` はそれ以降の新しいイベントにだけ適用されます。

**終局後の振り返りやリプレイ経由で、秘密の役職・メモ・Lorebook・カード設定が漏れることはありますか？**
秘密情報をテーブル内に留めておけば漏れません。画面と `project(state)` には `publicView()` だけを渡し、秘密の対象やメモをコマンドの公開イベントや公開状態に出さず、全ステップで `replay: 'none'` を保ってください（`assertAllStepsIsolated` で検証できます）。`buildVars` も作者の非公開設定キーを拒否します（一覧は `FORBIDDEN_VAR_KEYS` を参照してください）。

**新しい対局やセーブ巻き戻しのとき、前の記憶が AI に残らないようにするには？**
対局ごとに `deriveRunId(seed, matchNo)` で `runId` を生成し、新規対局で `resetRun(nextRunId)` を呼ぶと全 AI 席に衝突しない新しい `instanceKey` が割り当てられます。`community/game-core` はセーブ巻き戻し時に `history: "append"` の履歴を切り詰めないため、巻き戻しに対応するカードでは各 AI 席に `sdk.context.truncate` を呼ぶか、`resetRun` で新しい `runId` に切り替えてください（1 宣言あたり最大 64 インスタンスです）。

**AI 席に `history: "append"` を使うと、登録ボーナスだけの新規プレイヤーは残高チェックで止まりませんか？**
止まりません。各席の初回および履歴が記憶整理のしきい値に達する前のターンでは、プラットフォームの開始前チェックはその回のリクエスト分だけを見て、記憶整理の確保分は上乗せしません。履歴が整理のしきい値に近づいた段階で初めて、その席が宣言した `contextBudget` と現在の履歴量に応じた整理コストを加味し、最終精算は常に実際の使用量で行います。短時間のボードゲームでは、各席の `contextBudget` を既定の `64000` のままにせず用途に合った値（例：`12000`–`16000`）に設定しておくと、整理発生時の残高ハードルも低く抑えられます。
