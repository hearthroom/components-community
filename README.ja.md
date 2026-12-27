[English](README.md) · [繁體中文](README.zh-Hant.md) · [简体中文](README.zh-Hans.md) · [日本語](README.ja.md) · [한국어](README.ko.md)

# Hearthroom コミュニティコンポーネント

[Hearthroom](https://sukisuki.ai) でカードを作るすべての人のための部品集です。チャット中のダイスロールやキャラクターシート、一文ずつ進む会話ウィンドウ、立ち絵と場面転換、効果音、セーブ、2D・3D のゲームエンジンなどがそろっています。チャット中心のカードにも、ゲームのカードにも使えるものがあります。部品ひとつひとつを**コンポーネント**と呼びます。コンポーネントはコード、説明書、バージョン番号、オープンなライセンスが入ったフォルダで、カードに追加すればその部分を自分で書かずに済みます。

コンポーネントを保守するのも、何を採用してどう作るかを決めるのも、コミュニティと作者です。Hearthroom は公開の場となるプラットフォームを提供します。

ここにあるゲームコアとエンジンは、最初のバージョンにすぎません。改良しても、保守を引き継いでも、まったく別のものを自分で作って公開してもかまいません。変更や問題の報告はこのリポジトリで受け付けます。[公式ソース](https://github.com/hearthroom/components)はここから安定版を取り込むだけなので、こちらのほうが新しいことがあります。すでにコンポーネントを使っているカードは、作者が更新するまで、追加したときのバージョンのまま動きます。

## コンポーネントを使う

1. [コンポーネント一覧](https://sukisuki.ai/ja/components)から選びます。できることと使い方は各ページに載っています。
2. [Hearthroom CLI](https://github.com/hearthroom/cli#install)（コマンドラインツール）をインストールします。
3. カードのフォルダに追加します。

   ```sh
   hearthroom component add community/sfx-synth --dir my-card
   ```

4. そのコンポーネントの README にある「最小サンプル」のとおりに組み込みます。AI アシスタントにカードを書いてもらう場合は、`hearthroom component guide community/sfx-synth` を実行させてください。AI 向けの説明が表示されます。

ゲームの仲間に自分で判断してほしいときは、カードを書く AI に[判断の組み立て方](docs/decisions.ja.md)を渡してみましょう。[6 件のお手本](docs/examples/decision-model/README.ja.md)を使って手元のパソコンで仲間に教えることもできます。

## リポジトリの読み方

コンポーネントの中身を知りたいときは、README、`AGENTS.md`、`src/` の順に読みます。最初の一つには、ほかのコンポーネントを必要としない [sfx-synth](components/sfx-synth/README.ja.md) が向いています。

| 場所 | 内容 |
|---|---|
| `components/` | コンポーネントごとのフォルダ。説明、コード、テスト、画像 |
| `cards/` | カードのソース。[wolf6](cards/wolf6/README.md) は人狼ゲーム一式 |
| `contracts/` | `component.json` などのデータファイルの形式 |
| `scripts/` | テストの実行、公開、人狼のキャラクターパック作成 |
| `templates/` | README のごく簡単なひな形 |
| `test/` | カードと公開スクリプトのテスト。コンポーネントのテストは各フォルダ内 |
| `tools/` | 地図データを準備するための補助コード |
| `hearthroom-source.json` | 収録コンポーネントの一覧。手で登録します |
| `hearthroom-index.json` | 公開用の索引。CLI が書き出すので手で編集しないでください |

## 変更が公開されるまで

1. **相談**：アイデアは Discussions で話します。バグや、やると決まった作業は Issue にします。小さな修正なら省いてかまいません。
2. **ブランチ**：自分の fork で変更します。
3. **チェック**：まず手元で実行します。プルリクエストでも自動で実行されます。
4. **同意**：既存のコンポーネントなら、その担当者の同意を得ます。新しいものは、コミュニティメンテナーがライセンスと安全性、README のとおりに動くかを確認します。
5. **マージ**：コミュニティメンテナーが承認してマージします。マージがそのまま公開になり、新しいバージョンには自動でタグが付いて一覧に載ります。公開済みのバージョンは変更できないため、後から直すときは新しいバージョン番号が必要です。

## 参加する

手軽なものから順に：

- 質問に答える、または[既存の Issue](https://github.com/hearthroom/components-community/issues) に知っていることを書き足す。
- [問題を報告する](https://github.com/hearthroom/components-community/issues/new/choose)。
- 説明の誤りや翻訳を直す。
- バグを直し、テストを付ける。
- 新しいコンポーネントを提案し、作る。

手順は [CONTRIBUTING.md](CONTRIBUTING.md)（英語）にあります。[Issue の例](docs/examples/issue.md)と[プルリクエストの例](docs/examples/pull-request.md)も用意しています。AI アシスタントは [AGENTS.md](AGENTS.md) を読んでください。誰が何を決めるか、メンテナーになるにはどうするかは [GOVERNANCE.md](GOVERNANCE.md) に書いてあります。各コンポーネントの担当者と、引き継ぐ人を探しているものは [OWNERS.md](OWNERS.md) にあります。

## 話す場所

日本語で書いてかまいません。

- **質問**：[Q&A](https://github.com/hearthroom/components-community/discussions/categories/q-a)
- **アイデア**：[Ideas](https://github.com/hearthroom/components-community/discussions/categories/ideas)
- **完成したものの紹介**：[Show and tell](https://github.com/hearthroom/components-community/discussions/categories/show-and-tell)
- **チャット**：[Discord チャンネル](https://discord.com/channels/1547534113601224764/1585587095039377498)

参加するときは[行動規範](CODE_OF_CONDUCT.md)を守ってください。コードは [MIT ライセンス](LICENSE)です。同梱している第三者のファイルは [NOTICE](NOTICE) に記載しています。
