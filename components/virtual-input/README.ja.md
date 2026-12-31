# タッチ操作とキー設定

タッチ、キーボード、マウス、ゲームパッドに同じ操作を割り当て、ボタンを変更できます。

**使いどころ**：移動・ジャンプ・射撃のような、リアルタイムの操作が必要なゲームに向いています。メニューとボタンだけのカードには必要ありません。

![同じゲーム。スマートフォンではスティックとボタン、パソコンではキーの案内](media/cover.webp)

*同じゲーム。スマートフォンではスティックとボタン、パソコンではキーの案内*

## インストール

いまあるカードに加えるときは、まずコンポーネントを入れます。必要なほかのコンポーネントも一緒に入ります。

```sh
hearthroom component add community/virtual-input --dir my-game
hearthroom media manifest my-game
```

次に 3 つのファイルを設定します。カードごとに一度だけで、ほかのコンポーネントを足すときにやり直す必要はありません。

1. `rules.json`：ない場合は、最小サンプルの内容をそのまま使います。すでにある場合は、`game-launch` のルールを `rules` に足し、`pageMode` を `sandbox` にします。`classic` だったときは、変更後に元のスタイルを確認してください。
2. `welcome.md`：`⟦hearthroom-game-launch⟧` を 1 行加えます。プレイヤーには見えません。別の書き出しがあるときは、それぞれに加えます。
3. `assets/game/main.mjs`：自分のコードを置きます。書き方は最小サンプルと同じです。サンプルに `contexts/` のファイルや `card.json` のツールがあれば、それも加えます。

3 つのファイルを置いたら、素材リストを更新してプレビューを開きます。`assets/` のファイルを追加、変更、削除したときも、同じ手順をやり直します。

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

`Cannot read properties of undefined (reading 'url')` と出るときは、素材リストがまだ更新されていません。書き出しに `⟦hearthroom-game-launch⟧` が見えるときは、`rules.json` に `game-launch` のルールがあるかを確かめてから、素材リストを更新します。既存のカードの確認には `hearthroom card check` を使います。`game check` が使えるのは `game init` で作ったカードだけです。

`hearthroom` コマンドがまだない場合は、[インストール方法](https://cli.hearthroom.club/ja/)を見てください。

## 最小サンプル

空のフォルダーから、手元のプレビューで動くところまでを 4 つの手順で進めます。ポイントは使いません。

**1. 新しいカードを作り、コンポーネントを入れます。**

```sh
hearthroom game init my-game --engine dom --language ja
hearthroom component add community/virtual-input --dir my-game
```

**2. `my-game/rules.json` の中身をすべて次の内容に置き換えます。** コードを起動するためのルールで、設定は一度だけです。

```json
{
  "pageMode": "sandbox",
  "cardFormat": "tavern",
  "mountLayer": "over",
  "rules": [
    {
      "id": "game-launch",
      "name": "Launch game",
      "find": "⟦hearthroom-game-launch⟧",
      "enabled": true,
      "replace": "<script type=\"module\">\nconst manifest = /*hr:manifest*/{\"version\":1,\"assets\":{}}/*/hr:manifest*/;\nconst url = (key) => new URL(manifest.assets[key].url, location.origin).href;\nconst use = (name, file = 'dist/index.mjs') => import(url(Object.keys(manifest.assets).find((k) => k.includes('/' + name + '@') && k.endsWith('/' + file))));\nconst { start } = await import(url('game/main.mjs'));\nawait start({ sdk: window.sdk, manifest, url, use });\n</script>"
    }
  ]
}
```

**3. `my-game/assets/game/main.mjs` を作り、次のコードを貼り付けます。**

```js
export async function start({ sdk, use }) {
  const { createVirtualInput } = await use('virtual-input');

  sdk.stage.open('full');
  const root = sdk.stage.el();
  root.innerHTML = `
    <div id="field" style="position:relative;height:100dvh;overflow:hidden;background:#1b2440">
      <button id="keys" style="position:absolute;top:12px;right:12px;min-height:44px">操作設定</button>
      <div id="ship" style="position:absolute;left:50%;top:40%;font-size:32px">▲</div>
    </div>`;
  const field = root.querySelector('#field');
  const ship = root.querySelector('#ship');

  const input = createVirtualInput({
    container: field,
    storageKey: 'my-game-controls',
    sdk,
    actions: {
      move: {
        type: 'axis2d', label: '移動', touch: 'joystick',
        keys: { up: 'KeyW', down: 'KeyS', left: 'KeyA', right: 'KeyD' },
        altKeys: { up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight' },
      },
      boost: { type: 'button', label: '加速', keys: ['Space'], touch: { kind: 'button', slot: 'primary' } },
    },
  });
  root.querySelector('#keys').onclick = () => input.openSettings();

  let x = 0;
  let y = 0;
  let frame = 0;
  const step = () => {
    const speed = input.pressed('boost') ? 6 : 3;
    const move = input.axis('move');
    x += move.x * speed;
    y += move.y * speed;
    ship.style.transform = `translate(${x}px, ${y}px)`;
    frame = requestAnimationFrame(step);
  };
  step();

  sdk.on('dispose', () => {
    cancelAnimationFrame(frame);
    input.destroy();
  });
}
```

`sdk` はどのカードにも用意されるプラットフォームの窓口です。`use('名前')` は素材リストを見て、入っているコンポーネントを読み込みます。バージョン番号を書かないので、更新してもコードを直す必要はありません。

**4. 素材リストを更新して、プレビューを開きます。**

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

ターミナルに表示された URL を開くと画面が見られます。Ctrl-C でプレビューを終了します。

**表示されるもの**：画面の中央に三角形があります。スマートフォンでは左下のスティックで動かし、「加速」を押し続けると速くなります。パソコンでは WASD か矢印キーで動かし、スペースキーを押し続けて加速します。画面の隅にはキーの案内が出ます。「操作設定」を押すとキーを変えられます。

## API

### `createVirtualInput(options)`

| オプション | 必須 | 説明 |
|---|---|---|
| `container` | はい | ゲーム画面の要素で、この中にスティックとボタンを置きます。`position: relative` を指定してください。 |
| `storageKey` | はい | プレイヤーが変えたキーを保存する名前です。ゲームごとに違う名前にします。 |
| `actions` | はい | ゲームで使う操作です。下の表を参照してください。 |
| `touchLayout` | いいえ | タッチ操作の配置：`joystickMode`（`floating` は指に追従、`fixed` は固定）、`handedness`（`left-stick`、`right-stick`）、`radiusPx`（52）、`deadzone`（0.14）、`safeBottomPx`（16）。`dragStick` を設定すると、タップで選択、ドラッグで移動にできます。最後の節を参照してください。 |
| `gamepad` | いいえ | ゲームパッドを有効にします。項目は下の表を参照してください。 |
| `showKeyHints` | いいえ | パソコンでキーの案内を表示するかどうかで、既定では表示します。 |
| `autoOnly` | いいえ | 最後に使った入力に常に合わせ、モード切り替えを隠します。キーの変更はできます。既定ではオフです。 |
| `acceptKey` | いいえ | キーイベントを受け取る関数です。`true` を返すとそのキーを使い、`false` を返すとゲームやブラウザに任せます。キーを離すと、押した状態は必ず解除されます。 |
| `sdk`、`locale`、`copy` | いいえ | 画面の言語と文言です。`sdk` を渡すとプレイヤーの言語になります。 |
| `storage` | いいえ | 自前の保存方法 `{ get, set }` です。既定ではブラウザーに保存します。 |

### `gamepad` の項目

| 項目 | 説明 |
|---|---|
| `axis` | 左スティックと十字キーで動かす `axis2d` の操作名。 |
| `buttons` | 各操作に使うボタン。`{ 操作: ボタン }` の形で、`'accept'`、`'cancel'`、標準番号 0～11 のいずれかを指定します。同じボタンは一度しか使えません。 |
| `deadzone` | スティックをどこまで倒したら入力とみなすか。0 以上 1 未満で、既定値は 0.2 です。 |
| `back` | 入力欄で文字を打っているときに、入力欄から抜ける操作。省略すると、ゲームパッド本来の「戻る」ボタンを使います。 |
| `accept` | 関数。`false` を返すとゲームパッドの読み取りを止めます。独自のメニューがゲームを覆っているときなどに使います。 |

### 操作の種類

どの操作にも `type` と `label` が必要です。

| `type` | 用途 | 設定 |
|---|---|---|
| `axis2d` | 移動 | `keys: { up, down, left, right }` にキーコードを一つずつ指定し、2 組目は `altKeys` に入れます。`touch: 'joystick'`。 |
| `button` | 一回押す、または押し続ける | `keys` はキーコードの配列です。`mouse: 'left'` または `'right'`、`touch: { kind: 'button', slot: 'primary' }`。 |
| `pointer2d` | 照準、位置の指定 | キーの設定は不要です。 |
| `swipe4` | 上下左右のスワイプ | `on('swipe', …)` で受け取ります。 |

キーコードは、`KeyW`、`Space`、`ArrowUp` のようなブラウザーの `KeyboardEvent.code` です。

### 返されるオブジェクト

| メンバー | 説明 |
|---|---|
| `axis(name)` | 移動方向 `{ x, y }` で、それぞれ -1 から 1 の間です。下向きが正です。 |
| `pressed(name)` | ボタンが押されているかどうかです。 |
| `pointer(name)` | ポインターの位置 `{ x, y, nx, ny, down }` です。`nx`、`ny` は 0 から 1 の割合です。 |
| `scheme` | `touch` / `kbm` / `gamepad` |
| `padHint(action)` | ボタン名とアイコンを返します。未設定の場合は null です。 |
| `bindings()` | 現在のキーボードとマウスの割り当てのコピーです。`bindings:change` を受け取ったら読み直してください。 |
| `padBindings()` | 現在のゲームパッドの割り当てのコピーです。 |
| `rebindPad(action, index)` | 機種別にボタンを入れ替えます。無効または固定の場合は false を返します。 |
| `customized()` | キーまたはボタンを初期設定から変更していると true になります。 |
| `on(event, fn)` | `action`、`axis`、`swipe`、`navigate`、`gamepad:change`、`scheme:change`、`bindings:change`、`settings` を監視し、解除する関数を返します。 |
| `openSettings()`、`closeSettings()` | 操作設定を開閉します。開いている間、ゲームには操作が届きません。 |
| `resetBindings()` | 既定のキーに戻します。 |
| `setEnabled(on)` | ストーリーの再生中など、すべての操作を一時停止・再開します。 |
| `showMonitor(on)`、`subscribeDebug(fn)` | 現在の入力値を表示します。デバッグ用です。 |
| `destroy()` | すべての要素と監視を取り除きます。 |

ほかに、画面を持たない `createInputCore` と、`keyLabel`、`shapeStick`、`isTextTarget`、`inputLocale`、`VIRTUAL_INPUT_TEXT` もエクスポートしています。

## エラー処理

設定が正しくないと、`createVirtualInput` は `TypeError` を発生させます。

| メッセージ | 原因と対処 |
|---|---|
| `container must be an element` | 要素がまだページに置かれていないか、セレクターが間違っています。 |
| `storageKey is required` | `storageKey` を指定していません。 |
| `actions must name at least one action` | `actions` が空です。 |
| `action "…" needs a type and a label` | この操作に `label` がありません。 |
| `action "…" keys need up, down, left and right` | `axis2d` は 4 方向をすべて書きます。使わない方向は `null` にします。 |
| `action "…" keys must be a list of key codes` | `button` の `keys` は `['Space']` のような配列にします。 |

ブラウザーに保存できない場合もエラーにはならず、再読み込みすると既定のキーに戻るだけです。

## 制限とよくある質問

**スティックが画面の外に出たり、位置がずれたりします。**
`container` に `position: relative` が指定されていないか、高さがありません。

**毎フレーム読み取る必要がありますか？**
移動や押し続ける操作では必要です。ゲームループの中で `axis()` と `pressed()` を読み取ります。一回押したことだけを知りたい場合は、`on('action', …)` を使います。

**プレイヤーが入力欄に文字を打っているとき、キャラクターは動きますか？**
動きません。入力欄にフォーカスがある間、キー入力はゲームの操作になりません。

**ゲームパッドに対応していますか？**
はい。ゲームにフォーカスを合わせ、ボタンを押してください。ブラウザーが標準配列で認識する Xbox、PlayStation、Nintendo Switch Pro コントローラーに対応します。機種が不明な場合はボタンの位置を表示します。

左スティックと方向ボタンで移動できます。決定と戻るは機種に応じて A／B または ×／○ です。自動モードでは最後に使った機器の表示に切り替わります。操作設定で操作を選び、新しいボタンを押すと割り当てが入れ替わり、機種別に保存されます。

ブラウザーがアクセスを制限している場合や標準配列がない場合も、タッチやキーボード、マウスが使えます。

```js
const input = createVirtualInput({
  container: field, storageKey: 'my-controls', autoOnly: true,
  actions: {
    move: { type: 'axis2d', label: 'Move', touch: 'joystick',
      keys: { up: 'KeyW', left: 'KeyA', down: 'KeyS', right: 'KeyD' } },
    use: { type: 'button', label: 'Use', keys: ['Space'] },
    back: { type: 'button', label: 'Back', keys: ['Escape'] }
  },
  gamepad: { axis: 'move', buttons: { use: 'accept', back: 'cancel' }, back: 'back' }
})
input.on('gamepad:change', () => { field.title = input.padHint('use').label })
```

## タップで選択し、ドラッグで移動する

`touchLayout.dragStick` を設定すると、ドラッグしたときだけスティックが現れます。タップはそのままゲームに届きます。

| 項目 | 説明 |
|---|---|
| `region` | ドラッグを始められる範囲。`'half'` はスティック側の半分、`'all'` は画面全体です。既定値は `'half'`。 |
| `thresholdPx` | 指がどれだけ動いたらドラッグとみなすか。単位は CSS ピクセルで、既定値は 10 です。 |
| `accept` | `(start, event)`。その距離に達したときに一度だけ呼ばれます。`true` を返すとスティックが、`false` を返すとゲームが操作を受け取ります。省略すると常にスティックが受け取ります。 |

```js
const pad = createVirtualInput({
  container: field, storageKey: 'controls', autoOnly: true,
  actions: { move: { type: 'axis2d', label: 'Move', touch: 'joystick',
    keys: { up: 'KeyW', down: 'KeyS', left: 'KeyA', right: 'KeyD' } } },
  touchLayout: { dragStick: { region: 'all', thresholdPx: 10,
    accept: (start, event) => start.target === field && event.isPrimary } },
  acceptKey: event => !event.isComposing && !event.ctrlKey && !event.metaKey,
})
const refresh = () => { field.title = pad.bindings().move.up.filter(Boolean).join(' / ') }
refresh()
pad.on('bindings:change', refresh)
```
