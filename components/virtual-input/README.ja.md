# タッチ・キーボード操作

このコンポーネント（`community/virtual-input`）は、1 つの操作定義からスマホのタッチ操作と PC のキーボード・マウス操作の両方をまとめて扱います。移動スティック、アクションボタン、スワイプ、ポインターなどの操作を宣言するだけで、スマホでは仮想スティックとボタン、PC では折りたためるキー一覧カードを表示し、操作設定画面（操作切替、フローティング／固定スティック、利き手切替、キー変更と競合入れ替え）まで備えています。

UI 文言は 5 言語（繁・簡・英・日・韓）を内蔵し、配色は会話ページのテーマに自動で合わせます。

**使いどころ**：スマホと PC の両方で遊ぶアクション、リアルタイム、ボードゲームなど、スティックやショートカットキーが必要なカードに向いています。通常のボタンクリックだけで完結するカードには不要です。

![community/virtual-input で表示した仮想スティックとタッチ操作ボタン](media/preview.webp)

*`community/virtual-input` で表示した仮想スティックとタッチ操作ボタン*

## インストール

```sh
hearthroom component add community/virtual-input --dir my-game
hearthroom media manifest my-game
```

`official/game-core` への依存はありません。2 行目の実行後、素材マニフェストで `dist/index.mjs` に短いキー名（例：`virtual-input`）を付けてください。

## 最小サンプル

```js
const { createVirtualInput } = await import(url('virtual-input'));

const input = createVirtualInput({
  container: document.querySelector('#stage'),
  storageKey: 'my-game-controls',
  sdk,
  actions: {
    move: {
      type: 'axis2d', label: '移動', touch: 'joystick',
      keys: { up: 'KeyW', down: 'KeyS', left: 'KeyA', right: 'KeyD' },
      altKeys: { up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight' },
    },
    fire: { type: 'button', label: '発射', touch: { kind: 'button', slot: 'primary' }, keys: ['Space'] },
  },
});

// ゲームループ内で取得：
const { x, y } = input.axis('move');
if (input.pressed('fire')) shoot();

// 操作設定を開く（通常は上部バーの設定ボタンから）：
settingsButton.onclick = () => input.openSettings();
// 終了時に片付け：input.destroy();
```

## API

### `createVirtualInput(options)`

入力レイヤーを作成し、タッチ UI とキー一覧カードを配置してコントローラーを返します。`container` または `storageKey` が欠けると `TypeError` を投げます。

| パラメータ | 必須 | 既定値 | 説明 |
|---|---|---|---|
| `container` | はい | — | タッチ UI、キー一覧、設定画面を配置するコンテナ要素 |
| `storageKey` | はい | — | プレイヤーのキー設定とタッチ設定を保存するキー名 |
| `actions` | はい | — | 操作定義：`axis2d`（`keys` の各方向は単一キーコード文字列、予備は `altKeys`）、`button`（`keys` は配列、`mouse: 'left' \| 'right'` と `hint: { group?, hidden? }` 指定可）、`swipe4`、`pointer2d` |
| `touchLayout` | いいえ | `{}` | タッチ設定：`joystickMode`（`'floating' \| 'fixed'`）、`handedness`（`'left-stick' \| 'right-stick'`）、`radiusPx`（`52`）、`deadzone`（`0.14`）、`safeBottomPx` |
| `showKeyHints` | いいえ | `true` | キーボードモード時に右下のキー一覧カードを表示するか |
| `sdk` | いいえ | `null` | 任意。プレイヤーの言語判定に使用 |
| `locale`、`copy` | いいえ | 自動判定 | 言語指定、または `VIRTUAL_INPUT_TEXT` の一部上書き |
| `storage` | いいえ | `localStorage` | 自前の `{ get(key), set(key, value) }` ストレージ |

### 戻り値とその他のエクスポート

| メンバー | 説明 |
|---|---|
| `scheme` | 現在の操作方式（`'touch'` または `'kbm'`） |
| `axis(name)` | `axis2d` 操作の現在値 `{ x, y }` |
| `pressed(name)` | `button` 操作が押されているか |
| `pointer(name)` | `pointer2d` 操作の `{ x, y, nx, ny, down }` |
| `on(event, cb)` | `'action'`・`'axis'`・`'swipe'`・`'scheme:change'`・`'bindings:change'`・`'settings'` を購読（解除関数を返します） |
| `openSettings()`、`closeSettings()` | 操作設定画面を開閉（表示中はゲーム入力を一時停止） |
| `resetBindings()` | すべてのキー設定を初期値へ戻します |
| `setEnabled(on)` | 全入力の有効／停止を切り替え |
| `showMonitor(on)`、`subscribeDebug(cb)` | 1 行デバッグバーの表示切替、または入力スナップショット購読 |
| `destroy()` | リスナーと生成した DOM をすべて削除 |
| `createInputCore`、`keyLabel`、`shapeStick`、`isTextTarget`、`VIRTUAL_INPUT_TEXT`、`inputLocale` | UI なしのコアと補助関数 |

## よくある質問

**AZERTY など非 QWERTY キーボードでも W／A／S／D と表示されるのはなぜですか？**
物理キー位置（`KeyboardEvent.code`）で判定しており、キー表示名は QWERTY 配列を基準にしています。配列が違っても同じ指の位置で操作できます。

**ゲームパッドやポインターロックには対応していますか？**
対応していません。ゲーム環境で開放されていない API のため、タッチ・キーボード・通常ポインターのみ扱います。

**テキスト入力欄に打ち込んでいる最中にショートカットが誤爆しませんか？**
しません。入力欄にフォーカスがある間は単キー操作を自動で一時停止し、フォーカスが外れると再開します。

**タッチ操作を使わずキーボードショートカットだけのカードではどうなりますか？**
`actions` に `touch` 指定が 1 つもなければ、タッチ UI は一切描画されません。

**固定スティックや右スティック配置にすると左下の表示と重なりませんか？**
重なりません。固定スティックや右手配置で左下にコントロールが来るときは、底面マージンが自動で 144px 以上に引き上げられます。
