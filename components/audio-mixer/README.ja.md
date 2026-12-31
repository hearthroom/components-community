# 音声ミキサー

録音した BGM、複数の環境ループ、ワンショット効果音を Web Audio 上でまとめてミキシングします。モバイル初回タップ時の音声アンロック、重なりのない場面フェード切替、優先効果音による背景ダッキング、タブ非表示時の即座な消音、終了時の確実な解放まで備えています。

扱うのは再生とデコード済みバッファのみです。ゲーム状態やアセット一覧、場面切替のルールはカードやエンジン側に残します。`game-core` の `assets.audioBytes` とそのまま連携できるほか、`game-core` なしでも単体利用でき、エンジン側の既存 `AudioContext` と出力ノードをそのまま渡せます。

**使う場面**：MP3・OGG・WAV などの録音ファイルを使い、場面切替のクロスフェードや複数環境音、ダッキングが必要なとき。ファイル不要の効果音は `community/sfx-synth` を選んでください。

![音声ミキサーのバス構成・クロスフェード・ダッキング・ライフサイクル図](media/cover.webp)

*`community/audio-mixer` — バス構成、クロスフェード、優先ダッキング、タブ非表示時の消音。*

## インストール

```sh
hearthroom component add community/audio-mixer --dir my-game
hearthroom media manifest my-game
```

`assets/components/community/audio-mixer@1.0.0/` → `use('audio-mixer')`

将来の更新でコードを変えずに済むよう、`use('audio-mixer')` またはアセットマニフェストの短いキーで読み込んでください。音声ファイルを追加・変更したら `hearthroom media manifest my-game` を再実行します。

## 最小構成

### `game-core` と既存のエンジン `AudioContext` を使う

```js
const { createAudioMixer } = await use('audio-mixer');

const mixer = createAudioMixer({
  assets: game.assets,                     // game-core の audioBytes / releaseAudio を共有
  audioContext: threeCtx.listener.context, // 任意: 既存の AudioContext を共有
  destination: threeCtx.listener.gain,     // 任意: エンジンの出力ノードへ接続
  volumes: { music: 0.7, loops: 0.6, effects: 0.9 },
});

const ac = new AbortController();
mixer.attachUnlock(stageEl, ac.signal);
mixer.attachLifecycle({ sdk, signal: ac.signal });

mixer.setScene({
  music: 'harbor-theme',
  loops: ['sea-wind', 'rain'],
  preload: ['bell', 'coin'],
});

// BGM と環境ループを一時的に下げ、再生終了後になめらかに戻します
mixer.play('bell', { priority: true });

// 終了時: ミキサーのノードだけ解放し、外部の AudioContext は閉じません
sdk.on('dispose', () => {
  ac.abort();
  mixer.dispose();
});
```

### `game-core` なしで単体利用する

```js
const { createAudioMixer } = await use('audio-mixer');

const mixer = createAudioMixer({
  fetchBuffer: (key) => fetch(url(`audio/${key}`)).then((r) => r.arrayBuffer()),
});
const ac = new AbortController();
mixer.attachUnlock(document, ac.signal);
mixer.attachLifecycle({ signal: ac.signal });
mixer.setScene({ music: 'tavern', loops: ['hearth'] });
```

## API

### `createAudioMixer(options)`

| オプション | 既定値 | 説明 |
|---|---|---|
| `assets` | `null` | `game-core` の `assets`（`audioBytes` と `releaseAudio` を使用。旧版は `url` にフォールバック）。 |
| `fetchBuffer` / `load` | `null` | 単体利用時のローダー `(key) => Promise<ArrayBuffer \| TypedArray \| AudioBuffer>`。 |
| `buffers` | `null` | デコード済み `AudioBuffer` の `Map` またはオブジェクト。 |
| `tracks` | `null` | キー別の設定：`{ gain?, loopStart?, loopEnd?, offset?, duration? }`。 |
| `audioContext`, `destination` | 初回アンロック時に生成 | 既存の `AudioContext` と出力ノード。呼び出し元の所有権を保ち、`dispose()` では閉じません。 |
| `volumes` | `{ master: 1, music: 0.8, effects: 1, muted: false }` | バス音量（`0..1`）。`loops` 省略時は `effects` に連動します。 |
| `fadeSeconds` | `0.25` | 場面切替時の既定フェード秒数。 |
| `duckLevel`, `duckAttack`, `duckRelease` | `0.45`, `0.015`, `0.08` | `priority: true` 再生中の背景倍率と下がり／戻り時間。 |
| `maxEffects`, `maxCachedBuffers` | `16`, `64` | 同時効果音数とデコードキャッシュ上限（現在の場面キーは保護）。 |
| `boost` | `1` | すべての音を同じだけ大きくします（`1..16`、1 で変更なし）。小さめに録音され、スマホで聞き取りにくい音声ファイル向けです。 |
| `retryBaseMs`, `retryMaxMs` | `1500`, `30000` | 読み込み失敗時の指数バックオフ範囲（ms）。オフライン時の連打を防ぎつつ自動復帰します。 |
| `onError` | `null` | `load`・`decode`・`unlock` 失敗時のコールバック `(error, { key, stage })`。 |

### メソッドとプロパティ

| メンバー | 説明 |
|---|---|
| `await unlock()` | `AudioContext` を生成・再開し、保留中の場面を再生開始します。実行中なら `true`。 |
| `attachUnlock(target?, signal?)` | `pointerdown`・`pointerup`・`touchend`・`keydown` を `detach()`／`abort`／`dispose()` まで監視し、初回タップや通話後の `interrupted` からも次のタップで復帰します。 |
| `attachLifecycle({ document?, window?, sdk?, signal? })` | タブ非表示・`pagehide`・ステージ終了時に即座に消音（`sdk.stage.el()` の属性を監視してプラットフォームの戻るバーを保ち、再開時に自動復帰）、`online` で再取得、`sdk` の `dispose` で破棄します。 |
| `setScene({ music?, loops?, preload?, fadeSeconds? })` | 新しい BGM のデコード完了まで旧曲を保ってから同時にクロスフェードし（新しい曲を読み込めない間は旧曲を流したまま自動で再試行、`music: null` は即フェードアウト）、環境ループの差分切替と `preload` を行います。 |
| `await preload(keys)` | 指定キーを事前に読み込みデコードします。 |
| `play(key, { volume?, priority?, delay?, rate?, detune?, offset?, duration? })` | 効果音を再生し `{ stop() }` を返します。未アンロック・消音・未デコード時は `null` を返します。 |
| `setVolumes({ master?, music?, loops?, effects?, muted? })`, `setMuted(bool)` | 音量とミュートをなめらかに更新します。ミュート中は、ミキサーが作成した `AudioContext` も休止して電力を節約し、解除すると BGM が同じ位置から続きます。外部から渡したものは動いたままです。 |
| `pause()`, `resume()`, `stop({ fadeSeconds? })` | 出力の一時停止・再開、または全ボイスの停止と場面クリアを行います。 |
| `setBuffer(key, audioBuffer)`, `evict(key)` | デコード済みバッファを直接登録・削除します。 |
| `dispose()` | 全ボイス停止、保留中 `releaseAudio` 解放、全リスナー解除、内部ノード切断を行い、自前 `AudioContext` のみ閉じます。 |
| `unlocked`, `muted`, `paused`, `disposed`, `volumes`, `scene`, `activeVoices`, `cachedKeys`, `context` | 読み取り専用の状態と診断情報。 |

## よくある質問

**モバイルで初回タップ前や通話後に音が鳴らない場合は？**
モバイルブラウザは初回操作まで Web Audio を制限し、Safari では通話後に `interrupted` へ切り替わることがあります。`attachUnlock(root, signal)` は `dispose()` まで待機し続けるため、初回タップでも通話後でも次のタップで自動復帰します。

**ステージを閉じてゲームへ戻ったときに無音のままになりませんか？**
なりません。`attachLifecycle({ sdk, signal })` は `stage:close` ではなく `sdk.stage.el()` の `data-stage` を監視するため、プラットフォームの復帰バーを妨げずに終了時は消音、再開時は自動で復帰します。

**Three.js や Phaser の `AudioContext` を渡して `dispose()` するとエンジンの音まで止まりますか？**
いいえ。外部から渡された `AudioContext` は閉じず、ミキサー自身のボイスと内部ゲインノードだけを解放します。

**MP3 ループのつなぎ目に一瞬の無音が入ります。**
MP3 エンコーダは先頭と末尾にパディングを入れます。`tracks: { rain: { loopStart: 0.03, loopEnd: 7.96 } }` のようにループ範囲を指定するか、OGG／WAV を使ってください。

**読み込み中に場面を素早く何度も切り替えると古い BGM が重なりませんか？**
重なりません。`setScene()` ごとに世代番号を更新するため、古い読み込みやデコードが遅れて終わっても再生は開始されません。

**たくさんの音が同時に鳴ると音割れしますか？**
しません。出力には上限があり、音がいくつ重なっても最大音量を超えません。効果音には専用のリミッターがあるため、大きな効果音が鳴っても BGM はほとんど小さくなりません。BGM と環境音が最大音量の 89% 未満、効果音が 70% 未満、合計が 85% 未満なら、音は元のまま出力されます。それより大きな効果音は少し小さくなります。リミッターによりすべての音が 6 ミリ秒遅れ、上限はミキサーの開始から 0.25 秒後に働き始めます。

**ミュート中に鳴らそうとした効果音は、解除後にまとめて鳴りますか？**
鳴りません。ミュート中の `play()` は `null` を返します。ミキサーが作成した `AudioContext` では、ミュートした時点で鳴り終わっていない効果音もそこで終わります。
