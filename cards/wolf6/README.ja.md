# 人狼ゲーム完全サンプル

人狼ゲームのカード一式のソースコードです。プレイヤー 1 人と 5〜11 人の AI が同じ卓を囲み、役職の配布、夜の行動、発言、投票、最後の役職公開まで遊べます。別のカードに組み込む部品ではなく、丸ごと 1 枚のカードです。

ソースコード一式は [`cards/wolf6`](https://github.com/hearthroom/components-community/tree/main/cards/wolf6) にあります。このページの「リポジトリ」からも開けます。

**使いどころ**：複数の AI がそれぞれ秘密を持って同じ卓につくゲームを作りたいとき、完成した作品の組み立て方を知りたいとき、自分の人狼ルールを作りたいときに使います。AI ごとに記憶を分けたいだけなら、`community/multi-context-table` を使います。

![投票画面。各席の自称役職と、何人に疑われているかが見える](promo/vote.webp)

*投票画面。各席の自称役職と、何人に疑われているかが見える*

先に遊んでみたいときは、コンポーネントライブラリのこのページにある「デモを遊ぶ」を押します。

## インストール

リポジトリをダウンロードします。

```sh
git clone --depth 1 https://github.com/hearthroom/components-community
cd components-community
```

人狼は `cards/wolf6` フォルダーにあります。ダウンロードにログインは不要で、ポイントもかかりません。

`hearthroom component add community/wolf6` はカード全体には使えません。カードにライセンスファイルが 1 つ入るだけです。

## 最小サンプル

まずはルールから見ます。ゲームを開く必要はありません。Node.js 22 以降が必要です。`components-community` フォルダーに `boards.mjs` を作り、次のコードを貼り付けます。

```js
import { SIZES, levelsFor, boardOf, nightSteps } from './cards/wolf6/rules.mjs';

for (const seats of SIZES) {
  for (const level of levelsFor(seats)) {
    console.log(seats, level, boardOf(seats, level), nightSteps(seats, level).join(' > '));
  }
}
```

実行します。

```sh
node boards.mjs
```

6〜12 人の卓について、難易度ごとの役職と夜の行動順が表示されます。たとえば 6 人の標準構成では、人狼 2 人、占い師、魔女、狩人、村人 1 人で、夜は人狼、魔女、占い師の順です。

構成を変えるには、`cards/wolf6/rules.mjs` の `BOARDS` を書き換えて保存し、もう一度実行します。変更したら、用意されているテストで確かめます。

```sh
node --test test/wolf6-night.test.mjs test/wolf6-talk.test.mjs
```

この 2 つはすぐに終わります。ほかのテストも `test/` にあり、名前は `wolf6` で始まります。`wolf6-long` で始まるものは数分かかります。

## API

### 各ファイルの役割

| ファイル | 内容 |
|---|---|
| [`rules.mjs`](https://github.com/hearthroom/components-community/blob/main/cards/wolf6/rules.mjs) | ルール。役職、夜の順番、投票、勝敗、各 AI に見せる情報。画面は扱いません。 |
| [`contexts`](https://github.com/hearthroom/components-community/blob/main/cards/wolf6/contexts) | AI の各席と軍師のプロンプトと設定。 |
| [`app.mjs`](https://github.com/hearthroom/components-community/blob/main/cards/wolf6/app.mjs)、[`model.mjs`](https://github.com/hearthroom/components-community/blob/main/cards/wolf6/model.mjs)、[`facts.mjs`](https://github.com/hearthroom/components-community/blob/main/cards/wolf6/facts.mjs)、[`pages.mjs`](https://github.com/hearthroom/components-community/blob/main/cards/wolf6/pages.mjs) | 対局の進行。状態を読み、プレイヤーがどこまで読んだかを覚え、操作を受け取り、AI に行動させます。 |
| [`view.mjs`](https://github.com/hearthroom/components-community/blob/main/cards/wolf6/view.mjs)、[`view-parts.mjs`](https://github.com/hearthroom/components-community/blob/main/cards/wolf6/view-parts.mjs)、[`style.mjs`](https://github.com/hearthroom/components-community/blob/main/cards/wolf6/style.mjs) | 画面とスタイル。端末ではなく、使える広さに合わせて配置します。 |
| [`text.mjs`](https://github.com/hearthroom/components-community/blob/main/cards/wolf6/text.mjs)、[`copy.mjs`](https://github.com/hearthroom/components-community/blob/main/cards/wolf6/copy.mjs) | 5 言語のすべての文章。 |
| [`night.mjs`](https://github.com/hearthroom/components-community/blob/main/cards/wolf6/night.mjs)、[`talk.mjs`](https://github.com/hearthroom/components-community/blob/main/cards/wolf6/talk.mjs)、[`status.mjs`](https://github.com/hearthroom/components-community/blob/main/cards/wolf6/status.mjs) | 夜の待ち時間の調整、発言から席と役職を見つける処理、問題が起きたときの説明。 |
| [`packs.mjs`](https://github.com/hearthroom/components-community/blob/main/cards/wolf6/packs.mjs)、[`own-cast.mjs`](https://github.com/hearthroom/components-community/blob/main/cards/wolf6/own-cast.mjs) | 卓の人物を入れ替える機能。 |
| [`card.json`](https://github.com/hearthroom/components-community/blob/main/cards/wolf6/card.json)、[`definition.md`](https://github.com/hearthroom/components-community/blob/main/cards/wolf6/definition.md)、[`welcome.md`](https://github.com/hearthroom/components-community/blob/main/cards/wolf6/welcome.md) | カードの設定、AI のツール、書き出し。 |
| [`launch.mjs`](https://github.com/hearthroom/components-community/blob/main/cards/wolf6/launch.mjs)、[`build.json`](https://github.com/hearthroom/components-community/blob/main/cards/wolf6/build.json) | 起動用のコードと、使うコンポーネントの一覧。 |
| [`docs/strategy-guide.md`](https://github.com/hearthroom/components-community/blob/main/cards/wolf6/docs/strategy-guide.md) | AI の各席が読む戦い方の手引き。 |
| [`art`](https://github.com/hearthroom/components-community/blob/main/cards/wolf6/art)、[`promo`](https://github.com/hearthroom/components-community/blob/main/cards/wolf6/promo) | 立ち絵、背景、スクリーンショット。 |

### `rules.mjs` のおもなエクスポート

| 名前 | 説明 |
|---|---|
| `makeWolf(options)` | `game-core` の `createGame` に渡すゲーム定義を作ります。 |
| `BOARDS`、`boardOf(seats, level)` | 人数と難易度ごとの役職構成。 |
| `levelsFor(seats)` | その人数で選べる難易度。 |
| `nightSteps(seats, level)` | 夜の行動順。 |
| `PERSONAS` | 組み込みキャラクターの話し方。 |

## エラー処理

| 状況 | 原因と対処 |
|---|---|
| `ERR_MODULE_NOT_FOUND` | `boards.mjs` が `components-community` フォルダーにないか、別のフォルダーで実行しています。 |
| `BOARDS` を変えたのに結果が変わらない | 難易度の名前を間違えてもエラーにはならず、`boardOf` は標準の構成を返します。名前は `easy`、`standard`、`advanced` だけです。 |
| ルールを変えたらテストが失敗する | テストには現在のルールが書かれています。意図した変更なら、テストも合わせて直します。 |

## 制限とよくある質問

**自分のゲームに作り替えて公開できますか？**
できます。MIT ライセンスなので、ライセンスファイルは残してください。画像は AI で生成したもので、一緒に含まれています。

**プレビューや push ができるカードにするには？**
Node.js 22 以降と [Hearthroom CLI](https://cli.hearthroom.club) が必要です。2 つのリポジトリを同じフォルダーに、`--depth 1` を付けずにすべてダウンロードします。こうすると、使っている各コンポーネントの正式版がカードに記録されます。

```sh
git clone https://github.com/hearthroom/components
git clone https://github.com/hearthroom/components-community
cd components
npm ci
node scripts/build-demo-card.mjs --card ../components-community/cards/wolf6 --engine dom --hosting library --out ../my-werewolf
cd ../my-werewolf
hearthroom card check
hearthroom game preview --serve --open
```

最後のコマンドで、ゲームが自分のパソコンで開きます。AI の返答はダミーで、ログインもポイントも必要ありません。問題がなければ `hearthroom card push` を実行します。自分のアカウントに非公開の試用カードができ、最後の push から 3 日間残ります。

- 変更したファイルは、ビルドの前に `components-community` でコミットしてください。コミットしていないファイルがあると、スクリプトは止まります。
- `cards/wolf6/card.json` の名前と紹介文を自分のものに変えてください。
- ゲーム本体のプログラムは公開 URL を持つファイルになり、だれでも読めます。

**ほかの作品の人物は入っていますか？**
入っていません。二次創作のキャラクターパックは別に作られていて、このソースコードには含まれません。自分の人物で卓を作るには、[キャラクターパックの説明](https://github.com/hearthroom/components-community/blob/main/cards/wolf6/docs/character-packs.md)（英語）を見てください。

**公開中のカードと同じものですか？**
同じです。公開中のカードを更新すると、ここも更新されます。

**1 局遊ぶとポイントを使いますか？**
使います。AI の発言や行動のたびに AI を呼び出します。ソースコードを読んだりテストを実行したりするのに、ポイントはかかりません。
