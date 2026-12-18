# 再現可能なランダム・ダイス・山札・日替わりシード

このコンポーネント（`community/game-rng-kit`）は、ゲームカードやストーリーカード向けに再現可能な乱数ユーティリティを提供します。重み付き抽選、段階的な確率上昇と確定排出カウント（外れるほど確率が上がり規定回数で必ず当たる天井仕組み）、RPG ダイス式、自動リシャッフル対応の純粋 JSON 山札、そして世界共通の UTC 日替わりシードを扱えます。同じシードからは常に同じ結果列が得られるため、再読み込みやリプレイで手札やドロップ結果が変わることはありません。

外部依存ゼロ・DOM 非依存で、`official/game-core` と同じ FNV-1a＋mulberry32 アルゴリズムを採用しているため、コマンド内では `ctx.rng` をそのまま渡せます。

**使いどころ**：重み付きドロップ、天井カウント（`pityRoll`）、ダイス式（`2d6+3`、`2d20kh1`、`4d6dl1`）、山札・捨て札管理、共通の日替わりシードが必要なカードに向いています。チャット冒険でダイス演出カードや目標値を伏せた判定 UI まで欲しい場合は、このライブラリを内蔵している `community/chat-check-roll` を使ってください。

![community/game-rng-kit の再現可能なダイス式・重み付き抽選・天井カウント・山札管理](media/cover.webp)

*`community/game-rng-kit` の再現可能なダイス式・重み付き抽選・天井カウント・山札管理*

## インストール

```sh
hearthroom component add community/game-rng-kit --dir my-game
hearthroom media manifest my-game
```

`official/game-core` への依存はありません。2 行目を実行したあと、素材マニフェストで `dist/index.mjs` に短いキー名（`game-rng-kit` など）を付けてください。

## 最小サンプル

```js
const { weightedPick, rollDice, pityRoll, createDeck, drawCards, dailySeed } =
  await import(url('game-rng-kit'));

// game-core の command.apply(draft, args, { rng }) 内で ctx.rng をそのまま渡す例：
const check = rollDice(rng, '2d6+3');
const drop = weightedPick(rng, [
  { item: 'ポーション', weight: 70 },
  { item: '遺物', weight: 30 },
]);
const pity = pityRoll(rng, { baseRate: 0.05, streak: draft.streak, softPityAt: 7, hardPityAt: 10 });
draft.streak = pity.nextStreak;

const deck = createDeck(['斬撃', '防御', '火花', '集中'], rng);
const { drawn, reshuffled } = drawCards(deck, 3, rng);
const todaySeed = dailySeed('2026-12-18'); // 'daily:2026-12-18'
```

## API

### シード生成とランダム抽選

| 関数 | 戻り値 | 説明 |
|---|---|---|
| `createSeededRng(seed)` | `{ next(), int(maxExclusive) }` | `official/game-core` と同じアルゴリズムの独立した決定論的乱数ストリームを作成します |
| `forkSeed(baseSeed, salt)` | `string` | 元のシード文字列を露出させず、衝突しないサブシステム用の派生シードを作ります |
| `dailySeed(utcDateStr?)` | `string` | UTC 基準の `'daily:YYYY-MM-DD'` を返します（日付文字列を渡した場合は実在する日付か検証します） |
| `weightedPick(rng, items)` | `T` | `[{ item, weight }]` から重み付きで 1 件選びます。重み `0` は無視し、合計重みが `<= 0` のときは例外を投げます |
| `shuffle(rng, list)` | `T[]` | 元の配列を変更せず、Fisher-Yates 法でシャッフルした新しい配列を返します |
| `sample(rng, list, count)` | `T[]` | 元の配列を変更せず、重複なしで `count` 件を取り出します |

### ダイス式と天井ロール

| 関数 | 戻り値 | 説明 |
|---|---|---|
| `parseDiceExpr(expr)` | `{ expr, terms, modifier }` | `rng` を消費せずにダイス式の構文を解析・検証します |
| `rollDice(rng, expr)` | `{ total, rolls, kept, dropped, modifier, expr }` | `d20`、`2d6+3`、`2d20kh1`、`2d20kl1`、`4d6dl1`、`4d6dh1`、`1d8+1d4-1` などの RPG ダイス式を計算します |
| `pityRoll(rng, options)` | `{ hit, nextStreak, rate }` | `baseRate` から始まり、`softPityAt` 以降は線形に確率を上げ、`hardPityAt` で確定ヒットさせて `nextStreak` を `0` に戻します |

### 純粋 JSON の山札管理

| 関数 | 戻り値 | 説明 |
|---|---|---|
| `createDeck(cards, rng?)` | `{ draw, hand, discard, exhaust }` | JSON 保存可能な山札状態を作成します（`rng` を渡すと初期山札をシャッフルします） |
| `drawCards(deck, count, rng)` | `{ drawn, reshuffled }` | `hand` に最大 `count` 枚引き、`draw` が空になれば `discard` を自動でシャッフルして戻します |
| `discardCard(deck, index, exhaust?)` | `T \| null` | `deck.hand[index]` を `discard`（`exhaust` が `true` の場合は山札に戻らない `exhaust`）へ移します |

## よくある質問

**`official/game-core` のコマンド内では、`createSeededRng` と `ctx.rng` のどちらを使うべきですか？**
`ctx.rng` をそのまま `rollDice`、`weightedPick`、`pityRoll`、`drawCards` に渡してください。コマンドのたびに乱数を作り直すと毎回同じ列に戻ってしまいますが、`ctx.rng` を使えば操作ログのリプレイ結果が一致します。

**パーティクル演出や効果音のピッチ変化にも同じ `rng` を使っていいですか？**
演出用には `createSeededRng('fx')` のような別ストリームを用意してください。描画フレームや音声再生で `ctx.rng` を消費すると、フレーム落ちやセーブ復元のたびにゲーム本編の乱数列がずれてしまいます。

**`createDeck` のオブジェクトはそのまま `game.state` に保存できますか？**
各カードの要素（文字列、ID、プレーンオブジェクト）が JSON シリアライズ可能であれば、そのまま保存できます。`draw`・`hand`・`discard`・`exhaust` はすべて通常の配列です。

**日替わりチャレンジを後日リプレイしても同じシードになるようにするには？**
開始時点の UTC 日付文字列（例：`'2026-12-18'`）を初期シードや開始コマンドの引数に記録し、`dailySeed(dateStr)` に渡してください。引数なしの `dailySeed()` は実行時点の UTC 日付を読むため、翌日以降のリプレイで値が変わります。
