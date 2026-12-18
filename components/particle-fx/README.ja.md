# 素材不要 2D パーティクル

このコンポーネント（`community/particle-fx`）は、DOM、Canvas 2D、Phaser、Three.js の画面上に透明な 2D オーバーレイキャンバスを重ね、画像ファイルなしで火花、爆発、紙吹雪、コインシャワー、衝撃リング、斬撃、回復エフェクト、環境天候を描画します。事前確保された `TypedArray` オブジェクトプール（メモリ領域を使い回してガベージコレクションによるカクつきを防ぐ仕組み）によりスマートフォンでも 60 fps で軽快に動作し、各バーストプリセットは `community/sfx-synth` の効果音名と同フレームで連動します。

すべてのパーティクルは独立した視覚用乱数で表示層のみを動かし、`official/game-core` の `ctx.rng` や `game.state` には一切触れません。OS の視覚効果軽減が有効なときは粒子数を自動で約 8 割抑え、フラッシュリングを省略します。

**使いどころ**：スプライトシートや画像テクスチャを用意せずに、DOM、Canvas 2D、Phaser、Three.js のゲームへ爆発や天候パーティクルを足したいときに向いています。3D モデルとの前後遮蔽を伴う 3D 空間パーティクルには `official/engine-three` を使い、画面シェイクやヒットストップ、フローティング数値は `community/game-juice` と組み合わせてください。

![community/particle-fx で描画したテクスチャ不要のパーティクルバーストと環境エフェクト](media/preview.webp)

*`community/particle-fx` で描画したテクスチャ不要のパーティクルバーストと環境エフェクト*

## インストール

```sh
hearthroom component add community/particle-fx --dir my-game
hearthroom media manifest my-game
```

`official/game-core` への依存はありません。2 行目を実行したあと、素材マニフェストで `dist/index.mjs` に短いキー名（`particle-fx` など）を付けてください。

## 最小サンプル

```js
const { createParticleFx } = await import(url('particle-fx'));

// 単体利用（既定の autoLoop: true では粒子がない間は自動スリープ）：
const fx = createParticleFx({ container: playArea, maxParticles: 360, dprCap: 2, sfx });
fx.burst('coinShower', 195, 320);
fx.burst('hitRing', 195, 320, { colors: ['#ff4d6d', '#ffffff'] });
const weather = fx.ambient('embers', { rate: 12 });

// 環境エフェクトの停止・終了時の片付け：
weather.stop();
fx.destroy();
```

### `community/game-juice` とヒットストップの `dt` を共有する

```js
const fx = createParticleFx({ container: playArea, autoLoop: false });
const juice = createJuice({ container: playArea, particles: fx, sfx });

// requestAnimationFrame、Phaser の update(time, delta)、Three の tick(rawDtMs) 内：
const dt = juice.step(rawDtMs);
fx.step(dt); // ヒットストップ中はパーティクルも一緒に静止します
```

## API

### `createParticleFx(options)`

`container` 内にオーバーレイキャンバスを作成し、コントローラーを返します。

| パラメータ | 必須 | 既定値 | 説明 |
|---|---|---|---|
| `container` | はい | — | オーバーレイ `<canvas>` を配置・追従させる親要素 |
| `maxParticles` | いいえ | `360` | 固定パーティクルプールの最大数（モバイル向けに `<= 360` を推奨） |
| `dprCap` | いいえ | `2` | オーバーレイキャンバスのデバイスピクセル比の上限 |
| `reducedMotion` | いいえ | `'auto'` | `'auto'` で `prefers-reduced-motion: reduce` に追従。真偽値で固定も可 |
| `autoLoop` | いいえ | `true` | 内部ループで自動描画し待機時は休止します。自前で `fx.step(dt)` を呼ぶ場合は `false` |
| `sfx` | いいえ | `null` | 対応プリセット発火時に同時再生する `community/sfx-synth` インスタンス |

### 戻り値のメンバー

| メソッド | 説明 |
|---|---|
| `burst(preset, x, y, overrides?)` | `container` 左上基準の CSS ピクセル座標 `(x, y)` にパーティクルを発生させ、`{ spawned, sfx }` を返します（`{ sfx: false }` で単発ミュート可） |
| `ambient(preset, { rate?, colors?, scale?, speed? })` | 持続的な環境エミッターを開始し、`{ stop() }` を返します |
| `step(dtMs)` | 手動で物理更新と再描画を進めます（現在の生存パーティクル数を返します） |
| `pause()`、`resume()` | 内部ループを一時停止・再開します |
| `resize()` | キャンバスサイズを現在の `container` に合わせます |
| `setSfx(sfx)`、`setReducedMotion(on)`、`clear()`、`destroy()` | 音源の差し替え、視覚効果軽減の切り替え、粒子の消去、キャンバスの破棄 |

`burst()` の `overrides` には `count`、`colors`、`scale`、`speed`、`gravity`、`spreadDeg`、`angleDeg`、`shape`、`glyph`、`lifeMs`、`drag`、`sfx`、`sfxOpts` を指定できます。

### 内蔵プリセットと図形

| バーストプリセット | 画面演出 | 対応 `sfx-synth` |
|---|---|---|
| `spark` | 高速で飛び散る光線と星粒 | `hit` |
| `explosion` | 広がる衝撃リング、炎片、立ち昇る煙 | `explosion` |
| `confetti` | 揺れながら舞い落ちる多色の紙吹雪 | `victory` |
| `coinShower` | 噴き上がる金色の粒と星 | `coin` |
| `comboBurst` | 二重のネオンリング、星粒、紙吹雪 | `levelUp` |
| `smoke` | ふわっと広がりながら昇る煙 | `explosion` |
| `hitRing` | 素早い打撃リングと放射状の火花 | `hit` |
| `dust` | 足音や着地向けの軽い土煙 | `step` |
| `heal` | 浮かび上がる緑の光粒と `+` 記号 | `heal` |
| `slash` | 鋭い斜め斬撃ラインと星のきらめき | `slash` |
| `hearts` | ゆらゆら昇るピンクの `♥` 記号 | `powerup` |
| `snow` | 静かに舞い落ちる雪粒 | — |
| `embers` | 立ち昇る暖色の火の粉 | — |
| `trail` | 移動軌跡用の淡い残像ドット | — |

環境エフェクト用プリセット（`AMBIENT_PRESETS`）：`'snow'`、`'embers'`、`'dust'`、`'bubbles'`。図形（`PARTICLE_SHAPES`）：`'circle'`、`'square'`、`'star'`、`'line'`、`'ring'`、`'glyph'`。定数 `PARTICLE_PRESETS` と `PARTICLE_SFX_MAP` もエクスポートされています。

## よくある質問

**上に重なるパーティクルキャンバスが、下のボタン操作を邪魔しませんか？**
邪魔しません。オーバーレイ `<canvas>` には `pointer-events: none` と `aria-hidden="true"` が設定されているため、クリックやタップ、スクリーンリーダーはそのまま下の UI に届きます。

**`fx.burst(preset, x, y)` の `x`・`y` はどの座標系ですか？**
`container` の左上を原点とした CSS ピクセル座標です（DPR を掛ける必要はありません）。

**パーティクルのランダムな飛び方で `official/game-core` のリプレイがずれませんか？**
ずれません。パーティクルは内部の独立した視覚用乱数だけを使い、`ctx.rng` や `game.state` には触れません。

**端末の「視覚効果を減らす」が有効なときはどうなりますか？**
`reducedMotion: 'auto'` の場合、バーストの粒子数が自動で約 2 割に抑えられ、広がるフラッシュリングも省略されます。
