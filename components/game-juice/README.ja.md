# ゲーム手触り・演出キット

このコンポーネント（`community/game-juice`）は、スコア変化や衝突に手応えのある演出を加えます。画面シェイク、ヒットストップ（命中した瞬間に数十ミリ秒だけ画面の動きを止めて重みを出す演出）、被弾フラッシュ、オブジェクトプール式のフローティング数値、ボタンの弾むパンチ演出、トゥイーンを画像素材なしで利用できます。DOM、Canvas 2D、Phaser、Three.js に対応し、15 種のプリセットは `community/sfx-synth` や `community/particle-fx` と同じフレームで連動します。

すべての演出は表示層だけで完結し、`official/game-core` の `ctx.rng` や `game.state` には一切触れません。OS の視覚効果軽減設定にも自動で追従します。

**使いどころ**：DOM、Canvas 2D、Phaser、Three.js のゲームに画面揺れ、ヒットストップ、フラッシュ、ダメージや得点のポップ表示、ボタンの弾み演出を入れたいときに向いています。物理演算やカメラ追従には `official/engine-phaser` または `official/engine-three`、全画面のシーン切り替えには `community/adv-kit`、効果音の生成そのものには `community/sfx-synth` を使ってください。

![community/game-juice による画面シェイク・ヒットフラッシュ・フローティング数値の演出](media/preview.webp)

*`community/game-juice` による画面シェイク・ヒットフラッシュ・フローティング数値の演出*

## インストール

```sh
hearthroom component add community/game-juice --dir my-game
hearthroom media manifest my-game
```

`official/game-core` への依存はありません。2 行目を実行したあと、素材マニフェストで `dist/index.mjs` に短いキー名（`game-juice` など）を付けてください。

## 最小サンプル

```js
const { createJuice } = await import(url('game-juice'));

const juice = createJuice({
  container: playArea,  // フローティング文字レイヤーの配置先
  shakeTarget: host,    // 任意：applyShake() で揺らす DOM 要素
  sfx,                  // 任意：community/sfx-synth インスタンス
  particles: fx,        // 任意：community/particle-fx インスタンス
});

// 同じフレームで揺れ・発光・ポップ文字・パーティクル・効果音を同時再生：
juice.cue('pickup', { x: 180, y: 220, text: '+30', punchTarget: scoreEl });
juice.cue('hurt', { x: 180, y: 220, text: 'BUMP', flashTarget: playArea });
```

### 各レンダラーへの接続

```js
// 1. DOM ゲーム（autoLoop: true にすると待機中は自動スリープ）
const domJuice = createJuice({ container: root, shakeTarget: boardEl, autoLoop: true, sfx });
domJuice.cue('stamp', { x: 160, y: 120, text: '許可', punchTarget: stampBtn });

// 2. Canvas 2D ループ
const dt = juice.step(rawDtMs);
const off = juice.shakeOffset();
ctx.save();
ctx.translate(off.x, off.y);
ctx.rotate((off.angleDeg * Math.PI) / 180);
drawScene(dt);
ctx.restore();

// 3. Phaser シーン update(time, delta)
const dt = juice.step(delta);
const off = juice.shakeOffset();
this.cameras.main.setScroll(off.x, off.y);
this.cameras.main.setRotation((off.angleDeg * Math.PI) / 180);
fx.step(dt);

// 4. Three.js tick(rawDtMs)
const dt = juice.step(rawDtMs);
const off = juice.shakeOffset();
camera.position.set(baseX + off.x * 0.02, baseY + off.y * 0.02, baseZ);
camera.rotation.z = (off.angleDeg * Math.PI) / 180;
fx.step(dt);
```

## API

### `createJuice(options)`

演出コントローラーを作成します。

| パラメータ | 必須 | 既定値 | 説明 |
|---|---|---|---|
| `container` | いいえ | `null` | プール式のフローティング文字レイヤーを載せる要素 |
| `shakeTarget` | いいえ | `null` | `applyShake()` が既定で変形を適用する DOM 要素 |
| `reducedMotion` | いいえ | `'auto'` | `'auto'` で `prefers-reduced-motion: reduce` に追従。真偽値で固定も可 |
| `maxShakePx`、`maxShakeDeg` | いいえ | `14`、`2.5` | 最大揺れ時の移動量（px）と回転角（度）の上限 |
| `maxHitstopMs` | いいえ | `250` | 1 回のヒットストップの上限ミリ秒 |
| `maxFloatingTexts` | いいえ | `40` | フローティング文字用 DOM ノードプールの固定サイズ |
| `autoLoop` | いいえ | `false` | `true` で内部ループを起動し、演出がない間は自動で休止します |
| `sfx`、`particles` | いいえ | `null` | `cue()` 実行時に連動させる `community/sfx-synth` と `community/particle-fx` |
| `onCue(preset, payload)` | いいえ | — | `cue()` 呼び出しのたびに通知を受け取るコールバック |

### 戻り値のメンバー

| メソッド | 説明 |
|---|---|
| `step(rawDtMs)` | 揺れ、フラッシュ、文字、パンチ、トゥイーンを進め、描画用の `dt`（ヒットストップ中は `0`）を返します |
| `cue(preset, overrides?)` | 名前付きプリセットと対応する効果音・パーティクルを同フレームで発火します |
| `impact(options)` | 揺れ・ヒットストップ・フラッシュ・文字・パンチを 1 回の呼び出しで組み合わせて発火します |
| `shake(trauma, { dirX?, dirY?, decay? })`、`shakeOffset()`、`applyShake(el?)` | 揺れ強度（`0`〜`1`）の加算、現在の `{ x, y, angleDeg, trauma }` 取得、DOM 要素への CSS 反映 |
| `hitstop(durationMs)` | 描画用 `dt` を一時停止します（上限 `maxHitstopMs`、連続ヒット時のデッドロック防止つき） |
| `setTimeScale(scale, durationMs?)` | 描画時間の倍率を `[0.05, 4]` の範囲で変更し、実時間経過後に `1` へ戻します |
| `flash(target, { color?, durationMs?, opacity? })` | DOM 要素の発光、または `(ratio) => void` コールバックの駆動 |
| `floatingText({ text, x, y, preset?, color?, scale?, durationMs? })` | `textContent` でフローティング文字を表示します（`preset`：`'damage'`・`'crit'`・`'heal'`・`'coin'`・`'combo'`・`'info'`） |
| `punch(target, { scale?, durationMs?, ease? })` | 要素または `(scale) => void` に弾むスケール演出を適用します |
| `tween({ from, to, durationMs, ease?, onUpdate, onDone?, ignoreHitstop? })` | 数値トゥイーンを実行します（`'linear'`・`'outCubic'`・`'inOutQuad'`・`'outBack'`・`'outElastic'`・`'outBounce'`） |
| `setSfx(sfx)`、`setParticles(fx)`、`setReducedMotion(on)`、`clear()`、`destroy()` | 連動エンジンの差し替え、演出のクリア、DOM とループの破棄 |

### 内蔵プリセットと CSS 変数

| プリセット | 画面演出 | 対応 `sfx-synth` | 対応 `particle-fx` |
|---|---|---|---|
| `hit` | 中シェイク、55 ms ヒットストップ、白フラッシュ | `hit` | `spark` |
| `crit` | 強シェイク、95 ms ヒットストップ、金フラッシュ | `crit` | `hitRing` |
| `hurt` | 強シェイク、75 ms ヒットストップ、赤フラッシュ | `hurt` | `hitRing` |
| `pickup` | 軽シェイク、金フラッシュ、得点ポップ | `pickup` | `coinShower` |
| `comboUp` | コンボ揺れ、36 ms ヒットストップ、青緑フラッシュ、1.55 倍パンチ | `levelUp` | `comboBurst` |
| `powerup` | 軽快な揺れ、40 ms ヒットストップ、青緑フラッシュ | `powerup` | `spark` |
| `explode` | 最大シェイク、85 ms ヒットストップ、橙フラッシュ | `explosion` | `explosion` |
| `heal` | 淡い緑フラッシュ、回復ポップ | `heal` | `heal` |
| `slash` | 鋭い揺れ、45 ms ヒットストップ、白フラッシュ | `slash` | `slash` |
| `stamp` | 重みのある揺れ、35 ms ヒットストップ | `stamp` | `dust` |
| `levelUp` | 祝福シェイク、金フラッシュ | `levelUp` | `confetti` |
| `victory` | 軽シェイク、金フラッシュ | `victory` | `confetti` |
| `gameover` | 重シェイク、110 ms ヒットストップ、赤フラッシュ | `gameover` | `smoke` |
| `click` | 1.12 倍の弾むパンチ | `click` | — |
| `reject` | 短い揺れ、淡い赤フラッシュ | `cancel` | `dust` |

フローティング文字の見た目は CSS カスタムプロパティ（`JUICE_CSS_VARS`：`--hr-juice-font`、`--hr-juice-stroke`、`--hr-juice-damage`、`--hr-juice-crit`、`--hr-juice-heal`、`--hr-juice-coin`、`--hr-juice-combo`、`--hr-juice-info`）で変更できます。定数として `JUICE_PRESETS`、`FLOATING_TEXT_PRESETS`、`EASINGS` もエクスポートされています。

## よくある質問

**`juice.step(rawDtMs)` が返す `dt` を `official/game-core` のルール更新に使ってもいいですか？**
使わないでください。`juice.step(rawDtMs)` の戻り値は見た目やパーティクルの更新専用です。固定ティックのゲームルールは元の経過時間で動かさないと、ヒットストップや視覚効果軽減の有無でリプレイ結果がずれてしまいます。

**`game-juice` と `particle-fx` の両方に `sfx` を渡すと、`juice.cue()` で音が二重に鳴りませんか？**
鳴りません。`juice.cue()` がパーティクルを発火する際は内部で `{ sfx: false }` を渡すため、効果音は同じフレームで 1 回だけ再生されます。

**連続ヒットで `hitstop` が何度も呼ばれたとき、画面が固まったままになりませんか？**
なりません。1 回の停止は `maxHitstopMs`（既定 `250` ms）に制限され、直近 1 秒間の累積停止時間にも上限があるため、連撃中でもループが止まり続けることはありません。

**端末の「視差効果を減らす／視覚効果を減らす」が有効なときはどう動きますか？**
`reducedMotion: 'auto'` の場合、画面揺れとヒットストップが自動で無効になりフラッシュも穏やかになりますが、数値表示と効果音はそのまま機能します。
