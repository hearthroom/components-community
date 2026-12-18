# パラメトリック効果音シンセ

このコンポーネント（`community/sfx-synth`）は、約 20 KB の単一バンドルで 32 種の即戦力ゲーム効果音とテキストからの効果音生成機能を提供します。音声ファイル、WASM、ネットワーク通信はすべて不要です。ブラウザ標準のリアルタイム音声合成機能（Web Audio）上でアタック音、音程インターバル、共鳴フィルター、パルス／ノイズ波形を重ね合わせ、クリック、打撃、コイン、カードめくり、スタンプ、爆発などをダウンロード待ちなしで鳴らせます。

合成処理はすべて表示層のローカルで完結し、独立した乱数を使うため、`official/game-core` の `ctx.rng` や `game.state` には一切触れません。

**使いどころ**：ボタン操作、攻撃ヒット、アイテム取得、カードめくり、ダイスロール、魔法、スタンプ、木槌、警告音など、即座に鳴らす効果音に向いています。場面の緊張感や AI の待機状態に合わせて変化する持続的な BGM には、`official/adaptive-music` を使ってください（1 つの `AudioContext` を共有して併用できます）。

![community/sfx-synth の内蔵効果音プリセット試聴パネルとリアルタイム合成波形](media/preview.webp)

*`community/sfx-synth` の内蔵効果音プリセット試聴パネルとリアルタイム合成波形*

## インストール

```sh
hearthroom component add community/sfx-synth --dir my-game
hearthroom media manifest my-game
```

`official/game-core` への依存はありません。2 行目を実行したあと、素材マニフェストで `dist/index.mjs` に短いキー名（`sfx-synth` など）を付けてください。

## 最小サンプル

```js
const { createSfxSynth } = await import(url('sfx-synth'));

const sfx = createSfxSynth({ volume: 0.85 });
stage.addEventListener('pointerdown', () => sfx.unlock(), { once: true });

sfx.define('slimeHit', sfx.describe('wet slime hit with wooden stick', 'v1'));

game.on('coin', () => sfx.play('coin', { vary: 0.08 }));
game.on('hit', () => sfx.play('slimeHit', { vary: 0.14 }));
sdk.on('dispose', () => sfx.destroy());
```

### `official/adaptive-music` と `AudioContext` を共有する

```js
const ctx = new AudioContext();
const music = new SoundEngine(ctx, score, { wasmUrl, workletUrl });
const sfx = createSfxSynth({ audioContext: ctx, destination: music.g.sfx });
// sfx.destroy() は自身のノードだけを切り離し、共有 AudioContext は開いたまま残します。
```

## API

### `createSfxSynth(options)`

シンセサイザーのインスタンスを作成します。

| パラメータ | 必須 | 既定値 | 説明 |
|---|---|---|---|
| `audioContext` | いいえ | 必要時に自動作成 | 他の音声エンジンと共有する Web Audio の `AudioContext` |
| `destination` | いいえ | `ctx.destination` | 合成した音声の出力先 `AudioNode` |
| `volume` | いいえ | `0.8` | マスター音量（`0`〜`1`） |
| `muted` | いいえ | `false` | 初期ミュート状態 |
| `maxVoices` | いいえ | `8` | 同時発音数の上限（超過時は古いボイスから回収します） |

### 戻り値のメンバーと単体エクスポート

| メンバー／エクスポート | 説明 |
|---|---|
| `sfx.unlock()` | 一時停止状態の `AudioContext` を再開します。タップ・クリック・キー操作の中で呼んでください |
| `sfx.play(nameOrPatch, options?)` | プリセット名、登録名、または `SfxPatch` を再生します（`options`：`volume` `0`〜`2`、`pitch` `0.25`〜`4`、`pan` `-1`〜`1`、`vary` `0`〜`0.3`、`cooldownMs` 既定 `30`） |
| `sfx.define(name, patch)` | カスタム音色に名前を付けて登録・上書きし、遅延なしで再生できるようにします |
| `sfx.setVolume(v)`、`sfx.setMuted(on)` | 全体音量（`0`〜`1`）とミュート状態を更新します（`sfx.volume`、`sfx.muted` で参照可） |
| `sfx.activeVoices` | 現在発音中のボイス数（上限 `maxVoices`） |
| `sfx.destroy()` | 発音を止めてノードを解放します（内部で作成した `AudioContext` のみ閉じます） |
| `preset(name, seed?)` | 内蔵プリセットの複製 `SfxPatch` を返します。`seed` を渡すと再現可能な微調整が加わります（`sfx.preset` も同機能） |
| `describe(prompt, seed?)` | 短い英語・中国語テキストからローカル規則で `SfxPatch` を生成します。AI コストはかかりません（`sfx.describe` も同機能） |
| `mutate(patch, amount?, seed?)` | 元のパッチを変えずに、指定幅（`0`〜`1`、既定 `0.15`）で変化させた複製を返します（`sfx.mutate` も同機能） |
| `PRESET_NAMES` | 全 32 種の内蔵プリセット名を収めた読み取り専用配列 |

### 内蔵プリセット一覧（32 種）

| カテゴリ | プリセット名 | 主な用途 |
|---|---|---|
| UI・フィードバック | `click`、`hover`、`confirm`、`cancel`、`error`、`alert`、`typewriter` | ボタン操作、カーソル移動、決定、キャンセル、無効操作、警告、会話の文字送り音 |
| 戦闘・アクション | `hit`、`crit`、`hurt`、`slash`、`laser`、`explosion`、`shield`、`whoosh` | 通常打撃、クリティカル、被ダメージ、斬撃、レーザー、爆発、ガード、回避ダッシュ |
| 報酬・進行 | `coin`、`pickup`、`powerup`、`heal`、`unlock`、`levelUp`、`victory`、`gameover` | コイン、アイテム取得、強化、回復、手がかり解放、レベルアップ、勝利、ゲームオーバー |
| 移動・環境・魔法 | `jump`、`step`、`splash`、`magic`、`door` | ジャンプ、足音（`{ vary: 0.15 }` 併用推奨）、水しぶき、魔法詠唱、扉や宝箱の開閉 |
| ボード・カード・審判 | `cardFlip`、`diceRoll`、`stamp`、`gavel` | カードめくり、ダイスロール、検問スタンプ、オークションや裁判の木槌 |

## よくある質問

**プレイヤーが最初にタップする前に `sfx.play()` を呼んでも音が鳴らないのはなぜですか？**
ブラウザの自動再生制限により、ユーザー操作があるまで Web Audio は待機状態になります。`pointerdown` や `keydown` の中で `sfx.unlock()` を呼んでください。アンロック前の呼び出しは例外を投げずにスキップされます。

**`describe()` で文字から効果音を作ると AI 呼び出しやポイント消費が発生しますか？**
発生しません。`describe()` はローカルで完結する決定論的な音響パラメータ変換で、通信もポイント消費もゼロです。

**`official/adaptive-music` と `AudioContext` を共有しているとき、`sfx.destroy()` で BGM も止まってしまいますか？**
止まりません。外部から `audioContext` を渡した場合、`sfx.destroy()` は自身のノードだけを切り離し、共有コンテキストは開いたまま維持します。

**足音や文字送り、連撃の効果音が機械的に聞こえたり音割れしたりするのを防ぐには？**
`sfx.play()` に `{ vary: 0.08 }`〜`{ vary: 0.15 }` を渡すとピッチや音色に自然な揺らぎが入ります。また既定の `cooldownMs: 30` と `maxVoices: 8` により同フレームの重なりによる音割れも抑えられます。

**32 種のプリセットをローカルでまとめて試聴できますか？**
リポジトリルートでローカル静的サーバーを起動し、ブラウザで `components/sfx-synth/demo/audition.html` を開くと、全プリセットの再生や `vary`・`describe()` の試聴ができます。
