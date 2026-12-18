# Phaser 2D ゲームエンジン

このコンポーネント（`community/engine-phaser`）を使うと、定番の 2D Web ゲームエンジンである Phaser で全画面のゲームを描画できます。スコアやルール、セーブは `community/game-core` に任せ、Phaser 側は状態の描画とタップ入力の変換だけに集中できます。画面リサイズ、バックグラウンド時の一時停止、モバイルでの初回タップ音声アンロック、終了時の片付けまで自動で処理します。

Phaser 4.3.0 本体、連携ラッパー、そのまま遊べる港のサンプル画面（`dist/templates/harbor.mjs`：`harborScene` と港の定義をエクスポート。詳細は `community/template-harbor`）を同梱しています。

**使いどころ**：スプライト、タイルマップ、軽い物理演算、トゥイーン演出を使う 2D ゲーム向けです。3D なら `community/engine-three` を選びます。ボタンやテキスト、カード UI だけで組めるゲームにはどちらも不要で、通常の HTML だけで十分です。

![community/engine-phaser で描画した 2D 港サンプル画面](media/harbor-2d.webp)

*`community/engine-phaser` で描画した 2D 港サンプル画面*

## インストール

```sh
hearthroom component add community/engine-phaser --dir my-game
hearthroom media manifest my-game
```

インストール時に `community/game-core` も自動で入ります。ファイルは `assets/components/community/engine-phaser@<バージョン>/` に配置されます。マニフェストで `dist/phaser.esm.min.js` に `engine/phaser`、`dist/index.mjs` に `engine/adapter` のような短いキー名を付けておくと、将来のアップデートでコードを書き換えずに済みます。

## 最小サンプル

```js
const Phaser = (await import(url('engine/phaser'))).default;
const { createPhaserAdapter } = await import(url('engine/adapter'));

const scene = {
  preload(ctx) { ctx.load('boat'); },              // 素材マニフェストのキー名
  create(ctx) {
    const { boat } = ctx.game.state;
    ctx.sprite = ctx.scene.add.image(boat.x * 64, boat.y * 64, 'boat');
    ctx.scene.input.on('pointerdown', (p) => ctx.dispatch('move', { x: p.x, y: p.y }));
  },
  onEvents(ctx, events) {
    for (const e of events) if (e.type === 'boat:moved') ctx.sprite.setPosition(e.x * 64, e.y * 64);
  },
};

sdk.stage.open('full');
const adapter = createPhaserAdapter({ Phaser, sdk, scene });
await adapter.mount(sdk.stage.el(), game);
```

`url(key)` はカードの素材マニフェストから URL を取得する関数、`game` は `community/game-core` の `createGame` が返すインスタンスです。

## API

### `createPhaserAdapter(options)`

シーン定義と環境 SDK を結びつけた Phaser コントローラーを作成します。

| パラメータ | 必須 | 説明 |
|---|---|---|
| `Phaser` | はい | `engine/phaser` から読み込んだ Phaser 4 モジュール |
| `sdk` | はい | ゲーム環境から渡される SDK オブジェクト |
| `scene` | はい | シーンのライフサイクル定義（下表） |
| `config` | いいえ | `backgroundColor`、`scale.min`、`scale.max` など Phaser 設定への追加オプション。リサイズはコンテナ追従固定で、画像はすべて CORS で読み込みます |

### `scene` のコールバック

| 関数 | 呼ばれるタイミング |
|---|---|
| `create(ctx)` | 必須。`ctx.game.state` をもとに画面オブジェクトを作成 |
| `preload(ctx)` | `create` の前。`ctx.load(key)` で素材を予約 |
| `update(ctx, time, delta)` | 一時停止していない毎フレーム |
| `onEvents(ctx, events)` | コマンド実行で発生したイベントを受け取るとき |
| `rebuild(ctx, state)` | 読み込み・巻き戻し・会話切り替えによる復元後。未指定ならシーンを初期化して `create` を再実行 |
| `snapshotTransient(ctx)`、`restoreTransient(ctx, data)` | 再マウント時にゲーム状態外の演出を引き継ぐとき |

`ctx` には `scene`（Phaser シーン）、`Phaser`、`game`、`adapter`、`dispatch(name, args)`（プレイヤー操作の送信）、`url(key)`、`load(key, kind?)`（マニフェストから画像・音声・JSON を読み込み）が入っています。

### 戻り値のメンバー

| メソッド | 説明 |
|---|---|
| `mount(el, game)` | 指定したコンテナ `el` 内で Phaser を起動します |
| `unmount()` | Phaser を終了してリソースを片付けます |
| `pause()`、`resume()` | ゲームループと音声を一時停止・再開します |
| `resize()` | キャンバスを即座にコンテナサイズへ合わせます |
| `setMuted(on)` | ミュートを切り替えます |

## よくある質問

**シーン内から `game.state` を直接書き換えてもいいですか？**
直接書き換えず、`ctx.dispatch(name, args)` でコマンドを送ってください。直接変えるとリプレイ結果と画面表示がずれてしまいます。

**レイアウトが変わったときのサイズ調整は？**
次の入力を受け付ける前に `adapter.resize()` を呼んでください。Phaser の `scale.refresh()` は直接呼ばないでください。

**バックグラウンド一時停止や音声アンロックは自前で書く必要がありますか？**
不要です。ページが隠れると自動で一時停止し、初回タップで音声をアンロック、`stage:close` と `dispose` で自動終了します。

**自前の閉じるボタンで全画面を閉じたのに片付けが走りません。**
`sdk.stage.close()` を直接呼ぶと `stage:close` イベントが届きません。`community/game-barrier` の閉じるボタンを使えば片付けまでまとめて行えます。

**スクリプトや画像を必ず素材マニフェスト経由で読み込む理由は？**
マニフェスト経由にしておくと、サイト内ストレージと GitHub ホスティングのどちらでも同じカードがそのまま動きます。
