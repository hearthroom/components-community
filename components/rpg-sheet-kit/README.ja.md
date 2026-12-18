# RPG持ち物・関係・任務シート

このコンポーネント（`community/rpg-sheet-kit`）は、テキスト冒険・TRPG・ハイブリッドゲームカード向けのキャラクターシートを提供します。数量管理や装備補正つきの持ち物、正確な数値のほかにネタバレを防ぐ段階帯（`band`）と曖昧範囲（`fuzzy`）を選べる多軸の人物関係メーター、手順・期限カウントダウン・横型スケジュール軸を備えた任務帳をまとめて組み込めます。

持ち物や任務を押すと、編集できる行動文をチャット入力欄（`sdk.input`）へ入れてフォーカスします（自動送信はしません）。AI の返答で道具入手や好感度変化が起きたときは、`buildSheetToolSchema` と `sheet.applyOps` でモデルが変更を提案し、コード側が検証して記帳できます。持っていない道具の消費や不明な ID は自動で弾かれます。データコアは DOM・外部ライブラリ非依存で AI 呼び出しも行わず、UI は 5 言語内蔵でチャット画面のライト・ダークテーマに追従します。

**使いどころ**：持ち物や装備補正、人物の好感度、期限付き依頼を会話文だけで管理するとずれやすいテキスト冒険・推理・TRPG カードに向いています。会話の巻き戻しや分岐をまたぐ同期は `community/chat-state-sync` の担当で、本キットは `applyOps` と `buildSheetToolSchema` までを担います。管理すべき持ち物・関係・任務がないカードには不要です。

![community/rpg-sheet-kit で表示したステータス、持ち物・装備、3 タブ帳簿パネル](media/preview.webp)

*`community/rpg-sheet-kit` で表示したステータス、持ち物・装備、3 タブ帳簿パネル*

## インストール

```sh
hearthroom component add community/rpg-sheet-kit --dir my-card
hearthroom media manifest my-card
```

2 行目のあと、アセット一覧で `dist/index.mjs` に短いキー名（例：`rpg-sheet-kit`）を付けます。

## 最小サンプル

```js
const { createRpgSheet, createRpgSheetPanel } = await import(url('rpg-sheet-kit'));

const sheet = createRpgSheet({
  stats: [
    { id: 'hp', label: '体力', value: 18, min: 0, max: 20, tone: 'positive' },
    { id: 'san', label: '正気度', value: 64, min: 0, max: 99, tone: 'warn' },
  ],
  inventory: {
    items: [
      { id: 'copper-key', name: '銅の鍵', qty: 1, category: '手がかり', actionDraft: '{name}で地下室の鍵穴を試す。' },
      { id: 'tonic', name: '鎮静薬', qty: 2, category: '消耗品', consumable: true, actionDraft: '{name}を飲む。' },
      { id: 'coat', name: '厚手のコート', qty: 1, category: '装備', slot: 'armor', modifiers: { def: 2 } },
    ],
  },
  relations: {
    axes: [
      {
        id: 'trust',
        label: '信頼',
        min: 0,
        max: 100,
        display: 'band',
        bands: [
          { min: 0, max: 39, label: '警戒', tone: 'danger' },
          { min: 40, max: 69, label: '様子見', tone: 'mid' },
          { min: 70, max: 100, label: '信頼', tone: 'high' },
        ],
      },
      { id: 'favor', label: '好意の気配', min: 0, max: 100, display: 'fuzzy', fuzzRadius: 10 },
    ],
    characters: [
      { id: 'lin', name: '林店主', role: '骨董店主', values: { trust: 58, favor: 63 } },
    ],
    meters: [
      {
        id: 'tension',
        title: '周囲の空気',
        segments: [
          { label: '平穏', value: 45, tone: 'positive' },
          { label: '噂', value: 35, tone: 'warn' },
          { label: '異変', value: 20, tone: 'danger' },
        ],
      },
    ],
  },
  quests: {
    timeline: {
      title: '雨夜の調査日程',
      currentIndex: 1,
      nodes: [{ label: '来店' }, { label: '調査' }, { label: '対峙' }, { label: '夜明け' }],
    },
    quests: [
      {
        id: 'cellar',
        title: '地下室を調べる',
        priority: 'main',
        steps: [
          { id: 's1', label: '銅の鍵を見つける', status: 'past' },
          { id: 's2', label: '地下室の扉を開ける', status: 'now' },
        ],
        countdown: { remaining: 3, total: 5, unit: 'ターン', onExpire: 'fail' },
      },
    ],
  },
}, { locale: sdk?.user?.get?.()?.locale });

const panel = createRpgSheetPanel({
  container: sheetHost,
  sheet,
  sdk,
  slotLabels: { armor: '防具', weapon: '武器' },
});
```

### AI の返答からシートを更新する

作成・ビルド時に `buildSheetToolSchema(sheet)` の結果を静的 JSON として `card.json` の `tools[]` に入れます（既定名 `update_rpg_sheet`）。実行時は AI 発話のみを対象にし、`msg.serverId ?? msg.id` で再送重複を防ぎつつ `toolCall.args.ops`（非対応モデルは `parseSheetOpsBlock`）を `sheet.applyOps` に渡します。

```js
const { buildSheetToolSchema, parseSheetOpsBlock } = await import(url('rpg-sheet-kit'));

// 作成・ビルド時：toolDecl を card.json -> tools[] へ静的登録
const toolDecl = buildSheetToolSchema(sheet, { maxOps: 16 });
const TOOL_NAME = 'update_rpg_sheet';

// 1) チャットカード実行時：role === 'ai' 確認と再送重複ガード
const appliedTurns = new Set();
sdk.on('message:done', (msg) => {
  if (msg?.role && msg.role !== 'ai') return;
  const turnKey = msg?.serverId ?? msg?.id;
  if (turnKey && appliedTurns.has(turnKey)) return;
  let ops = null;
  if (msg?.toolCall?.name === TOOL_NAME && msg.toolCall.valid) {
    ops = msg.toolCall.args?.ops;
  } else if (typeof msg?.content === 'string') {
    const parsed = parseSheetOpsBlock(msg.content); // ```rpg-ops { "ops": [...] } ```
    if (parsed.ok) ops = parsed.ops;
  }
  if (!ops) return;
  if (turnKey) appliedTurns.add(turnKey);
  const { applied, rejected } = sheet.applyOps(ops, { maxStatDelta: 20, maxRelationDelta: 15 });
  // 妥当な変更だけ applied に入り、存在しない道具の消費や不明 ID は rejected に入ります。
});

// 2) official/game-core：commands[TOOL_NAME].apply(draft, args) 内で適用
// commands: {
//   [TOOL_NAME]: {
//     apply(draft, args) {
//       const s = createRpgSheet(draft.sheet);
//       const res = s.applyOps(args?.ops, { maxStatDelta: 20, maxRelationDelta: 15 });
//       draft.sheet = s.getSnapshot();
//       return [{ type: 'sheet:updated', applied: res.applied.length, rejected: res.rejected.length }];
//     },
//   },
// }

// 3) 巻き戻し・分岐同期：community/chat-state-sync と同一の op 名で連携
// const adapter = createRpgSheetAdapter(sheet, { field: 'sheet' });
// sync.applyOps(ops, { idempotencyKey: String(turnKey) });
```

## API

### 純粋データコア（DOM 非依存）

| エクスポート | 説明 |
|---|---|
| `createRpgSheet(initial?, options?)` | `stats`・`inventory`・`relations`・`quests` を統合。`applyOps(ops, opts?)`、`getSnapshot()`／`loadSnapshot(snap)`、`getPublicSummary()`、`setStat()`／`adjustStat()`、`onChange(fn)` を備えます。 |
| `applySheetOps(sheet, ops, options?)` | AI が提案した変更列（`item.*`・`stat.*`・`relation.*`・`quest.*`・`timeline.advance`）を検証して適用し、`{ ok, applied, rejected, publicSummary }` を返します。 |
| `buildSheetToolSchema(sheet, options?)` | シートの公開 ID から Hearthroom カード用ツール定義（`{ name, description, schema }`）を生成します。`band`／`fuzzy` の内部数値は出しません。 |
| `parseSheetOpsBlock(text, tag?)` | 強制ツール非対応モデル向けに、本文中の ```` ```rpg-ops ```` ブロックを取り出し `{ ok, ops, cleanText }` を返します。 |
| `createInventory(initial?, options?)` | 持ち物と装備の管理：`add`・`remove`・`consume`・`setQty`・`equip`・`unequip`・`isEquipped`・`getEquipped`・`getModifiers`・`formatActionDraft`・`get`・`list`・`count`・`totalQty`・`toJSON`／`fromJSON`・`onChange`。 |
| `createRelations(initial?, options?)` | 多軸の人物関係：`defineAxis`・`setCharacter`・`removeCharacter`・`setValue`・`adjust`（帯またぎ検知つき）・`getExactValue`・`getPublicView`・`listPublicViews`・`setMeters`／`getMeters`・`toJSON`／`toPublicJSON`／`fromJSON`・`onChange`。 |
| `createQuestLedger(initial?, options?)` | 任務と日程軸：`addQuest`・`updateQuest`・`removeQuest`・`advanceStep`・`setStepStatus`・`completeQuest`・`failQuest`・`tickCountdown`・`formatActionDraft`・`setTimeline`・`advanceTimeline`・`getTimeline`・`getQuest`・`listQuests`・`toJSON`／`fromJSON`・`onChange`。 |
| `normalizeSegments(segments)`・`SHEET_OPS` | 複数区分の重みを合計 100% に正規化；対応 op 名の一覧。 |
| `fillInputDraft(sdk, text, options?)` | `sdk.input` へ行動文を入れてフォーカスします（自動送信しません）。IME 変換中のエラーも安全に扱います。 |

### UI パネルと単体ウィジェット

| エクスポート | 説明 |
|---|---|
| `createRpgSheetPanel(options)` | 持ち物・関係・任務の 3 タブを備えたレスポンシブパネルを描画します（`slotLabels` 対応）。`{ root, render, setTab, getTab, setFeedback, destroy }` を返します。 |
| `renderCrossingMeter(doc, meter)` | 横型の比率バーを単体で描画します。 |
| `renderTimelineTrack(doc, timeline)` | `past`／`now`／`future` の横型タイムラインを単体で描画します。 |
| `SHEET_CSS_VARS`、`SHEET_TEXT`、`sheetLocale`、`formatCopy` | テーマ変数名と 5 言語テキスト補助。 |

### 見た目の調整

カードルートや親要素に `--hr-sheet-*` を指定すると配色を変更できます。未指定の変数は `--chat-*` のライト／ダークテーマに従います。

```css
.my-sheet {
  --hr-sheet-bg: #121722;
  --hr-sheet-surface: #1b2232;
  --hr-sheet-fg: #f3f0e6;
  --hr-sheet-muted: #98a4bc;
  --hr-sheet-border: #2c3852;
  --hr-sheet-accent: #f0a848;
  --hr-sheet-positive: #34b37e;
  --hr-sheet-warn: #e5a03b;
  --hr-sheet-danger: #e5484d;
  --hr-sheet-radius: 10px;
}
```

## よくある質問

**道具を押してもすぐ送信されないのはなぜですか？**
プレイヤーが台詞や細かい意図を書き足してから送れるようにするためです。入力欄へ下書きを入れてフォーカスするだけに留めています。

**`band` と `fuzzy` はどうやって内部数値を隠していますか？**
`band` は段階名とステップ数だけを DOM・`getPublicSummary()`・`applyOps()` に出します。`fuzzy` は同じ量子化バケット内の近接値をすべて同じ推定範囲・帯ラベル・色調・帯位置に丸めるため、画面から正確な整数を逆算できません。

**`community/chat-state-sync` とはどう役割を分けていますか？**
本コンポーネントはシート状態の保持と AI 提案の検証（`buildSheetToolSchema`、`sheet.applyOps`、`getSnapshot()`／`loadSnapshot()`）を担います。メッセージごとのスナップショット保存や、会話の巻き戻し・分岐時の自動復元は `community/chat-state-sync` が担います。
