[English](README.md) · [繁體中文](README.zh-Hant.md) · [简体中文](README.zh-Hans.md) · [日本語](README.ja.md) · [한국어](README.ko.md)

# 6 件のお手本で、誰を先に助けるか仲間に教える

助けを求めている人は同じでも、お手本を変えると仲間が別の人を選びます。二つの特徴量を使う線形モデルで、手元での学習にも実行にもポイントはかかりません。候補を列挙でき、優先順位の付け方を例で教えたいときに向いています。距離だけで決めるなら、ルールを書く方が簡単です。

## 手元で両方試す

このディレクトリをコピーし、中に移動して Node.js 22 以上で実行します。パッケージの追加は不要です。以下は標準入出力を使うシェルコマンドです。お手本を上書きしないよう、学習結果は新しいファイルに保存します。

```sh
node train.mjs near.json > near-weights.json
node check.mjs < near-weights.json
# model near

node train.mjs urgent.json > urgent-weights.json
node check.mjs < urgent-weights.json
# model urgent

echo '{}' | node check.mjs
# rules near
```

[check.mjs](check.mjs) に登場するのは毎回同じ 3 人です。1 人目は 2 マス先で危険度 0.1、2 人目は 8 マス先で危険度 0.9。3 人目は最も近く危険度も最高ですが、道が塞がっています。モデルが順位を付けるのは最初の 2 人だけです。最後の実行ではファイルが不正なので、助けに行ける中で一番近い人を選びます。

## 自分のお手本で学習させる

[near.json](near.json) をコピーします。各行に距離（0〜10 マス）、危険度（0〜1）、優先して助けるか（1 または 0）を順に書きます。例は `[2, 0.9, 1]` です。両方のラベルを含めてください。[urgent.json](urgent.json) のように距離を固定し、危険度だけを変えてみましょう。新しいファイル名で学習と確認のコマンドを再実行します。

[train.mjs](train.mjs) は距離を 10 で割り、ラベルごとに平均位置を求めます。候補ごとに「優先しない」グループの中心までの距離の二乗から「優先する」グループの中心までの距離の二乗を引きます。差が最大の人を先に助けます。展開すると `w[0] × 距離 / 10 + w[1] × 危険度 + bias` です。中心が重なると学習はエラーになります。「二つの条件の片方だけを満たすときに選ぶ」といった非線形の好みは学べません。学習に使わなかった状況で元のルールと比べてください。

## ゲームにつなぐ

カードの素材に入れるのは [policy.mjs](policy.mjs) と採用した重みの JSON だけです。学習データと Node スクリプトは手元に残し、ダウンロードできる重みは公開情報として扱います。素材の追加や差し替えの後は、カードのディレクトリの外で `hearthroom media manifest my-game` を実行します。my-game はカードのパスに置き換え、素材一覧でキーを確認してください。

ターン開始時に素材の URL を同期的に返す関数 `url(key)` を渡します。game-core を使っていれば `key => game.assets.url(key)` を渡せます。`policyKey` はモジュール、`weightsKey` は重みのキーです。省略可能な `signal` を渡すと、退出時に AbortController で取得を中止できます。

```js
export async function prepare(url, policyKey, weightsKey, signal) {
  const { loadPolicy } = await import(url(policyKey))
  return loadPolicy(() => url(weightsKey), { signal })
}
```

```js
const policy = await prepare(url, policyKey, weightsKey, signal)
const next = policy.choose([
  { id: 'near',   legal: true, distance: 2, danger: 0.1 },
  { id: 'urgent', legal: true, distance: 8, danger: 0.9 }
])
```

- 読み込みはターンごとに一度です。`policy.source` は `model` または `rules` です。候補には空でない一意の固定文字列を id として付け、ゲーム側で legal を決めます。legal が厳密に true で特徴量が範囲内の候補だけを比べます。同点なら先頭、候補がなければ null を返します。退出後や別のゲームに移った後は結果を捨て、実行前にもう一度その手が使えるか確認してください。
- バージョン、特徴量の順序、数値、次元を検査し、既知の入力 3 件の点数を学習時に直接求めた二乗距離の差と照合します。形式や採点の間違いは検出できますが、出所の信頼性や面白さは判定できません。
- この例では重みの上限が 4 KiB、取得のタイムアウトは標準で 1 秒です。重みの欠落、取得失敗、中止、時間切れ、照合失敗では最寄りの候補を選びます。モジュール自体の読み込みは必須です。特徴量や単位を変えるときは学習、読み込み、照合を一緒に直し、バージョンを上げてください。
