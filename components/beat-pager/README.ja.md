# セリフ送りリーダー

`community/beat-pager` は、ストリーミング中の長い AI 返信を話者・表情・場面見出しつきの 1 コマずつへ自動分割し、タップで全文表示や次送り、前への巻き戻し、オート再生ができるダイアログボックスを提供します。受信中でも現在の読書位置をリセットせず末尾にコマを追加します。

解析した本文はすべて `textContent` のみで描画し HTML を実行しません。配色はプレイ画面のライト／ダークテーマに追従し、5 言語（繁・簡・英・日・韓）を内蔵しています。

**使いどころ**：ビジュアルノベル（ADV）やストーリー重視のテキスト冒険カードで、長文返信を読みやすく送りつつ、`community/adv-kit` に場面や立ち絵の切り替えイベントを渡したいときに適しています。通常のチャット吹き出しのまま読むカードでは不要です。

![community/beat-pager で描画したセリフ送りダイアログの画面](media/preview.webp)

*`community/beat-pager` で描画したセリフ送りダイアログ（直前ログ・話者バッジ・表情タグ表示）*

## インストール

```sh
hearthroom component add community/beat-pager --dir my-card
hearthroom media manifest my-card
```

2 行目のあと、アセットマニフェストで `dist/index.mjs` に短いキー名（例：`beat-pager`）を割り当ててください。

## 最小サンプル

```js
const { createBeatPager, toAdvKitStep } = await import(url('beat-pager'));

const pager = createBeatPager({
  sdk,
  parser: {
    speakers: ['アリス', 'ボブ'],
    expressions: ['normal', 'smile', 'surprised'],
    expressionAliases: { 笑顔: 'smile', 驚き: 'surprised' },
    sceneKeys: { 茶館: 'teahouse' },
  },
  onBeat: (beat, meta) => {
    // community/adv-kit と組み合わせる場合：
    // director.step(toAdvKitStep(beat), () => drawSprite(beat.speaker, beat.expr));
  },
  onEnd: () => {
    choicesPanel.hidden = false;
  },
});

const unmount = pager.mount(document.querySelector('#dialogue-slot'));
const unbind = pager.bindSdk(sdk);

// 離脱時の後片付け：
// unbind(); unmount(); pager.dispose();
```

## API

### `createBeatPager(options)`

セリフ送りリーダーを作成し、凍結されたコントローラを返します。

| オプション | 必須 | 既定値 | 説明 |
|---|---|---|---|
| `sdk` | いいえ | `null` | プレイヤー言語の自動判定に使用 |
| `locale`、`copy` | いいえ | 自動 | 言語の固定や `BEAT_TEXT` の文言上書き |
| `parser` | いいえ | `{}` | `parseBeatScript` に渡す解析設定（`speakers`、`expressions`、`expressionAliases`、`sceneKeys` など） |
| `speakerColors` | いいえ | `{}` | 話者名プレートのアクセント色マップ |
| `backlogLines` | いいえ | `2` | 現在のコマの上に薄く残す直前のコマ数（`0` で単枠表示） |
| `charsPerSecond` | いいえ | `36` | タイプライター表示速度（視差効果を減らす設定時は即時表示） |
| `autoPlayDelayMs` | いいえ | `1400` | オート再生時のコマ間待機ミリ秒 |
| `reducedMotion` | いいえ | `'auto'` | `'auto'` で `prefers-reduced-motion` に追従 |
| `onBeat(beat, meta)` | いいえ | — | コマ切替時に呼ばれる（履歴再訪時は `meta.animate === false`） |
| `onEnd(meta)` | いいえ | — | 完了済み返信の最終コマを読み終えたときに呼ばれる |

### メソッドと純粋エクスポート

| メンバー | 説明 |
|---|---|
| `mount(container)` | `container` にダイアログと操作バーを描画し、解除関数を返す |
| `bindSdk(sdk, options?)` | `message:stream` / `message:done` と `conversation:switch` のリセットを自動接続 |
| `setPage(key, text, { complete?, startAt?, history? })` | テキストを投入。同一 `key` は位置を保ったまま末尾追加、`history: true` は演出をスキップ |
| `next()` / `advance()` | 描画中なら全文補完、完了済みなら次のコマへ進む |
| `prev()` / `goTo(index)` / `skipToEnd()` | 前へ戻る、指定位置へ移動、末尾へジャンプ（再演出なし） |
| `setAutoPlay(enabled)` / `toggleAutoPlay()` | オート再生の切替 |
| `finishTyping()` / `reset()` / `dispose()` | 即時補完、状態初期化、タイマー解放 |
| `parseBeatScript`、`stripBody`、`normalizePunct`、`splitSpeechBody`、`splitLongProse`、`parseSceneHeader`、`toAdvKitStep`、`createBeatPagerCore` | 寛容パーサーとヘッドレス状態機械 |

## よくある質問

**ストリーミング更新のたびに 1 コマ目へ戻ってしまいませんか？**
戻りません。同じメッセージ `key` で `setPage` を呼ぶと新しいコマだけ末尾に追加され、現在読んでいる位置は維持されます。

**未登録のモブや半角記号の混在、閉じ括弧の直後に続く地の文はどうなりますか？**
表情やコロンつきの未登録キャラは `knownSpeaker: false` で名札表示でき、全角／半角記号や未知話者 `???` も自動補正します。閉じ括弧の後ろの地の文は独立した次コマに分離されます。
