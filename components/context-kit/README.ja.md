# AIキャラ・サブ会話キット

このコンポーネント（`community/context-kit`）は、ゲームカードのサブコンテキスト用ファイル（`contexts/<id>.json` と `contexts/<id>.preset.json`）を 1 行の呼び出しで生成します。サブコンテキストとは、メイン会話とは別に動く AI 役割（卓上ゲームの AI 座席、1 対 1 の NPC、審判、ナレーター、純 JSON 計算など）のことです。5 種の標準テンプレートを備え、サーバー側で付与されるプラットフォームの `voice`（自然な話し方ガイド。非公開原文はパッケージに含まれません）へ自動で接続し、キャッシュ効率の良い前置き構成と push 前の静的チェックをまとめて行います。

外部依存・DOM 依存・ネットワーク通信が一切ない純粋な ES2022 モジュールのため、Node のビルドスクリプトでもブラウザ上のカードコードでもそのまま使えます。

**使いどころ**：カードの `contexts/` に 1 つ以上のサブコンテキストを用意するときに使います。たとえば複数 AI 座席（`official/multi-context-table` と併用）、記憶を持つ 1 対 1 NPC、AI 審判（`community/ai-judge` と併用）、実況ナレーター（`community/ai-narrator` と併用）、純 JSON 集計処理に向いています。メイン会話 `main` のみを使い `contexts/` を持たないカードには不要です。

![community/context-kit が提供する 5 種の標準サブコンテキストテンプレート（seat-speaker、npc-chat、judge、narrator、compute）の概要](media/cover.webp)

*`community/context-kit` が提供する 5 種の標準サブコンテキストテンプレート（`seat-speaker`、`npc-chat`、`judge`、`narrator`、`compute`）の概要*

## インストール

```sh
hearthroom component add community/context-kit --dir my-game
```

他のコンポーネントへの依存はありません。ファイルは `assets/components/community/context-kit@<バージョン>/` に配置され、`hearthroom.lock.json` に記録されます。Node のビルドスクリプトから `dist/index.mjs` を読み込んで `contexts/` ファイルを生成・検証してください。

## 最小サンプル

```js
import { mkdirSync, writeFileSync } from 'node:fs';
import {
  createContext,
  assertContextSafe,
} from './assets/components/community/context-kit@1.0.0/dist/index.mjs';

const npc = createContext({
  template: 'npc-chat',
  id: 'tavern_keeper',
  name: '酒場の女将',
  persona: '口は悪いが情に厚い深夜酒場の女将。常連をからかいながらも熱いお茶をおまけしてくれる。',
});

// ビルドや CI でエラーまたは警告が出たら即座に停止
assertContextSafe(npc, { failOnWarn: true });

mkdirSync('contexts', { recursive: true });
for (const [filePath, content] of Object.entries(npc.files)) {
  writeFileSync(filePath, content, 'utf8');
}
```

あとはカード側から `sdk.context.run('tavern_keeper', { message: '女将、温かいの一杯くれ。' })` を呼ぶだけで複数ターン会話できます。プラットフォームが対応言語の `dialogue` ボイスガイドを静的プレフィックスへ自動注入します。

## API

### `createContext(options)`

サブコンテキスト宣言、サーバー側 preset、書き出し用ファイル文字列、静的チェック結果をまとめて生成します。

| パラメータ | 必須 | 説明 |
|---|---|---|
| `template` | はい | `'seat-speaker'`、`'npc-chat'`、`'judge'`、`'narrator'`、`'compute'` のいずれか |
| `id` | はい | `^[A-Za-z0-9_-]{1,64}$` に一致する一意の ID（`'main'` は予約済み） |
| `name` | はい | 表示名（1–100 文字の単一行） |
| `rules` | いいえ | ゲームルール、勝利条件、サーバー限定の真相など。静的プレフィックスに配置 |
| `persona` | いいえ | キャラクターの人格、口調の癖、背景設定 |
| `tools` | いいえ | このサブコンテキストから呼べるツール ID 一覧（重複なし最大 32 件） |
| `voice` | いいえ | テンプレート既定の `'dialogue'`、`'narrative'`、`'none'` を上書き |
| `history` | いいえ | `'none'`、`'append'`、`'window'`。`'append'` 指定時は `contextBudget` の既定値が自動で `16000` 以上になります |
| `thinking` | いいえ | `'off'`（全テンプレートの既定値）または `'default'` |
| `maxOutputTokens` | いいえ | 出力トークン上限。省略時はテンプレートの既定値 |
| `contextBudget` | いいえ | プロンプト全体のトークン予算（`1`–`2000000`） |
| `stream`、`visible` | いいえ | ストリーミング出力と表示設定を上書き |
| `playerPersona`、`playerLore` | いいえ | プレイヤー設定（`'include'`／`'omit'`）とロアブック参照（`'deny'`／`'allow'`） |
| `voiceSlot` | いいえ | `true`（`'after-persona'`）または `'before-rules'`／`'after-rules'`／`'after-persona'`／`'end'` を指定して `{{voiceSlot}}` を明示配置 |
| `input`、`include`、`worldbooks`、`model`、`maxChargePerCall` | いいえ | サーバー仕様に沿って検証される任意の宣言フィールド |
| `outputConstraints`、`locale`、`preset` | いいえ | 追加の出力制約、骨格の言語（`'zh'`／`'en'`）、またはカスタム preset オブジェクト |

### 戻り値のメンバー

| メンバー | 説明 |
|---|---|
| `id`、`template` | 検証済みのコンテキスト ID とテンプレート ID |
| `declarationPath`、`presetPath` | 相対パス（`contexts/<id>.json` と `contexts/<id>.preset.json`） |
| `declaration`、`preset` | 生成されたプレーン JSON オブジェクト |
| `files` | `writeFileSync` にそのまま渡せる `{ [相対パス]: JSON文字列 }` マップ |
| `warnings` | `lintContext` による静的チェック結果の配列 |

### 5 種の標準テンプレート

| テンプレート ID | 用途 | `voice` | `history` | `thinking` | `stream` | `playerPersona` | 既定 `maxOutputTokens` |
|---|---|---|---|---|---|---|---|
| `seat-speaker` | 人狼座席、煽り合い、卓上ゲームの AI 発言 | `'dialogue'` | `'none'` | `'off'` | `false` | `'omit'` | `240`（推奨 `160–320`） |
| `npc-chat` | 店主・仲間・尋問相手など記憶を持つ 1 対 1 NPC | `'dialogue'` | `'append'` | `'off'` | `true` | `'include'` | `360`（推奨 `240–512`） |
| `judge` | AI 審判コメント、海亀のスープ出題者（`community/ai-judge`） | `'dialogue'` | `'none'` | `'off'` | `false` | `'omit'` | `320`（推奨 `240–400`） |
| `narrator` | ADV 地の文、TRPG 情景、実況（`community/ai-narrator`） | `'narrative'` | `'none'` | `'off'` | `true` | `'include'` | `900`（推奨 `600–1500`） |
| `compute` | 純 JSON 集計、数値判定、状態機械、ツールルーティング | `'none'` | `'none'` | `'off'` | `false` | `'omit'` | `256`（推奨 `128–512`） |

### 一括生成・参照ヘルパー

| 関数 | 説明 |
|---|---|
| `createContexts(items)` | 1–32 件のサブコンテキストを一括生成し、ID や出力パスの重複を拒否。`{ contexts, files, warnings }` を返します |
| `formatContextBundle(result)` | ビルドログ向けに `{ files, summary }` を整形します |
| `getTemplateSpec(templateId)` | 指定テンプレートの読み取り専用スペックを取得します |
| `listTemplates()` | 全 5 種のテンプレートスペックを順に返します |

### `lintContext(target)` と `assertContextSafe(target, options?)`

`lintContext` は `createContext` の戻り値または手書きの `{ declaration, preset }` を検査し、`{ code, severity, field, message }` の配列を返します。`assertContextSafe(target, { failOnWarn = false })` は `error` 検出時に例外を投げ、`failOnWarn: true` なら `warn` でも停止します。

| コード | 重要度 | 検知する問題 |
|---|---|---|
| `thinking-budget-risk` | `warn` | `maxOutputTokens <= 300` なのに `thinking !== 'off'` のため、思考枠が出力枠を食い潰しツール JSON が途切れる危険 |
| `hardcoded-seat-address` | `warn` | ルールや preset に固定された `Seat 1`、`Player A` などの英語ラベルが他言語のセリフに混ざる問題 |
| `writing-style-slot-conflict` | `warn` | サブコンテキストの preset に `{{writingStyleSlot}}` が入っており、サブ用 `voice` 注入がスキップされる問題 |
| `unknown-preset-macro` | `error` | サーバーの preset コンパイラで拒否される未対応または配置誤りの `{{...}}` マクロ |
| `append-budget-low` | `warn` | `history: 'append'` なのに `contextBudget` が `8000` 未満 |
| `voice-slot-with-none` | `warn` | `voice: 'none'` なのに `{{voiceSlot}}` が置かれている |
| `cooling-analysis-phrase` | `warn` | `voice: 'dialogue'` と衝突する「客観的・冷静に分析」系の指示 |
| `dynamic-state-in-static-prompt` | `warn` | 静的プレフィックス内に `${var}` のような動的テンプレート式が混ざり、キャッシュが効かなくなる問題 |

## よくある質問

**preset に `{{voiceSlot}}` や `{{writingStyleSlot}}` を自分で書く必要はありますか？**
不要です。既定の骨格にはどちらも入れず、プラットフォームが履歴前のキャッシュ安定位置へ `voice` を自動注入します。`main` 内の特定位置に固定したい場合だけ `voiceSlot` を指定してください。サブコンテキストに `{{writingStyleSlot}}` は入れないでください。

**`history: 'append'` と `history: 'none'` はどう使い分けますか？**
1 対 1 の NPC や各座席の個別記憶など、複数ターンの履歴を残したいときは `history: 'append'` にします（`contextBudget` は自動で `16000` 以上になります）。直近数ターンの公開ログだけで足りる場合は `history: 'none'` のまま `input` に簡潔な `recent` 配列を渡すほうが低コストで安定します。

**`contexts/<id>.preset.json` に書いた推理の真相はプレイヤーから見えますか？**
見えません。`contexts/` 配下のファイルはサーバー側にのみ保持され、ブラウザや `game.state` には送られません。隠したい真相はフロントエンドではなく preset の `rules` に書いてください。

**プラットフォーム非公開の文体原文がカードに含まれますか？**
含まれません。自然な話し口調、機械的な表現の抑制、言語に合った呼び方、ツール JSON の保護はすべてサーバー側が担当します。作者の骨格にはルール、勝利条件、キャラ設定、ツール制約だけを書けば十分です。

**`official/multi-context-table`、`community/ai-judge`、`community/ai-narrator` とはどう組み合わせますか？**
複数座席には `seat-speaker`＋`history: 'append'`（または `multi-context-table` の `buildSeatContextOptions`）、審判には `judge`（または `ai-judge` の `buildJudgeContextOptions`）、ナレーションにはツールなしの `narrator` をそのまま組み合わせて使えます。
