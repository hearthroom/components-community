# ゲームヘッダーとコンポーネント一覧

このコンポーネント（`community/game-hud-kit`）は、全画面のゲームカードに専用のヘッダーを付けます。戻るボタン、ゲームタイトル、必要に応じて操作設定ボタンとサウンドボタン、そして**コンポーネント**ボタンです。押すとドロワーが開き、カードが使っている公式コンポーネントが並びます。各行にはワンタップでコピーできるインストールコマンドとコンポーネントページへのリンクがあるので、遊んだプレイヤーが作者でもあれば、その機能をそのまま自分のカードに使えます。ほかに、ターン状況バーの置き場所、プレイ画面上の 1 行ガイド、短いフェーズ表示も備えています。

UI 文言は 5 言語（繁・簡・英・日・韓）を内蔵し、配色は会話ページのテーマに合わせてライト・ダークの両方に対応します。

**使いどころ**：全画面のゲームカード、とくに他の作者にコンポーネントを紹介したいデモカードやテンプレートカードに向いています。カードが自前のヘッダーを描いている場合や、全画面を開かず会話の中だけで動く場合は不要です。

![community/game-hud-kit で表示した全画面ゲームのヘッダーとコンポーネント一覧ドロワー](media/preview.webp)

*`community/game-hud-kit` で表示した全画面ゲームのヘッダーとコンポーネント一覧ドロワー*

## インストール

```sh
hearthroom component add community/game-hud-kit --dir my-game
hearthroom media manifest my-game
```

`community/game-barrier` が必要です（ヘッダーの戻るボタンはバリアの閉じるボタンです）。2 行目の実行後、素材マニフェストで `dist/index.mjs` に短いキー名（例：`game-hud-kit`）を付けてください。

## 最小サンプル

```js
const { createGameHud } = await import(url('game-hud-kit'));

const hud = createGameHud({
  container: root,          // ステージ内のカードのルート要素
  barrier,                  // community/game-barrier から
  sdk,
  field: playArea,          // ガイドとフェーズ表示はこの要素の上に重なります
  title: 'スターポート演習場',
  components: [
    { id: 'community/virtual-input', name: 'バーチャル入力', role: '1 つの操作定義でスティック・ダッシュ・キー設定を動かします。' },
    { id: 'official/game-core', name: 'ゲームコア', role: '入力を記録し、終了後に軌跡を再生します。' },
  ],
  settingsAction: { onClick: () => input.openSettings() },
  audio: { muted: false, onToggle: (muted) => adapter.setMuted(muted) },
});

hud.showTip('WASD で船を動かし、光るコアを取りましょう', { autoHideMs: 0 });
// プレイヤーが最初に操作したとき：
hud.playerActed();
// ドロワーが開いている間はゲームループを止めます：
if (hud.drawerOpen) return;
```

## API

### `createGameHud(options)`

`container` の先頭にヘッダーと状況バーの置き場所を挿入し、制御オブジェクトを返します。`container` がないと `TypeError` を投げます。

| パラメーター | 必須 | 既定値 | 説明 |
|---|---|---|---|
| `container` | はい | — | カードのルート要素。先頭にヘッダーと `statusSlot` を置き、ドロワーは要素全体を覆います |
| `title` | いいえ | `''` | ヘッダーに出すゲームタイトル |
| `components` | いいえ | `[]` | `[{ id, name, role, installCmd? }]`：カタログ ID と、プレイヤーの言語での名前、このカードでの役目を 1 文で |
| `barrier` | いいえ | — | `community/game-barrier` の制御オブジェクト。その閉じるボタンがヘッダーの戻るボタンになります |
| `field` | いいえ | `container` | プレイ画面の要素。ガイドとフェーズ表示はこの上に重なります |
| `settingsAction` | いいえ | — | `{ onClick, label? }`：⚙ ボタンを表示します。ふつうは操作設定を開きます |
| `audio` | いいえ | — | `{ muted, onToggle(muted) }`：サウンドボタンを表示します |
| `drawerToggle` | いいえ | — | `{ label, checked, onChange(on) }`：ドロワー上部のスイッチ 1 つ |
| `header` | いいえ | `true` | `false` でヘッダーを描きません。`barrier.closeButton()` と `openComponentsDrawer()` を呼ぶボタンを自分で置きます |
| `buttons` | いいえ | `{}` | `{ settings?, sound?, components? }`：`false` でそのボタンを隠します（戻るボタンは隠せません） |
| `icons` | いいえ | `{}` | `{ settings?, sound?, muted?, components? }`：内蔵アイコンの代わりに使う SVG 文字列または要素 |
| `sdk`・`locale`・`copy` | いいえ | 自動判定 | 言語の取得元、言語の指定、または `HUD_TEXT` の任意の文言の上書き |
| `hostname` | いいえ | `location.hostname` | コンポーネントページとガイドのリンクに使うサイト |

### 戻り値とその他のエクスポート

| メンバー | 説明 |
|---|---|
| `statusSlot` | ヘッダー下の空要素。ターン状況バー（`community/game-turn-ux`）を入れます |
| `setTitle(text)`・`setPhase(text)` | タイトルを変える、またはタイトルの後に短いフェーズ名を出します |
| `setMuted(on)` | `onToggle` を呼ばずにサウンドボタンを更新します |
| `showTip(text, { autoHideMs?, dismissOnAction?, inline?, host? })` | プレイ画面上に 1 行ガイドを出します（既定 5 秒、`0` で自動では消えません）。`inline` なら `host` の先頭に置きます |
| `hideTip()`・`playerActed()` | ガイドを閉じます。`playerActed` は `dismissOnAction: false` で出したもの以外を閉じます |
| `showBanner(text, subtitle?, ms?)` | 中央のフェーズ表示を `ms` ミリ秒（既定 1200）出します。視差効果を減らす設定では静かに消えます |
| `openComponentsDrawer()`・`closeComponentsDrawer()`・`drawerOpen` | ドロワーの開閉、またはゲームを覆っているかの確認 |
| `destroy()` | 追加したすべての要素とリスナーを取り除きます |
| `HUD_CSS_VARS`・`headerButtons`・`iconSource`・`HUD_BUTTONS` | テーマ変数の名前と、`buttons`・`icons` を支える補助関数 |
| `siteOf`・`componentUrl`・`guideUrl`・`drawerItems`・`installCommand`・`copyText`・`HUD_TEXT`・`hudLocale` | ドロワーが使うリンク生成と補助関数 |

### 見た目とボタンのカスタマイズ

CSS カスタムプロパティで見た目を変えられます。値はページのカスケードで読まれるので、カードのライト・ダーク用セレクターごとに別の値を設定できます。

```css
/* Set on the card root or any ancestor; anything left unset follows the chat theme. */
.my-game {
  --hr-hud-bg: #10192b;        /* header background */
  --hr-hud-fg: #f4f1e8;        /* header text and icons */
  --hr-hud-muted: #9aa6bd;     /* phase text, muted sound button */
  --hr-hud-border: #2b3954;    /* header line and button borders */
  --hr-hud-surface: #18233a;   /* header buttons */
  --hr-hud-accent: #ffb547;    /* focus rings, drawer links and switch */
  --hr-hud-font: "Noto Sans TC", system-ui, sans-serif;
  --hr-hud-radius: 8px;        /* header buttons */
  --hr-hud-height: 48px;       /* keep 44px or more for touch */
}
```

`buttons` で右側のボタンを個別に消したり、`icons` でアイコンを差し替えたりできます（`settings`・`sound`・`muted`・`components`）。戻るボタンは `community/game-barrier` のもので、ヘッダーを表示している限り常に残ります。`header: false` にするとヘッダーを描かず、状況バーの置き場所・ガイド・フェーズ表示・ドロワーはそのまま使えます。

```js
createGameHud({
  container: root, barrier, sdk, title, components,
  audio: { muted: false, onToggle },
  buttons: { sound: false },                       // hide one right-hand button
  icons: { components: '<svg viewBox="0 0 18 18">…</svg>' },  // SVG markup or an element
});

// No header at all: place your own entry points.
const hud = createGameHud({ container: root, sdk, components, header: false });
myBar.append(barrier.closeButton());
myMenuItem.onclick = () => hud.openComponentsDrawer();
```

## よくある質問

**ヘッダーにモデル・ポイント・録画ボタンがないのはなぜですか？**
カード上部のホストの操作列にすでに表示されているからです。ヘッダーにも置くと、食い違うかもしれない場所が 2 つになります。

**コンポーネントのリンクはどこを開きますか？**
カードを遊んでいるサイトのコンポーネントページを、プレイヤーの言語で開きます。ローカルのプレビューでは公開サイトを開きます。

**クリップボードが使えないときは？**
その行に読み取り専用の欄が出て、インストールコマンドが選択された状態になるので、手動でコピーできます。

**ドロワーが開いているとき、Esc はゲームに届きますか？**
届きません。Esc でドロワーが閉じ、キーはそこで止まるので、入力レイヤーで Esc に割り当てた操作が同時に動くことはありません。同じ対象のリスナーは登録順に動くので、入力コンポーネントより先にヘッダーを作るか、自前の Esc 処理で `hud.drawerOpen` を確認してください。
