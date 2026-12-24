# AI 役割の設定ジェネレーター

NPC、審判、ナレーター、計算だけをする AI など、カード内で独立して動く AI の役の設定ファイルを作ります。テンプレートを選び、名前と人物設定を入れると、プラットフォームに必要な 2 つの JSON ファイルができ、よくある間違いも確認されます。

手元のコンピューターで実行してファイルを作るツールです。AI は呼び出さず、カードの中で実行する必要もありません。

**使いどころ**：メインの会話とは別の AI が必要で、設定ファイルを一から書きたくないときに向いています。メインの会話だけでチャットするカードには必要ありません。

![context-kit の 5 種類のテンプレート：座席の発言、NPC との会話、審判、ナレーター、計算](media/cover.webp)

*context-kit の 5 種類のテンプレート：座席の発言、NPC との会話、審判、ナレーター、計算*

## インストール

いまあるカードに加えるときは、まずコンポーネントを入れます。必要なほかのコンポーネントも一緒に入ります。

```sh
hearthroom component add community/context-kit --dir my-game
hearthroom media manifest my-game
```

## 最小サンプル

空のフォルダーから NPC 1 人分の設定ファイルを作るところまでを、3 つの手順で進めます。Node.js 24 以上が必要です。ポイントは使いません。

**1. 新しいカードを作り、コンポーネントを入れます。**

```sh
hearthroom game init my-game --engine dom --language ja
hearthroom component add community/context-kit --dir my-game
```

**2. `my-game/make-contexts.mjs` を作り、次のコードを貼り付けます。**

```js
import { mkdir, readFile, writeFile } from 'node:fs/promises';

const here = (path) => new URL(path, import.meta.url);
const { components } = JSON.parse(await readFile(here('./hearthroom.lock.json'), 'utf8'));
const kit = components.find(({ id }) => id === 'community/context-kit');
const { createContext, assertContextSafe } = await import(here(`./${kit.dir}/dist/index.mjs`));

const keeper = createContext({
  template: 'npc-chat',
  id: 'tavern_keeper',
  name: '酒場の女将',
  persona: '口は悪いけれど根は優しい、深夜の酒場の女将。言葉は短めです。',
  locale: 'en',
});
assertContextSafe(keeper, { failOnWarn: true });

await mkdir(here('./contexts/'), { recursive: true });
for (const [path, text] of Object.entries(keeper.files)) {
  await writeFile(here(`./${path}`), text);
  console.log(path);
}
```

`hearthroom.lock.json` はコンポーネントを入れるときに作られます。コードはこのファイルからコンポーネントの場所を調べるので、更新してもコードを直す必要はありません。

**3. 実行してから、カードを確認します。**

```sh
node my-game/make-contexts.mjs
hearthroom media manifest my-game
hearthroom game check my-game
```

**表示されるもの**： ターミナルに `contexts/tavern_keeper.json` と `contexts/tavern_keeper.preset.json` が表示され、確認結果は `Game checks passed.` になります。そのあとは、カードのコードで `sdk.context.run('tavern_keeper', { message: 'こんにちは' })` を使って女将に話しかけます。この操作ではポイントを使います。

## API

### `createContext(options)`

| オプション | 既定値 | 説明 |
|---|---|---|
| `template` | 必須 | テンプレートです。下の表を参照してください。 |
| `id` | 必須 | ID です。英字、数字、`_`、`-` を使い、最大 64 文字です。`main` は使えません。 |
| `name` | 必須 | プレイヤーに表示される名前です。最大 100 文字です。 |
| `persona`、`rules` | テンプレート内蔵 | 人物設定とルールです。 |
| `outputConstraints` | なし | 出力への追加の要望です。 |
| `locale` | `'auto'` | 内蔵テキストの言語です：`'zh-Hant'`、`'zh-Hans'`、`'en'`。自動判定で簡体字が選ばれることはないため、簡体字のカードでは自分で指定してください。 |
| `history` | テンプレートによる | `'none'` は毎回独立し、`'append'` はそれまでの内容を覚え、`'window'` は直近だけを覚えます。 |
| `voice` | テンプレートによる | プラットフォームが加える文体です：`'dialogue'`、`'narrative'`、`'none'`。 |
| `voiceSlot` | `false` | 文体の文章を置く位置を指定します：`'before-rules'`、`'after-rules'`、`'after-persona'`、`'end'`。 |
| `thinking` | `'off'` | モデルに先に考えさせるかどうかです。`'default'` はモデルの既定に従います。 |
| `playerPersona`、`playerLore` | テンプレートによる、`'deny'` | プレイヤーの人物設定とロアブックを参照できるかどうかです。 |
| `stream`、`visible` | テンプレートによる | 生成しながら表示するか、この会話がプレイヤーに見えるかです。 |
| `contextBudget`、`maxOutputTokens`、`maxChargePerCall` | テンプレートによる | 長さと 1 回の消費の上限です。 |
| `tools`、`worldbooks`、`include`、`model`、`input` | なし | 使えるツールとロアブック、ほかの会話の読み込み、モデルの指定、入力形式です。 |
| `preset` | 自動生成 | 自分で書いたプロンプトに差し替えます。指定すると、`rules` と `persona` は書き込まれません。 |

| テンプレート | 用途 | 履歴を覚える | プレイヤーに表示 | 返答の長さの上限 |
|---|---|---|---|---|
| `seat-speaker` | 卓上ゲームの座席に座る AI。一度に 1、2 文を話します | いいえ | いいえ | 240 |
| `npc-chat` | それまでの会話を覚えている NPC | はい | はい | 360 |
| `judge` | 審判と採点 | いいえ | いいえ | 320 |
| `narrator` | ナレーションと戦績レポート | いいえ | はい | 900 |
| `compute` | データを返すだけで、演技はしません | いいえ | いいえ | 256 |

戻り値には `files`（パスとファイル内容の対応）、`declaration`、`preset`、`warnings` などが入ります。

### そのほかの関数

| 関数 | 説明 |
|---|---|
| `createContexts([options, …])` | 一度に最大 32 個を作り、`{ contexts, files, warnings }` を返します。 |
| `assertContextSafe(context, { failOnWarn })` | 確認に通らないとエラーを投げます。ファイルを書き出す前に入れると便利です。 |
| `lintContext(context)` | 同じ確認をして、問題の一覧だけを返します。 |
| `formatContextBundle(result)` | ファイルと要約にまとめます。 |
| `getTemplateSpec(id)`、`listTemplates()` | テンプレートの既定値を確認します。 |

このほか、`TEMPLATE_IDS`、`WARNING_CODES`、`KNOWN_PRESET_MACROS` などの定数もエクスポートしています。

## エラー処理

オプションが正しくないと `TypeError` が発生します。メッセージは `context-kit:` で始まります。

| メッセージ | 原因と対処 |
|---|---|
| `unknown template "…"` | テンプレート名の打ち間違いです。 |
| `id must match …`、`id cannot be "main"` | ID が規則に合っていません。 |
| `name must be 1..100 characters` | 名前が空か、長すぎます。 |
| `maxOutputTokens (…) cannot exceed contextBudget (…)` | 返答の長さが全体の長さより大きくなっています。 |
| `duplicate context id "…"` | 一度に複数作るときに ID が重複しています。 |

`assertContextSafe` は `unsafe context configuration` を投げ、後ろにコードが並びます。

| コード | 意味 |
|---|---|
| `unknown-preset-macro` | プロンプトに、プラットフォームが認識できない `{{…}}` があります。 |
| `thinking-budget-risk` | 返答の長さが短いのに思考がオンで、書き終わる前に止まるおそれがあります。 |
| `hardcoded-seat-address` | 「Player 2」のような座席番号が書かれていて、AI がそのまま読み上げるおそれがあります。 |
| `voice-slot-with-none`、`writing-style-slot-conflict` | 文体の設定が矛盾しています。 |
| `append-budget-low` | 履歴を覚える設定なのに、長さが足りません。 |
| `cooling-analysis-phrase` | 会話するキャラクター向けのプロンプトに「objectively and calmly」のような言葉があり、口調が報告書のようになります。 |
| `dynamic-state-in-static-prompt` | プロンプトに、置き換えられていない `${…}` があります。 |

オプション名を打ち間違えてもエラーにはならず、そのまま無視されます。

## 制限とよくある質問

**`createContext` は問題を見つけると止まりますか？**
止まりません。`warnings` に入れるだけです。止めたい場合は `assertContextSafe(context, { failOnWarn: true })` を呼んでください。このオプションがないと、止まるのは `unknown-preset-macro` だけです。

**一度にたくさん作った場合は、どう確認しますか？**
1 つずつ確認します：`result.contexts.forEach((item) => assertContextSafe(item, { failOnWarn: true }))`。まとめたまま渡すと、中身は確認されません。

**作ったあとにオブジェクトを直接書き換えられますか？**
書き換えても `files` には反映されず、再確認もされません。オプションを変えて作り直してください。

**`rules` に秘密を書いてもよいですか？**
`rules` はプロンプトに書き込まれます。AI に見えるので、口にする可能性があります。AI が知る必要のないことは書かないでください。
