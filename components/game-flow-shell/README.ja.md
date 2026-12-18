# タイトル・一時停止・結果・読込画面

このコンポーネント（`community/game-flow-shell`）は、ゲームに必要な 4 つの標準オーバーレイ画面をまとめて提供します。素材ローディングバー、タイトル画面（開始・つづきから・難易度・遊び方）、一時停止メニュー（再開・やり直し確認・設定・セーブコード入出力）、結果画面（ランク・データ一覧・テキスト戦績コピー）をそのまま組み込めます。表示中は背景要素を自動で操作不能（`inert`）にしてフォーカスを閉じ込め、閉じるときに元のフォーカスへ戻します。明暗テーマ、スマホ・PC レイアウト、5 言語に対応しています。

**使いどころ**：開始・読込・一時停止・結果の 4 画面を自前で書き直さずに整えたいゲームカード向けです。プレイ中の 44px ヘッダーやコンポーネント一覧は `community/game-hud-kit`、会話へ戻る・機能制限パネルは `community/game-barrier`、ターン進行やクールダウン制御は `community/game-fsm` を使います。

![community/game-flow-shell で描画したタイトル画面のサンプル](media/flow-shell-preview.webp)

*`community/game-flow-shell` で描画したタイトル画面のサンプル*

## インストール

```sh
hearthroom component add community/game-flow-shell --dir my-game
hearthroom media manifest my-game
```

ファイルは `assets/components/community/game-flow-shell@<バージョン>/` に配置されます。素材マニフェストで `dist/index.mjs` に短いキー名（例：`game-flow-shell`）を付けておくと、将来のアップデートでコードを書き換えずに済みます。

## 最小サンプル

```js
const { createFlowShell } = await import(url('game-flow-shell'));

const shell = createFlowShell({
  container: stageRoot,
  game, // 任意：game.save のつづき・コード入出力と game.assets.preload を自動連携
  sdk,  // 任意：プレイヤー言語を自動取得
  title: 'ハーバー戦術',
  subtitle: '船体が尽きる前に 3 ウェーブ撃退',
  rules: [
    '自分のターンにスキルを選ぶ',
    '強力なスキルはクールダウンに入る',
    '敵をすべて倒すとクリア',
  ],
  difficulties: [
    { id: 'normal', label: 'ノーマル' },
    { id: 'hard', label: 'ハード' },
  ],
  onStart({ mode, difficulty }) {
    if (mode === 'new') startNewMatch(difficulty);
    renderGame();
  },
  onRestart() {
    startNewMatch(shell.difficulty);
    renderGame();
  },
  onPauseChange(paused) {
    setAudioPaused(paused);
  },
  onSaveImport() {
    renderGame();
  },
});

game.on('state:change', () => renderGame()); // 復元・セーブコード読込・コマンド後に画面を同期

await shell.loadAssetGroup('boot', { tips: ['ヒント：防御で次の強攻撃を軽減できます。'] });
shell.showTitle();
```

`url(key)` はカードの素材マニフェストから URL を取得する関数、`game` は `official/game-core` の `createGame` インスタンス（任意）です。

## API

### `createFlowShell(options)`

指定したコンテナ内にオーバーレイ骨格をマウントし、凍結コントローラーを返します。

| パラメータ | 必須 | 説明 |
|---|---|---|
| `container` | はい | オーバーレイをマウントする要素（`.hr-flow-root` とオーバーレイ層を付与） |
| `onStart` | はい | 開始・最初から・つづきからを押したときに `{ mode: 'new' \| 'continue', difficulty? }` で呼ばれるコールバック |
| `onRestart` | はい | 一時停止のやり直し確定、または結果画面の「もう一度遊ぶ」で呼ばれるコールバック |
| `title` | いいえ | タイトル画面および一時停止・結果画面の補助見出しに表示するゲーム名 |
| `subtitle` | いいえ | タイトル画面のサブタイトル |
| `rules` | いいえ | 遊び方の配列（最大 3 行。タイトル画面と一時停止内の遊び方パネルに表示） |
| `difficulties` | いいえ | 難易度選択肢 `[{ id, label }]`（左右キーでも切替可能） |
| `defaultDifficulty` | いいえ | 初期選択する難易度 `id`（省略時は先頭要素） |
| `game` | いいえ | `official/game-core` インスタンス。セーブ有無の判定、自動復元、セーブコード入出力、素材プリロードに使用 |
| `sdk` | いいえ | カード SDK。`locale` 未指定時に `sdk.user.get().locale` を参照 |
| `locale` | いいえ | 表示言語（`zh-Hant`、`zh-Hans`、`en`、`ja`、`ko`） |
| `onPauseChange` | いいえ | 一時停止の開閉に合わせて `(paused: boolean)` を対称に通知 |
| `onOpenSettings` | いいえ | 指定するとタイトル・一時停止に設定ボタンを追加。呼出前に `.hr-vi` の `inert` を解除 |
| `onSaveImport` | いいえ | 一時停止から `game.save.import()` が成功した直後に呼ばれるコールバック |
| `canContinue`、`autoRestore`、`confirmRestart`、`showSaveTransfer`、`showBackToTitle`、`copy` | いいえ | つづきボタン表示、自動復元、やり直し確認、セーブコード欄、タイトルへ戻るボタン、文言上書きのオプション |

### 戻り値のメンバー

| メソッド／プロパティ | 説明 |
|---|---|
| `showLoading({ tip?, progress? })` | 読込画面を表示・更新します（`0..100`、省略時は不確定バー） |
| `loadAssetGroup(group, { tips?, tipIntervalMs?, loader?, onLoaded?, waitForRetry? })` | `game.assets.preload(group)` または独自 `loader` をヒント切替・失敗時再試行付きで実行します |
| `showTitle()` | タイトル画面を開き、`game.save.slots()` にセーブがあれば「つづきから」を自動表示します |
| `openPause()`、`closePause()` | 一時停止メニューを開閉します（`Escape` キーや背景クリックに対応） |
| `showResult({ outcome, headline?, grade?, stats, summary?, shareText? })` | `victory`・`defeat`・`complete` の結果画面を表示し、戦績コピーと再挑戦を提供します |
| `hideAll()` | オーバーレイを閉じて背景の `inert` とフォーカスを戻します |
| `setGame(nextGame)` | 新しい `game` インスタンスを作り直した際に、`shell` を破棄せず再バインドします |
| `setLocale(locale)` | 5 言語を動的に切り替えて表示を更新します |
| `screen`、`paused`、`difficulty` | 現在の画面（`'none' \| 'loading' \| 'title' \| 'pause' \| 'result'`）・一時停止中か・選択中難易度の読み取り専用プロパティ |
| `destroy()` | DOM ノード、キーボードリスナー、タイマーをすべて解放します |

### スタイル調整と補助エクスポート

カードルートで `FLOW_CSS_VARS` の 12 変数（`--hr-flow-bg`、`--hr-flow-backdrop`、`--hr-flow-surface`、`--hr-flow-fg`、`--hr-flow-muted`、`--hr-flow-border`、`--hr-flow-accent`、`--hr-flow-accent-fg`、`--hr-flow-danger`、`--hr-flow-font`、`--hr-flow-radius`、`--hr-flow-top-offset`）を上書きできます。未指定時は `--chat-*` の明暗テーマに追従します。あわせて `FLOW_TEXT`、`OUTCOMES`、`flowLocale`、`normalizeProgress`、`sanitizeOutcome`、`hasAvailableSave`、`formatResultStats`、`copyPlainText` をエクスポートします。

## よくある質問

**`onStart` や `onRestart` で新しい `createGame` インスタンスを作るとき、`shell` も作り直す必要がありますか？**
作り直さず `shell.setGame(nextGame)` を呼んでください。`onStart` の中で `shell` を破棄・再作成するとタイトル画面が閉じなくなる原因になります。

**一時停止からセーブコードを読み込んで成功表示が出たのに、背景画面が更新されません。**
`game.save.import()` はメモリ状態を更新して `state:change` イベントを発行します。`game.on('state:change', render)` を購読するか、`onSaveImport` に再描画処理を渡してください。

**上位パネルや `community/virtual-input` と `Escape` キーが競合しませんか？**
競合しません。スタイルは `@layer hr-comp`・`z-index: 18`（`game-barrier` の 20 や `game-hud-kit` 引き出しの 30 より下）に配置され、上位オーバーレイが開いているときは `Escape` を自動で譲ります。`community/virtual-input` と併用する場合は `onPauseChange: (paused) => input.setEnabled(!paused)` と `onOpenSettings: () => input.openSettings()` を渡してください。

**結果画面の `summary` に AI が生成した文字列を渡しても安全ですか？**
安全です。ルール・数値・要約はすべて `textContent` のみで描画し、`ctx.rng` や `game.state` には一切触れません。
