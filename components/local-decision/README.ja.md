# キャラクターの行動選択

仲間や敵の行動、イベントの候補に点数を付け、指示に沿って次の一手を選べます。オフラインで再現できます。

**使いどころ**　仲間の救援や拠点防衛、イベントの選択に使えます。順序が固定ならリストで十分です。状態の保存と実行前の再確認はゲーム側で行います。

![拠点争奪の例で、予備隊の8人に行き先を指定した様子。](media/cover.webp)

*拠点争奪の例で、予備隊の8人に行き先を指定した様子。*

## インストール

```sh
hearthroom component add community/local-decision --dir my-game
hearthroom media manifest my-game
```

`assets/components/community/local-decision@1.0.0/dist/index.mjs`

アセット一覧でファイルに短いキーを割り当て、url に渡します。更新時は対応先だけを変更します。

## 最小例

優先指定は加点のみです。候補を限定するには allow を使います。

```js
export async function start({ manifest, url }) {
  const key = Object.keys(manifest.assets).find(k =>
    k.includes('/local-decision@') && k.endsWith('/dist/index.mjs'))
  const { pick } = await import(url(key))
  const actions = [
    { id: 'guard', legal: true, score: 5 },
    { id: 'aid', legal: true, score: 2 }
  ]
  const soft = pick(actions, { order: { prefer: { aid: 1 } } })
  const hard = pick(actions, { order: { allow: ['aid'] } })
  console.log(soft.id, hard.id) // guard aid
}
```

## API

| JS | キャラクターの行動選択 |
|---|---|
| `pick(actions, options)` | 実行できる行動の ID か null を返します。debug で trace を確認できます。 |
| `step(state, {tick, actors}, options)` | シミュレーションのステップごとに順番を回し、state を保存します。被弾や命令の変更時は wake を指定します。 |
| `resolvePlan(previous, request, reply, now)` | 精算済みで期限内の返答が両方のリストにあれば採用します。それ以外は有効な前の方針、既定値、null の順に選びます。 |

```js
const { step } = await use('local-decision')
const actions = [{id:'aid', legal:true, score:4, estimate:{score:5, expiresAt:12}}]
const actors = [{id:'ally', actions, wake:true}]
const {state, choices} = step(null, {tick:10, actors}, {seed:'team', interval:4, batchSize:2})
```

## FAQ

**指示が衝突したら？** allow 内の実行可能な行動に限ります。空なら待機します。

**難易度の調整方法は？** interval を長くすると反応が遅くなります。mistake を {chance:0.1, top:3, gap:1} にすると、時々僅差の別候補を選びます。margin で切り替えを抑えます。再生時はシード、入力順、ステップを揃えます。

**小型モデルは使える？** scoreFn は同期式です。Worker や GPU で先に計算し、各行動に estimate を付けます。状況が変われば破棄し、expiresAt で元の点数に戻します。ローカル選択ではモデルを呼び出しません。指揮官用の context は通常の課金対象です。
