# Three.js 3D シーンエンジン

このコンポーネント（`community/engine-three`）を使うと、Web 向けの定番 3D 描画ライブラリである Three.js で全画面の 3D シーンを作れます。スコアやルール、セーブは `community/game-core` に任せ、Three.js 側は状態に合わせてジオメトリや画像テクスチャを配置し、クリックをコマンドへ変換します。レンダラー、カメラ、クリック判定、GPU リソースの解放まで自動で管理し、WebGL コンテキストが失われた場合も再構築します。

`dist/index.mjs` に Three.js r187 と連携ラッパーを 1 つのモジュールへまとめています。そのまま遊べる港のサンプル画面（`dist/templates/harbor.mjs`：`harborScene` と港の定義をエクスポート。詳細は `community/template-harbor`）も同梱しています。

**使いどころ**：ジオメトリと画像テクスチャで組む 3D ボード、マップ、小さなシーン向けです。2D なら `community/engine-phaser` を選びます。外部の 3D モデルファイル読み込みにはまだ対応していないため、キャラクターモデルが必要な場合は 2D 画像やテクスチャ板を使ってください。

![community/engine-three で描画した 3D 港サンプル画面](media/harbor-3d.webp)

*`community/engine-three` で描画した 3D 港サンプル画面*

## インストール

```sh
hearthroom component add community/engine-three --dir my-game
hearthroom media manifest my-game
```

インストール時に `community/game-core` も自動で入ります。ファイルは `assets/components/community/engine-three@<バージョン>/` に配置されます。マニフェストで `dist/index.mjs` に短いキー名（例：`engine/three`）を付けておくと、将来のアップデートでコードを書き換えずに済みます。

## 最小サンプル

```js
const { THREE, createThreeAdapter } = await import(url('engine/three'));

const scene = {
  async create(ctx) {
    ctx.camera.position.set(0, 8, 8);
    ctx.camera.lookAt(0, 0, 0);
    ctx.scene.add(new THREE.HemisphereLight(0xffffff, 0x335577, 2));
    const map = await ctx.texture('crate');            // 素材マニフェストのキー名
    if (!ctx.active()) return;                         // 読み込み中にプレイヤーが離れた
    ctx.box = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ map }));
    ctx.scene.add(ctx.box);
  },
  pick(ctx, hits) { if (hits.length) ctx.dispatch('open', {}); },
  onEvents(ctx, events) { for (const e of events) if (e.type === 'box:opened') ctx.box.rotation.y += 1; },
};

sdk.stage.open('full');
const adapter = createThreeAdapter({ THREE, sdk, scene });
await adapter.mount(sdk.stage.el(), game);
```

`url(key)` はカードの素材マニフェストから URL を取得する関数、`game` は `community/game-core` の `createGame` が返すインスタンスです。

## API

### `createThreeAdapter(options)`

シーン定義と環境 SDK を結びつけた Three.js コントローラーを作成します。

| パラメータ | 必須 | 説明 |
|---|---|---|
| `THREE` | はい | `engine/three` から読み込んだ Three.js オブジェクト |
| `sdk` | はい | ゲーム環境から渡される SDK オブジェクト |
| `scene` | はい | シーンのライフサイクル定義（下表） |
| `options` | いいえ | `options.renderer` は `WebGLRenderer` に渡されます。`options.fov` はカメラ視野角で既定値は `50` |

### `scene` のコールバック

| 関数 | 呼ばれるタイミング |
|---|---|
| `create(ctx)` | 必須。`ctx.game.state` をもとに 3D シーンを構築 |
| `update(ctx, dt)` | 毎フレーム。`dt` は前フレームからの秒数（上限 `0.1`） |
| `onEvents(ctx, events)` | コマンド実行で発生したイベントを受け取るとき |
| `rebuild(ctx, state)` | 読み込み・巻き戻し・会話切り替えによる復元後。未指定ならシーンを消去して `create` を再実行 |
| `pick(ctx, hits, event)` | クリック時にレイキャストの命中結果付きで呼ばれる。ここでコマンドを送信 |
| `key(ctx, event)` | キャンバスにフォーカスがある状態でキーが押されたとき |
| `resize(ctx, width, height)` | 画面サイズが変わったとき（CSS ピクセル） |
| `dispose(ctx)` | 終了前に自前のリソースを解放するとき |

`ctx` には `THREE`、`scene`、`camera`、`renderer`、`game`、`adapter`、`dispatch(name, args)`、`url(key)`、`texture(key)`（同じ画像テクスチャは 1 度だけ読み込み）、`audio(key)`（コアが先読みした音声をデコード）、`active()`（このマウントが終わると `false` を返す）が入っています。

### 戻り値のメンバー

| メソッド | 説明 |
|---|---|
| `mount(el, game)` | 指定したコンテナ `el` 内で Three.js を起動します |
| `unmount()` | Three.js を終了して GPU リソースを解放します |
| `pause()`、`resume()` | 描画ループと音声を一時停止・再開します |
| `resize()` | キャンバスを即座にコンテナサイズへ合わせます |
| `setMuted(on)` | ミュートを切り替えます |

## よくある質問

**シーン内から `game.state` を直接書き換えてもいいですか？**
直接書き換えず、`ctx.dispatch(name, args)` でコマンドを送ってください。直接変えるとリプレイ結果と画面表示がずれてしまいます。

**テクスチャの非同期読み込み中にプレイヤーが離れたらどうなりますか？**
`await` の直後に必ず `if (!ctx.active()) return;` を確認し、すでに終了したシーンへ操作しないようにしてください。

**モバイルでの描画負荷の目安はありますか？**
描画バッファは最大 240 万ピクセル、デバイスピクセル比は最大 2 に制限されます。モバイル向けに軽く保ってください（港のサンプルは 24 ドローコール・2 万ポリゴン以内に収めています）。

**ゲームを閉じたときや WebGL ロスト時にリソースは自動で解放されますか？**
はい。ページが隠れたり WebGL コンテキストが失われたりすると自動で一時停止し、復帰後に再構築します。`stage:close` と `dispose` でジオメトリ、マテリアル、テクスチャ、レンダラーを解放します。

**自前の閉じるボタンで全画面を閉じたのに片付けが走りません。**
`sdk.stage.close()` を直接呼ぶと `stage:close` イベントが届きません。`community/game-barrier` の閉じるボタンを使い、レイアウト変更時は `adapter.resize()` を呼んでください。
