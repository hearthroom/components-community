# ゲーム上部バー

全画面ゲームの上に置く上部バーです。ゲーム名、現在の段階、設定、音、そして「コンポーネント」ボタンがあり、押すとこのカードで使っているコンポーネントが一覧で表示されます。操作のヒントや段階の見出しも表示できます。

点数や体力は表示せず、音も鳴らしません。音のボタンが押されたら、ミュートするようにコード側へ知らせます。

**使いどころ**：上部バーをそろえたい全画面のゲームに向いています。タイトル・一時停止・結果の画面には `community/game-flow-shell` を使います。

![game-hud-kit で表示したゲームの上部バーと、開いたコンポーネント一覧](media/cover.webp)

*game-hud-kit で表示したゲームの上部バーと、開いたコンポーネント一覧*

## インストール

いまあるカードに加えるときは、まずコンポーネントを入れます。必要なほかのコンポーネントも一緒に入ります。

```sh
hearthroom component add community/game-hud-kit --dir my-game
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
hearthroom component add community/game-hud-kit --dir my-game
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
  const { createGameHud } = await use('game-hud-kit');

  sdk.stage.open('full');
  const root = document.createElement('div');
  root.style.height = '100dvh';
  sdk.stage.el().append(root);

  const hud = createGameHud({
    container: root,
    sdk,
    title: '星港の操縦演習場',
    audio: { muted: false, onToggle: (muted) => console.log(muted) },
    components: [
      { id: 'community/game-hud-kit', name: 'ゲーム上部バー', role: 'この上部バーとコンポーネント一覧です。' },
    ],
  });
  hud.setPhase('第 1 ウェーブ');
  hud.showTip('右上の「コンポーネント」を押してみてください', { autoHideMs: 0 });
}
```

`sdk` はどのカードにも用意されるプラットフォームの窓口です。`use('名前')` は素材リストを見て、入っているコンポーネントを読み込みます。バージョン番号を書かないので、更新してもコードを直す必要はありません。

**4. 素材リストを更新して、プレビューを開きます。**

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

ターミナルに表示された URL を開くと画面が見られます。Ctrl-C でプレビューを終了します。

**表示されるもの**：上にバーがあり、ゲーム名と「第 1 ウェーブ」が表示され、その下にヒントが 1 つ出ます。「コンポーネント」を押すと一覧が開き、各項目のインストールコマンドをコピーできます。

## API

### `createGameHud(options)`

| オプション | 初期値 | 説明 |
|---|---|---|
| `container` | 必須 | バーはこの要素の一番上に置かれ、コンポーネント一覧は全体を覆うので、高さが必要です。 |
| `title` | 空欄 | ゲーム名です。 |
| `components` | `[]` | 自分で記入するコンポーネント一覧：`{ id, name, role }`。`id` は `community/game-hud-kit` のように省略せずに書きます。 |
| `barrier` | なし | `community/game-barrier` の `createBarrier()` で作ったオブジェクトです。渡した場合にだけ戻るボタンが表示されます。 |
| `field` | `container` と同じ | ヒントと見出しを表示する要素です。 |
| `settingsAction` | なし | `{ onClick, label }`。渡した場合にだけ設定ボタンが表示されます。 |
| `audio` | なし | `{ muted, onToggle(muted) }`。渡した場合にだけ音のボタンが表示されます。 |
| `drawerToggle` | なし | 一覧の一番上に置くスイッチ：`{ label, checked, onChange }`。 |
| `header`、`buttons` | すべて表示 | `header` を `false` にするとバー全体を隠し、`{ sound: false }` のように指定すると特定のボタンを隠します。 |
| `icons` | 内蔵 | アイコンを差し替えます。SVG の文字列か要素を指定します。 |
| `sdk`、`locale`、`copy` | プレイヤーの言語 | 画面の言語と文言です。`sdk` も `locale` も渡さないと英語になります。 |

| メンバー | 説明 |
|---|---|
| `setTitle(text)`、`setPhase(text)` | 名前や段階を変えます。段階は空欄にすると非表示になります。 |
| `setMuted(on)` | 音のボタンの見た目を更新します。 |
| `showTip(text, { autoHideMs, dismissOnAction, inline, host })` | ヒントを表示します。一度に 1 つ、最大 2 行です。初期設定では 5 秒で閉じ、0 にすると自動では閉じません。 |
| `hideTip()`、`playerActed()` | ヒントを閉じます。プレイヤーが操作したときに `playerActed()` を呼ぶと、ヒントが自然に閉じます。 |
| `showBanner(text, subtitle?, ms?)` | 見出しを表示します。初期設定は 1.2 秒です。 |
| `openComponentsDrawer()`、`closeComponentsDrawer()`、`drawerOpen` | 一覧の開閉と、今開いているかどうかです。 |
| `statusSlot` | バーの下の空きスペースです。`community/game-turn-ux` のような独自の状態表示を置けます。 |
| `destroy()` | 取り除きます。 |

ほかに `guardPointerClick`、`placeCallout`、`installCommand(id)`、`componentUrl(id, options)`、`guideUrl(options)`、`drawerItems`、`copyText`、`siteOf`、`headerButtons`、`iconSource`、`hudLocale` と、`HUD_TEXT`、`HUD_BUTTONS`、`HUD_CSS_VARS`（`--hr-hud-bg` など、変更できる色の変数）もエクスポートしています。

### `guardPointerClick(root, surface?, signal?)`

ボタン A を押した直後に同じ座標へ新しいダイアログやボタン B が重なったとき、1 回のタップやクリックで B まで誤って押されるのを防ぎます。キーボード・スクリーンリーダー・プログラムからの操作（`detail === 0`）はどちらの使い方でもそのまま通します。

使い方は 2 通りあります。

- **引数 1 つ（`guardPointerClick(root)` または `guardPointerClick(root, signal)`）**：通常の `click` ボタンを使う画面向けの安全な既定モードです。タッチでもマウスでも通常のボタンはそのまま動作し、押した対象 A とは別の新しく現れた対象 B へ流れた `click`（`detail > 0`）だけを止めます。
- **`surface` を明示（`guardPointerClick(root, surface, signal?)`）**：ボタンが `pointerup` で確定する領域向けです。`surface` 内の主ボタン `pointerup` に続く合成 `click`（`detail > 0`）をすべて止め、領域外のクリックには影響しません。

上部バーやスタイルを読み込まず、この関数だけ単独で取り込めます。

```js
const { guardPointerClick } = await use('game-hud-kit', 'dist/guard-pointer-click.mjs');
// 引数 1 つ：通常の click ボタンはそのまま、A -> B の貫通だけを防止
const dispose = guardPointerClick(stageRoot, abortController.signal);
// pointerup で確定する領域を明示する場合：
// const dispose = guardPointerClick(stageRoot, hudLayer, abortController.signal);
```

| 引数 | 初期値 | 説明 |
|---|---|---|
| `root` | 必須 | キャプチャ段階で `pointerdown`・`pointercancel`・`click` を受け取る外側の要素です。 |
| `surface` | 省略（対象切替モード） | `pointerup` で操作を確定する領域です。省略時は `AbortSignal` を直接渡せます。 |
| `signal` | なし | 省略可能な `AbortSignal` です。中断時にリスナーを自動で外します。 |

何度呼んでも安全な `dispose()` 関数を返します。

### `createAndroidFullscreen(options?)`

Android のスマートフォン・タブレット（PC 版サイトを表示中の Android タブレットを含む）で、プレイヤーの最初のタップ時にホスト側の全画面ボタン（`[data-lt="fullscreen"]`）を自動で押し、プラットフォームのダイアログを全画面内に保ちます。iOS・デスクトップブラウザー・ホーム画面からの PWA 起動では何もしません。プレイヤーが自分で全画面を終了した場合は設定を記憶して強制し直さず、アプリ切替・画面ロック・ヘッダー再描画は終了扱いしません。

上部バーやスタイルを読み込まず、このモジュールだけ単独で取り込めます。

```js
const { createAndroidFullscreen, fullscreenLabel } = await use('game-hud-kit', 'dist/android-fullscreen.mjs');
const fs = createAndroidFullscreen({ target: stageRoot, onChange: (s) => renderToggle(s) });
// fs.supported() が true のときだけ設定トグルを表示し、ラベルに fullscreenLabel(locale) を使う
```

| オプション | 初期値 | 説明 |
|---|---|---|
| `target` | `doc` | 最初のタップを監視する要素です。 |
| `storageKey` | `'lt.android.fullscreen.v1'` | プレイヤーの終了選択を保存する `localStorage` キーです。 |
| `selector` | `'[data-lt="fullscreen"]'` | ホストの全画面ボタンのセレクターです。 |
| `onChange` | なし | 状態変化時に `{ supported, enabled, active }` で呼ばれます。 |
| `signal` | なし | 省略可能な `AbortSignal` です。中断時に自動で片付けます。 |

`{ supported(), enabled, isActive(), setEnabled(on), sync(), dispose() }` を返します。同ファイルから `isAndroidDevice(win?)`・`isStandaloneDisplay(win?)`・`fullscreenLabel(locale?)`・`FULLSCREEN_LABELS` もエクスポートしています（`dist/index.mjs` からも利用できます）。

### `placeCallout(input)`

顔・操作エリア・すでに置いた枠を避けて、1 つの吹き出し枠を置く場所を計算します。純粋な関数で、DOM を読まず、文字を測らず、誰が先に話すかも決めません。枠の大きさは実測した値を渡し、枠ひとつにつき 1 回呼んでください。

上部バーやスタイルを読み込まず、この関数だけ単独で取り込めます。

```js
const { placeCallout } = await use('game-hud-kit', 'dist/place-callout.mjs');
```

| 入力 | 初期値 | 説明 |
|---|---|---|
| `bounds` | 必須 | 同じ画面座標での使える矩形 `{ x, y, width, height }`。 |
| `anchor` | `null` | 枠が誰のものか。顔などの矩形 `{ x, y, width, height }`、点 `{ x, y }`、または `null`。画面外なら見えないものとし、矩形の一部だけが見えているときは、見えている部分で計算します。 |
| `size` | 必須 | 実測した枠の大きさ `{ width, height }`。 |
| `avoid` | `[]` | 顔や操作エリアなど避けたい矩形。 |
| `placed` | `[]` | 画面にすでに置いた枠。 |
| `order` | `['top', 'bottom', 'left', 'right']` | 試す方向の順番。 |

`order` の順に上・下・左・右を試し、枠を画面端に沿って内側へ収めてから、枠としっぽが `avoid` や `placed` にぶつかる方向を捨てます。枠は選んだ方向でアンカーから 8 ピクセル離れます。矩形を渡すと辺から数えるので、同じ顔の矩形を `anchor` と `avoid` の両方に渡せます。上に入らなければ、枠は顔の下か横に移ります。

置けるときは `{ ok: true, side, box, from, tail }` を返します。`box` は `{ x, y, width, height }`、`from` はしっぽがアンカーから出る位置、`tail` はしっぽが枠の辺につく端点で、`from` から `tail` へ描きます。`anchor` が `null` か画面外なら `from` と `tail` は `null` になり、画面の外の人を指しません。どの方向もぶつかるときは `{ ok: false, side: null, box: null, from: null, tail: null, bounds }` と使える範囲を返します。

**推理ゲームの証言。** 証言は証人の顔の上に置きます。横長の低い画面で上が入らなければ顔の下へ、どちらも入らなければ横へ回します。証人が画面外ならしっぽは描きません。どこにも置けないときは確保しておいた読み物エリアでスクロールさせ、必読の内容を消さないでください。

```js
const pos = placeCallout({
  bounds: readingArea,
  anchor: speakerVisible ? faceRect : null,
  size: measuredLineSize,
  avoid: [faceRect, ...otherFaces, controlsRect],
  placed: placedTestimonies,
});
if (pos.ok) drawCallout(pos.box, pos.from, pos.tail); // pos.tail === null ならしっぽを描かない
else showReservedReadingArea(pos.bounds); // 必読の内容は確保したエリアでスクロールして読めるようにする
```

**リアルタイム戦術の警報。** ロックした目標の警報を先に置き、その枠を `placed` に入れてから仲間の短いセリフを並べます。セリフが置けないときは一時的に隠し、警報や操作を塞がないようにします。

```js
const alert = placeCallout({ bounds: safeArea, anchor: targetPoint, size: alertSize, avoid: [commandBar] });
const chatter = placeCallout({
  bounds: safeArea, anchor: allyPoint, size: chatterSize,
  avoid: [commandBar], placed: alert.ok ? [alert.box] : [],
});
if (alert.ok) drawCallout(alert.box, alert.from, alert.tail);
if (chatter.ok) drawCallout(chatter.box, chatter.from, chatter.tail);
else hideChatter();
```

## エラー処理

| メッセージや状況 | 原因と対処 |
|---|---|
| `createGameHud needs a container` | コンテナがありません。 |
| `guardPointerClick needs a root target` / `guardPointerClick needs a surface target` | 有効な DOM 要素または `EventTarget` を渡してください。 |
| `placeCallout needs ...` | 有効な `bounds`・`size`・`anchor`（または `null`）と、`top`・`bottom`・`left`・`right` からなる `order` を渡してください。 |
| `Component ids look like official/<name>` | いずれかのコンポーネントの `id` に `official/` か `community/` が付いていません。このエラーは「コンポーネント」を押したときに初めて出るので、先に自分で一度押してください。 |
| `components must be an array` | `components` が配列ではありません。このエラーも「コンポーネント」を押したときに初めて出ます。 |
| コピーの失敗 | エラーは投げず、画面が選択できるテキストに切り替わります。 |

## 制限とよくある質問

**戻るボタンがないのはなぜですか？**
戻るボタンは `community/game-barrier` が提供します。このコンポーネントを入れると一緒に入るので、作成して `barrier` に渡してください。

**一覧は、カードに入っているコンポーネントを自動で見つけますか？**
いいえ。`components` は自分で記入してください。

**一覧を開いている間、ゲームは止まりますか？**
止まりません。ゲームループの中で `hud.drawerOpen` を確認してください。

**途中で言語を変えられますか？**
先に `destroy()` してから、新しい `locale` で作り直します。
