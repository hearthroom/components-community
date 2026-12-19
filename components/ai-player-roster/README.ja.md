# AI プレイヤー席ロビー

このコンポーネント（`community/ai-player-roster`）は、複数 AI と対戦・協力するゲームカード向けの開始前ロビーを描画し、対局中いつでも 1 席だけのモデル選択メニューを開ける `pickModel(seatId)` も公開します（`community/game-turn-ux` の `onSwitchModel` とそのまま接続可能）。AI プレイヤーの増減、「観戦のみ（AI 同士）」の切替、各 AI 席ごとのモデルとスタイル選択をまとめて扱えます。個別指定していない席は画面上部のモデルに連動し、上部モデルを変えても個別指定した席はそのまま残ります。

ロビーの席一覧と選択メニューだけを担当します。対局中の体力表示や「開始」ボタンはカード側で描画してください。5 言語を内蔵し、配色は会話ページのテーマに自動で合わせます。

**使いどころ**：ボードゲーム、人狼・推理、カード対戦など、2 人以上のプレイヤーや複数 AI に別々のモデルやスタイルを割り当てたいカードに向いています。AI が 1 人だけで席構成のないカードには不要です。

![community/ai-player-roster で表示した、席ごとにモデルとスタイルを選べる開始前ロビー](media/preview.webp)

*`community/ai-player-roster` で表示した、席ごとにモデルとスタイルを選べる開始前ロビー*

## インストール

```sh
hearthroom component add community/ai-player-roster --dir my-game
hearthroom media manifest my-game
```

`official/game-core` への依存はありませんが、カード側で各 AI 席に対応する `contexts` を宣言しておく必要があります。2 行目の実行後、素材マニフェストで `dist/index.mjs` に短いキー名（例：`roster`）を付けてください。

## 最小サンプル

```js
const { createRoster } = await import(url('roster'));

const roster = createRoster({
  sdk,
  minPlayers: 2,
  maxPlayers: 4,
  slots: [
    { seatId: 's1', contextId: 'bot-1', allowHuman: true },
    { seatId: 's2', contextId: 'bot-2' },
    { seatId: 's3', contextId: 'bot-3' },
    { seatId: 's4', contextId: 'bot-4' },
  ],
  personas: [
    { id: 'bold', label: '強気', hint: '序盤から攻める', promptVars: { style: 'aggressive' } },
    { id: 'calm', label: '堅実', hint: '守り重視', promptVars: { style: 'cautious' } },
  ],
  onChange: (state) => {
    startButton.disabled = state.seats.filter((s) => s.kind !== 'empty').length < 2;
  },
});

await roster.mount(document.querySelector('#lobby'));
// community/game-turn-ux の onSwitchModel から失敗した席だけ変更：
// const picked = await roster.pickModel(failedSeatId, { title: 'モデルを変更' });
// 開始時に各席のプロンプト変数を取得：const vars = roster.seatVars('s2');
// 終了時に片付け：roster.unmount();
```

## API

### `createRoster(config)`

ロビーコントローラーを作成し、凍結オブジェクトを返します。

| パラメータ | 必須 | 既定値 | 説明 |
|---|---|---|---|
| `slots` | はい | — | 席の定義配列 `[{ seatId, contextId?, allowHuman? }]` |
| `personas` | はい | — | スタイル配列 `[{ id, label, hint?, promptVars? }]`。画面に出るのは `label` と `hint` のみで、`promptVars` は DOM や読み上げ文に入りません |
| `minPlayers`、`maxPlayers` | はい | — | 開始に必要な最小・最大人数 |
| `sdk` | いいえ | `null` | 言語取得や利用可能モデル一覧の取得に使用 |
| `container` | いいえ | `null` | ロビーを描画せず `pickModel()` を単体利用するときの基準コンテナ |
| `requiresTools` | いいえ | `false` | `true` にするとツール非対応モデルを選択不可にします |
| `defaultActiveBots` | いいえ | `1` | 初期状態で有効にする AI 席数 |
| `allowSpectate` | いいえ | `true` | 「観戦のみ（AI 同士）」スイッチを表示するか |
| `onChange(state)` | いいえ | — | 席・観戦・モデル・スタイルが変わるたびに呼び出し |
| `locale`、`copy` | いいえ | 自動判定 | 言語指定、または `ROSTER_TEXT` の一部上書き |

### 戻り値とその他のエクスポート

| メンバー | 説明 |
|---|---|
| `mount(el)`、`unmount()` | コンテナ `el` にロビーを描画、または片付け |
| `getState()` | `{ spectating, seats }` を返します。各席は `seatId`・`kind`（`'human' \| 'bot' \| 'empty'`）・`contextId`・`name`・`modelKnown`・`modelId`・`modelName`・`modelLane`・`thinkingDepth`・`thinkingDepthLabel`・`personaId`・`error` を持ちます |
| `addBot()`、`removeBot(seatId)` | AI 席を追加・削除 |
| `setSpectating(on)` | 観戦モードを切り替え（オンにすると 1 番席も AI 席になります） |
| `setSeatModel(seatId, modelId \| null)` | 席のモデルを指定（`null` で上部モデル連動へ戻す） |
| `setSeatPersona(seatId, personaId)` | 席のスタイルを指定 |
| `markSeatError(seatId, code \| null)` | 席のモデルエラー（`'MODEL_UNSUPPORTED'` など）をマーク・解除 |
| `syncFromHost()` | 各席のモデル・推論の深さ・名前をステージから読み直します。ページを開いた直後などステージがまだ答えられない席は、少し待って自動で読み直します。`{ ok }` を返します |
| `seatVars(seatId)` | AI 呼び出し用にその席の `promptVars` を取得 |
| `pickModel(seatId, options?)` | 1 席分のモデルをプレイヤーに選んでもらい、その席の context だけを変更します。`sdk.capabilities().modelPicker` が true ならステージ標準のモデル選択（シリーズ、回線、推論の深さ）を開き、そうでなければコンポーネントのメニューを開きます。メニューはシリーズ別で、同じモデルの回線はモデルの下にまとまります（`mount()` 不要）。プレイヤーのクリック内で呼んでください。`{ ok, cancelled, seatId, contextId, modelId, modelName, lane, thinkingDepth?, thinkingDepthLabel?, error }` を返し、`thinkingDepth` はステージ標準の選択から来ます。`{ container?, title?, opener? }` 対応 |
| `randomizeSeatModels()` | 各 AI 席にモデルをランダムに割り当てます。全シリーズから 1 つずつ選んでからシリーズが重複し、回線が複数あるモデルも 1 つと数え、`requiresTools` 指定時はツールを呼べないモデルを選びません。`{ ok, picks, error? }` を返します |
| `clearSeatModels()` | すべての AI 席を上部のモデルに連動する状態に戻します |
| `listModels(seatId)` | その席で選択できるモデル一覧を取得 |
| `createRosterCore`、`groupModels`、`rosterView`、`modelMenuView`、`ROSTER_TEXT`、`rosterLocale`、`rosterCopy` | UI なしのコアと補助関数 |

## よくある質問

**画面上部でモデルを変えると、各 AI 席で個別に選んだモデルも消えますか？**
消えません。「連動」になっている席だけが切り替わり、個別指定した席はそのまま残ります。連動へ戻したいときは、その席のモデルメニューの先頭にある「上のモデルに合わせる」を選びます。

**`personas` の `promptVars` がプレイヤーに見えませんか？**
見えません。画面とアクセシビリティ名に使われるのは `label` と `hint` だけで、`promptVars` は `seatVars(seatId)` 経由でコード内からのみ参照されます。

**ロビー全体を描画せず、失敗した 1 席だけのモデル選択メニューを開けますか？**
はい。各 AI 席の `slots`（必要なら `container: root` と `defaultActiveBots`）を渡して作成し、`game-turn-ux` の `onSwitchModel` から `await roster.pickModel(seatId, { title })` を呼ぶだけです。`sdk.context.models` の全カタログをシリーズ別に表示し、その席の context だけを切り替えます。

**対局中に特定席のモデルが拒否されたときはどう表示しますか？**
`roster.markSeatError(seatId, 'MODEL_UNSUPPORTED')` を呼ぶと、その席のモデルチップに赤い枠と案内が表示され、別のモデルを選び直すと自動で消えます。
