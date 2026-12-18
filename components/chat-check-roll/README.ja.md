# チャット判定・ダイスロールカード

このコンポーネント（`community/chat-check-roll`）は、テキストアドベンチャーや TRPG カードに再現可能な能力値判定（`d20`、`d100`、`2d6`、対抗判定・カスタム表）を追加します。情報ファイアウォールの内側で成否を確定計算し（非公開の目標値や未発動の罠はスクリプト内に留めます）、ダイスロール演出を再生したうえで、確定した結果行だけをチャットへ送るため、AI が出目をごまかしたり手加減したりするのを防げます。

UI ラベルは 5 言語を内蔵し、チャット画面のライト・ダークテーマと視覚効果軽減（`prefers-reduced-motion`）に自動で追従します。

**使いどころ**：テキスト冒険や TRPG カードで、視覚的なダイス判定カード（`d20`、`d100`、`2d6`、対抗表）、有利・不利補正、目標値を伏せた判定を行いたいときに向いています。画面表示のない乱数処理（重み付きドロップ、天井カウント、山札、ダイス式のみ）だけが必要なら、`community/game-rng-kit` を直接使ってください。

![community/chat-check-roll で表示した補正内訳と確定結果つきのダイス判定カード](media/preview.webp)

*`community/chat-check-roll` で表示した補正内訳と確定結果つきのダイス判定カード*

## インストール

```sh
hearthroom component add community/chat-check-roll --dir my-card
hearthroom media manifest my-card
```

インストール時に `community/game-rng-kit` も自動で入ります（`official/game-core` には依存しません）。2 行目を実行したあと、素材マニフェストで `dist/index.mjs` に短いキー名（`chat-check-roll` など）を付けてください。

## 最小サンプル

```js
const { createCheckRoller } = await import(url('chat-check-roll'));

const roller = createCheckRoller({
  seed: 'antiques-night-1',
  sdk,
  sfx,   // 任意：community/sfx-synth
  juice, // 任意：community/game-juice
});

roller.mount(container, {
  label: 'ピッキング',
  system: 'd20',
  stat: 3,
  statLabel: '敏捷',
  modifiers: [{ label: '錆びたピック', value: -1 }],
  dc: 14,
  firewall: true,
  triggers: {
    success: { effect: '錠前がカチリと開く', stateDelta: { doorOpen: true } },
    failure: { effect: '罠は作動しなかった' },
    critFailure: { effect: '毒針の罠が作動', stateDelta: { hpDelta: -4 } },
  },
}, {
  onRoll: ({ internal }) => applyLocalState(internal.stateDelta),
});

sdk.on('dispose', () => roller.destroy());
```

## API

### `createCheckRoller(options)` と `mountCheckCard(options)`

`createCheckRoller` は単一の決定論的乱数ストリーム、公開判定履歴、マウント済みカードをまとめて管理します。`mountCheckCard` はダイスカードを 1 枚単体でマウントします。

| パラメータ | 対象 | 必須 | 説明 |
|---|---|---|---|
| `seed`、`rng` | 両方 | いいえ | 再現可能なロールに使うシード文字列または乱数インスタンス |
| `sdk` | 両方 | いいえ | 言語検出、入力欄への下書き挿入、クリック時の同期送信に使用します |
| `sfx`、`juice` | 両方 | いいえ | `community/sfx-synth` や `community/game-juice` を渡すと結果段階に応じた効果音・演出が鳴ります |
| `locale`、`copy` | 両方 | いいえ | 言語指定、または `CHECK_ROLL_TEXT` の文言の上書き |
| `maxHistory` | `createCheckRoller` | いいえ | `roller.history` に保持する公開判定履歴の最大件数 |
| `container` | `mountCheckCard` | はい | ダイスカードを描画する DOM 要素 |
| `check`、`resolution` | `mountCheckCard` | はい | クリック時に振る判定定義、または計算済みの判定結果 |
| `allowReroll`、`fillInput` | `mountCheckCard` | いいえ | 振り直し許可、または即時送信せず `sdk.input` に下書きを入れる設定 |
| `onRoll`、`onSend`、`onFill` | `mountCheckCard` | いいえ | `{ publicResult, promptText, internal }` を受け取るコールバック |

### 判定エンジン関数と対応ルール

`resolveCheck(spec, { rng?, seed?, locale?, copy? })` は DOM を使わずに判定を計算し、`{ publicResult, promptText, internal }` を返します。`formatCheckPrompt(resolution, { locale?, copy?, marginMode? })` はチャット送信用の結果行を整形します（`marginMode` は `'band'`・`'exact'`・`'none'`）。

| `spec.system` | 内蔵ルール |
|---|---|
| `'d20'` | `1d20`、有利 `'advantage'`（`2d20kh1`）、不利 `'disadvantage'`（`2d20kl1`）、自然 20／1 のクリティカル・ファンブル、任意の `partialMargin` |
| `'d100'` | 下方ロール判定。`'regular'`・`'hard'`（1/2）・`'extreme'`（1/5）閾値、`bonusDice`／`penaltyDice`（`0`〜`3`）、技能値 `<50` で `96`〜`100`・`>=50` で `100` ファンブル |
| `'2d6'` | 段階判定（`6-` 失敗、`7`〜`9` 部分成功、`10+` 成功）、有利（`3d6kh2`）、不利（`3d6kl2`）、任意の `12+`／`2` クリティカル |
| `'opposed'` | 非公開相手との対抗ロール（`opponentExpr`＋`opponentStat`）、またはカスタム結果表（`table`） |

### 戻り値のメンバーと定数

| メンバー／エクスポート | 説明 |
|---|---|
| `roller.roll(spec)` | 共有乱数ストリームで判定を解決し、`publicResult` を `roller.history` に追加します |
| `roller.mount(container, spec, cardOptions?)` | ローラーに紐づいたダイスカードをマウントし、`{ element, roll, result, destroy }` を返します |
| `roller.formatPrompt(resolution, options?)` | 現在の言語で判定結果テキストを整形します |
| `roller.destroy()` | 管理下のマウント済みカードをすべて破棄します |
| `CHECK_SYSTEMS`、`CHECK_STANCES`、`CHECK_TIERS`、`CHECK_TIER_FEEDBACK`、`CHECK_ROLL_CSS_VARS`、`CHECK_ROLL_TEXT`、`checkRollLocale` | 判定方式・結果段階（`'critSuccess'`、`'success'`、`'partial'`、`'failure'`、`'critFailure'`）、演出マップ、CSS 変数、言語ヘルパー |

## よくある質問

**出目の合計とチャット文面から、隠している `dc`（目標値）を逆算されませんか？**
既定の `firewall: true` では逆算できません。`dc`、`threshold`、`opponentStat`、`table`、未発動の `triggers` は `internal` のみに保持され（`publicResult` や `promptText` には出ません）、`marginMode` も正確な差分 `'exact'` ではなく段階表現の `'band'` になります。

**ダイスが転がるアニメーションでゲーム用の乱数が消費されませんか？**
消費されません。転がる演出は独立したアニメーションで動き、ゲーム側の `rng` を読みません。`official/game-core` と併用する場合は、コマンド内で `resolveCheck(spec, { rng: ctx.rng })` を呼び、その `{ resolution }` を `mountCheckCard` に渡してください。

**チャットへの送信にカード内蔵の送信ボタンを使うべき理由は？**
`sdk.message.send(promptText)` はプレイヤーのクリック操作の同期処理内で（間に `await` を挟まず）呼ぶ必要があります。内蔵ボタンはこの制約を守って送信します。送信前にプレイヤーが文章を書き足せるようにしたい場合は `fillInput: true` を指定してください。

**このコンポーネント自体が AI 呼び出しを行ったり非公開設定を読んだりしますか？**
いいえ。すべてカードのローカルで計算し、AI 呼び出しは一切行わず、カードの非公開設定や Lorebook も読み取りません。
