# 乱数・ダイス・山札

抽選・ダイス・シャッフル・山札・日替わりシードなど、ランダムな結果を計算する関数集です。同じシードからは必ず同じ結果が出るので、再読み込みやリプレイをしても変わりません。

計算だけを受け持ち、画面の表示やセーブは行いません。結果の見せ方と保存先はカード側で決めます。

**使いどころ**：戦利品、カード抽選、山札、ダイス式、全員が同じ問題に挑む日替わりチャレンジに向いています。チャットにダイスの画面を出したいときは `community/chat-check-roll` を使ってください。この関数集も含まれています。

![game-rng-kit でダイス・抽選・山札を試したデモ画面](media/cover.webp)

*game-rng-kit でダイス・抽選・山札を試したデモ画面*

## インストール

いまあるカードに加えるときは、まずコンポーネントを入れます。必要なほかのコンポーネントも一緒に入ります。

```sh
hearthroom component add community/game-rng-kit --dir my-game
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
hearthroom component add community/game-rng-kit --dir my-game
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
  const { createSeededRng, rollDice, weightedPick, createDeck, drawCards } = await use('game-rng-kit');
  const rng = createSeededRng('demo-1');
  const deck = createDeck(['斬撃', '防御', '火花', '集中'], rng);

  sdk.stage.open('full');
  const show = (text) => {
    const line = document.createElement('p');
    line.textContent = text;
    sdk.stage.el().append(line);
  };

  show('2d6+3 → ' + rollDice(rng, '2d6+3').total);
  show('戦利品 → ' + weightedPick(rng, [{ item: '薬', weight: 70 }, { item: '遺物', weight: 30 }]));
  show('3 枚引く → ' + drawCards(deck, 3, rng).drawn.join('、'));
}
```

`sdk` はどのカードにも用意されるプラットフォームの窓口です。`use('名前')` は素材リストを見て、入っているコンポーネントを読み込みます。バージョン番号を書かないので、更新してもコードを直す必要はありません。

**4. 素材リストを更新して、プレビューを開きます。**

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

ターミナルに表示された URL を開くと画面が見られます。Ctrl-C でプレビューを終了します。

**表示されるもの**：`2d6+3 → 12`、`戦利品 → 遺物`、`3 枚引く → 防御、斬撃、火花` の 3 行です。再読み込みしても同じ結果になります。`demo-1` を別の文字に変えると結果も変わります。

## API

### シード

| 関数 | 戻り値 | 説明 |
|---|---|---|
| `createSeededRng(seed)` | `{ next(), int(maxExclusive) }` | 文字列のシードから乱数の元を作ります。`next()` は 0 以上 1 未満の小数、`int(n)` は 0 から n−1 の整数を返します。 |
| `forkSeed(baseSeed, salt)` | `string` | あるシードから別のシードを作り、仕組みごとに乱数を分けます。 |
| `dailySeed(date?)` | `string` | `daily:YYYY-MM-DD` を返します。日付を省くと現在の UTC の日付を使います。 |

### 抽選

| 関数 | 戻り値 | 説明 |
|---|---|---|
| `weightedPick(rng, items)` | 選ばれた `item` | `items` は `[{ item, weight }]` です。`weight` が大きいほど選ばれやすく、0 は選ばれません。 |
| `shuffle(rng, list)` | 新しい配列 | 並べ替えた新しい配列を返し、元の配列は変えません。 |
| `sample(rng, list, count)` | 新しい配列 | 別々の位置から `count` 個を取り出し、元の配列は変えません。 |
| `pityRoll(rng, { baseRate, streak, softPityAt?, hardPityAt })` | `{ hit, nextStreak, rate }` | 天井付きの抽選です。`streak` はこの抽選までに続けて外れた回数です。`softPityAt` 回目から確率が上がり、`hardPityAt` 回目は必ず当たります。`softPityAt` を省くと天井だけになります。`nextStreak` は次の抽選のために保存してください。 |

### ダイス

| 関数 | 戻り値 | 説明 |
|---|---|---|
| `rollDice(rng, expr)` | `{ total, rolls, kept, dropped, modifier, expr }` | `d20`、`2d6+3`、`1d8+1d4-1` のほか、`2d20kh1`（高い 1 個を採用）、`2d20kl1`（低い 1 個を採用）、`4d6dl1`（低い 1 個を除外）、`4d6dh1`（高い 1 個を除外）が使えます。 |
| `parseDiceExpr(expr)` | `{ expr, terms, modifier }` | ダイスを振らずに、式が正しいかだけを調べます。 |

### 山札

| 関数 | 戻り値 | 説明 |
|---|---|---|
| `createDeck(cards, rng?)` | `{ draw, hand, discard, exhaust }` | 山札を作ります。`rng` を渡すと先に混ぜ、省くと元の順のままです。 |
| `drawCards(deck, count, rng)` | `{ drawn, reshuffled }` | `hand` にカードを引き、`deck` を直接書き換えます。山札が尽きると `discard` を混ぜて戻します。どちらも空なら、引けた枚数だけ返します。 |
| `discardCard(deck, index, exhaust?)` | 取り除いたカード、または `null` | 手札の `index` 番目（0 から数えます）を `discard` へ移します。3 つ目に `true` を渡すと `exhaust` へ移り、山札には戻りません。 |

`rng` は必須です。`game-core` のコマンド内では、コマンドが受け取った `rng` を渡します。それ以外では `createSeededRng` で作ります。

## エラー処理

引数が正しくないと、すぐに `TypeError` か `RangeError` が発生します。メッセージは `game-rng-kit:` で始まります。よくあるもの：

| メッセージ | 原因と対処 |
|---|---|
| `expected an RngLike object` | `rng` がないか、別のものを渡しています。最初の引数には `createSeededRng` の戻り値か `game-core` の `rng` を渡します。`drawCards` では 3 番目です。 |
| `seed must be a string` | シードは文字列にします。数値は先に文字列へ変換してください。 |
| `total weight must be … greater than 0` | すべての `weight` が 0 です。1 つ以上を 0 より大きくします。 |
| `sample count must be an integer between 0 and …` | リストの数より多く取り出そうとしています。`Math.min(count, list.length)` を使います。 |
| `invalid dice term`、`malformed dice expression` | ダイス式の書き方が違います。プレイヤーに入力させる場合は、先に `parseDiceExpr` で確かめてエラーを受け取ってください。 |
| `softPityAt must be … between 1 and hardPityAt` | 確率が上がり始める回数は、必ず当たる回数より後にできません。 |
| `dailySeed expects strict YYYY-MM-DD format` | 日付は `2026-12-18` の形で、実在する日にします。 |

`discardCard` は該当するカードがなくてもエラーにならず、`null` を返します。

## 制限とよくある質問

**`game-core` を使う場合も、乱数の元を自分で作りますか？**
いいえ。コマンドが受け取った `rng` を渡してください。コマンド内で新しく作ると毎回最初からになり、同じ結果が続きます。

**アニメーションや効果音にも同じ `rng` を使えますか？**
使わないでください。画面側で 1 回使うたびに、その後のゲームの結果が変わります。`createSeededRng('fx')` のように別に作ります。

**山札は保存できますか？**
できます。カードが JSON に変換できれば、山札もそのまま保存できます。

**日替わりチャレンジを翌日にリプレイすると変わりますか？**
開始時の日付を保存し、`dailySeed(日付)` に渡してください。日付を省くと、翌日は別のシードになります。

**ダイスに上限はありますか？**
1 項につき 1,000 個・1,000,000 面まで、1 つの式は 16 項までです。
