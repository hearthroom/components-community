# 一文ずつ進む会話ボックス

AI の返信を一文ずつに区切り、ビジュアルノベル風の会話ボックスを表示します。名前プレート、表情タグ、直前の数文、「前へ」「次へ」「オート再生」のボタンが付きます。プレイヤーは 1 回タップすると今の文が最後まで表示され、もう 1 回タップすると次の文に進みます。

受け持つのは会話ボックスだけです。背景、立ち絵、選択肢、効果音はカード側で決めます。どこまで読んだかも記憶しません。

**使いどころ**：返信が長めで、プレイヤーに一文ずつ読んでほしいストーリーカードに向いています。背景や立ち絵を切り替えるには、`community/adv-kit` を組み合わせます。プレイヤーが文章をまとめて読むことに慣れているなら必要ありません。

![名前プレート、表情、ページ送りボタンが付いた、beat-pager の一文ずつ進むセリフ画面](media/cover.webp)

*名前プレート、表情、ページ送りボタンが付いた、beat-pager の一文ずつ進むセリフ画面*

## インストール

いまあるカードに加えるときは、まずコンポーネントを入れます。必要なほかのコンポーネントも一緒に入ります。

```sh
hearthroom component add community/beat-pager --dir my-game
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
hearthroom component add community/beat-pager --dir my-game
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
  const { createBeatPager } = await use('beat-pager');
  const pager = createBeatPager({
    sdk,
    parser: {
      speakers: ['小春'],
      expressions: ['normal', 'smile'],
      expressionAliases: { '笑顔': 'smile' },
    },
    onEnd: () => console.log('last line'),
  });

  sdk.stage.open('content');
  pager.mount(sdk.stage.el());

  pager.setPage('demo', [
    '雨はまだ降っている。',
    '小春（笑顔）：「来てくれたんだ。」',
    '彼女は温かいお茶をあなたの前に置いた。',
  ].join('\n'));
}
```

`sdk` はどのカードにも用意されるプラットフォームの窓口です。`use('名前')` は素材リストを見て、入っているコンポーネントを読み込みます。バージョン番号を書かないので、更新してもコードを直す必要はありません。AI の返信を自動で受け取るようにするには、最後の `pager.setPage(...)` を `pager.bindSdk(sdk)` に置き換えます。

AI が次の書き方で返信すると、コンポーネントは誰が話しているかを読み取れます。この書き方を `my-game/definition.md` に貼り付けてください。

| 書き方 | 表示 |
|---|---|
| `小春（笑顔）：「来てくれたんだ。」`、`小春：「来てくれたんだ。」` | 小春のセリフ。「笑顔」は表情タグになります |
| `〔scene〕喫茶店｜20:00` | 場面の見出し。単独の文にはならず、データは次の文の `beat.pre` に付きます |
| `【system】…` | システムメッセージ |
| それ以外の文章 | 地の文 |

返信のうち、`[status]` か `[choices]` で始まるところから後は表示されません。

**4. 素材リストを更新して、プレビューを開きます。**

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

ターミナルに表示された URL を開くと画面が見られます。Ctrl-C でプレビューを終了します。

**表示されるもの**：会話ボックスにまず「雨はまだ降っている。」が 1 文字ずつ表示され、下に 1 / 3 と出ます。表示し終えてからタップすると、小春の名前プレート、「笑顔」のタグ、セリフが現れます。

## API

### `createBeatPager(options)`

オプションはすべて省略できます。

| オプション | 標準値 | 説明 |
|---|---|---|
| `sdk` | なし | プレイヤーの言語を読むために使います。返信を受け取るには、別に `bindSdk(sdk)` を呼びます。 |
| `locale` | プレイヤーの言語 | 画面の言語です。`sdk` も `locale` もないときは繁体字中国語になります。 |
| `parser` | `{}` | どの人物と表情を読み取るかを指定します。下の表を見てください。 |
| `speakerColors` | `{}` | 名前プレートの色です。例：`{ '小春': '#e88' }`。 |
| `showExpressionTag` | `true` | 表情タグを表示するかどうかです。 |
| `backlogLines` | `2` | 上に残す直前の文の数です。0 にすると表示しません。 |
| `charsPerSecond` | `72` | 1 秒あたりに表示する文字数です。 |
| `autoPlayDelayMs` | `1400` | オート再生で 1 文ごとに止まる時間です。 |
| `streamBuffer` | `1` | 返信の生成中は、最後の何文かを表示せずに待ちます。 |
| `keyboard` | `true` | スペース、Enter、→ で進み、← で戻ります。 |
| `reducedMotion` | `'auto'` | システムで「視差効果を減らす」などがオンのときは、文字送りをしません。 |
| `copy` | `{}` | ボタンの文字を変えます：`prev`、`next`、`finish`、`autoOn`、`autoOff` など。 |
| `onBeat(beat, meta)` | なし | 文が変わるたびに呼ばれます。立ち絵や効果音の切り替えに使います。`meta.isHistory` が `true` なら過去の返信です。 |
| `onEnd(meta)` | なし | 最後の文が表示されたあと、プレイヤーがもう一度タップすると呼ばれます。選択肢を開くのに向いています。 |
| `onFinish(beat, meta)`、`onTypeTick(visible, full, beat)`、`onStateChange(state)` | なし | 1 文を表示し終えたとき、数文字表示するごと、状態が変わったときに呼ばれます。 |

`parser` のよく使う項目：

| 項目 | 説明 |
|---|---|
| `speakers` | 人物の一覧です。指定すると、地の文をセリフと取り違えにくくなります。 |
| `speakerAliases` | 別名です。例：`{ '小春さん': '小春' }`。 |
| `expressions`、`expressionAliases` | 用意している表情と、AI が書きそうな言い方です。一覧にないものは `defaultExpression`（標準は `'normal'`）になります。 |
| `sceneKeys` | 場所の名前を場面のキーに対応させ、`adv-kit` に渡して使います。 |
| `maxLineLength` | 地の文を区切る長さの目安です。標準は 110 です。 |

`createBeatPager` が返すオブジェクト：

| メンバー | 説明 |
|---|---|
| `mount(container)` | 会話ボックスを表示し、取り外す関数を返します。 |
| `bindSdk(sdk, options?)` | AI の返信の受け取りを始め、受け取りをやめる関数を返します。 |
| `setPage(key, text, { complete, startAt, history })` | 自分で文章を入れます。`key` が変わったときだけ最初から始まります。 |
| `next()`、`prev()`、`goTo(index)`、`skipToEnd()` | ページ送りです。 |
| `finishTyping()`、`setAutoPlay(on)`、`toggleAutoPlay()` | すぐに最後まで表示します。オート再生も切り替えます。 |
| `getState()`、`getBeats()` | 今どこまで読んだか、すべての文。 |
| `reset()`、`dispose()` | 中身の消去と、使用の終了です。 |

### そのほかの関数

| 関数 | 説明 |
|---|---|
| `parseBeatScript(text, options?)` | 画面を出さずに文を区切り、`{ beats, tail, sceneHint }` を返します。オプションは `parser` と同じです。 |
| `toAdvKitStep(beat)` | 1 文を `adv-kit` の場面ディレクター用の形式に変換します。含むのは場面の見出しと場面のキーだけです。 |
| `createBeatPagerCore(options)` | 画面のないバージョンです。会話ボックスを自分で描きたいときに使います。 |

## エラー処理

このコンポーネントに独自のエラーコードはありません。読み取れない文章は地の文になり、途中で止まることはありません。

| 状況 | 対処 |
|---|---|
| `mount()` が `TypeError` を投げる | 渡した要素が存在しません。コンテナがページにあるかを確認してください。 |
| セリフが地の文になる | セリフにはかぎ括弧などの引用符が必要です。空白や `-` を含む名前は読み取れないので、空白のない名前にしてください。 |
| `onBeat` の中で投げたエラー | そのまま外に投げられます。自分で `try` を使って受け止めてください。 |

## 制限とよくある質問

**返信の生成中、表示が 1 文遅れるのはなぜですか？**
最後の文はまだ書き終わっていないかもしれないので、次の文が出るか返信が終わるまで待ちます。`streamBuffer` を 0 にすると、待つ文が 1 つ減ります。

**ページを開き直すとどうなりますか？**
プラットフォームが過去のメッセージをもう一度送り、`onBeat` が過去の返信それぞれの最初の文で 1 回ずつ呼ばれます。効果音を鳴らしたり場面を切り替えたりする前に、`meta.isHistory` を確認してください。

**離れるときは何をしますか？**
`mount` と `bindSdk` が返した 2 つの関数を呼んでから、`dispose()` を呼びます。
