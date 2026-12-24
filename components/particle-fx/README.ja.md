# 2D パーティクル

画面に粒子を出します。爆発、紙吹雪、コイン、火花、降り続ける雪などです。図形はすべてプログラムで描くので、画像を用意する必要はありません。

透明なキャンバスに描くので、クリックの邪魔になりません。2D だけなので、3D の物の後ろに粒子を出すことはできません。

**使いどころ**：クリアのお祝い、打撃、宝物の入手、雪を降らせるといった雰囲気づくりに使います。揺れや浮かぶ文字も一緒に出したいときは `community/game-juice` と組み合わせてください。

![particle-fx で紙吹雪・コンボ・コイン・雪を同時に出した画面](media/cover.webp)

*particle-fx で紙吹雪・コンボ・コイン・雪を同時に出した画面*

## インストール

いまあるカードに加えるときは、まずコンポーネントを入れます。必要なほかのコンポーネントも一緒に入ります。

```sh
hearthroom component add community/particle-fx --dir my-game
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
hearthroom component add community/particle-fx --dir my-game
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
  const { createParticleFx } = await use('particle-fx');

  sdk.stage.open('full');
  const root = sdk.stage.el();
  root.innerHTML = '<div style="height:60vh;background:#141a2c"></div>';
  const field = root.firstChild;

  const fx = createParticleFx({ container: field });
  fx.ambient('snow');
  field.onclick = (event) => {
    const box = field.getBoundingClientRect();
    fx.burst('confetti', event.clientX - box.left, event.clientY - box.top);
  };
}
```

`sdk` はどのカードにも用意されるプラットフォームの窓口です。`use('名前')` は素材リストを見て、入っているコンポーネントを読み込みます。バージョン番号を書かないので、更新してもコードを直す必要はありません。

**4. 素材リストを更新して、プレビューを開きます。**

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

ターミナルに表示された URL を開くと画面が見られます。Ctrl-C でプレビューを終了します。

**表示されるもの**：暗い領域に雪が降り続けます。どこかをタップすると、その場所から紙吹雪が飛び出します。

## API

### `createParticleFx(options)`

| オプション | 既定 | 説明 |
|---|---|---|
| `container` | 必須 | この要素に粒子を描きます。幅と高さが必要です。 |
| `maxParticles` | `360` | 同時に出せる最大の数です。16〜1200。 |
| `dprCap` | `2` | キャンバスの解像度の上限です。スマートフォンで重いときは 1 にします。 |
| `reducedMotion` | `'auto'` | プレイヤーが動きを減らす設定にしていると、数が減り、遅くなります。 |
| `autoLoop` | `true` | 自分でアニメーションを動かします。`false` の場合は毎フレーム `step()` を呼びます。 |
| `sfx` | なし | `community/sfx-synth` で作ったオブジェクトです。噴き出すときに効果音も鳴ります。 |

| メンバー | 説明 |
|---|---|
| `burst(name, x?, y?, options?)` | 1 回噴き出します。位置はコンテナの左上からのピクセル数で、省くと中央です。 |
| `ambient(name, { rate, colors, scale, speed })` | 降らせ続け、`{ stop() }` を返します。`rate` は 1 秒あたりの数です。 |
| `step(ミリ秒)` | 1 フレーム進めます。 |
| `pause()`、`resume()` | 一時停止と再開です。停止中は `step()` を呼んでも動きません。 |
| `clear()` | 画面の粒子を消します。降らせ続けているものは別に `stop()` を呼びます。 |
| `resize()`、`setSfx()`、`setReducedMotion()` | 大きさの測り直しと設定の変更です。 |
| `activeCount`、`maxParticles`、`reducedMotion` | 今の数、上限、動きを減らしているかどうかです。 |
| `destroy()` | 取り除きます。 |

1 回の噴き出し：`spark`、`explosion`、`confetti`、`coinShower`、`comboBurst`、`smoke`、`hitRing`、`dust`、`heal`、`slash`、`hearts`、`snow`、`embers`、`trail`。

降らせ続けるもの：`snow`、`embers`、`dust`、`bubbles`。

`burst` のオプション：

| オプション | 説明 |
|---|---|
| `count` | 粒子の数です。 |
| `scale` | 大きさの倍率です。0.25〜4。 |
| `speed` | 最高速度で、単位は 1 秒あたりのピクセルです。例は `400` です。倍率ではありません。 |
| `angleDeg`、`spreadDeg` | 向きと広がる角度です。0 は右、-90 は上です。 |
| `gravity`、`drag`、`lifeMs` | 重力、減速、表示される時間です。 |
| `colors`、`shape`、`glyph` | 色、形、飛ばす文字です。`glyph` は形が `'glyph'` のときだけ使います。 |
| `sfx` | `false` で音を消すか、別の効果音の名前を指定します。 |

ほかに `PARTICLE_PRESETS`、`PARTICLE_PRESET_NAMES`、`AMBIENT_PRESETS`、`AMBIENT_PRESET_NAMES`、`PARTICLE_SHAPES`、`PARTICLE_SFX_MAP` を公開しています。

## エラー処理

| メッセージや状況 | 原因と対処 |
|---|---|
| `createParticleFx requires a container element` | コンテナがありません。先にページ上にあることを確認してください。 |
| `Unknown particle-fx preset: …` | `burst()` の名前が間違っています。 |
| `Unknown ambient preset: …` | `ambient()` の名前が間違っています。 |
| 何も表示されない | コンテナに幅と高さがないか、すでに `destroy()` を呼んでいます。この場合はエラーになりません。 |

## 制限とよくある質問

**噴き出してもほとんど動きません。**
`speed` は 1 秒あたりのピクセル数なので、`1.5` だとほぼその場に止まります。速くするには `400` 以上を指定してください。

**明るい背景だと見えにくいです。**
内蔵の色は薄めです。`colors` でもっと濃い色に変えてください。

**斬撃の向きはどう変えますか？**
`slash` は既定で右上を向いています。`angleDeg` で変えます。

**粒子が多すぎるとどうなりますか？**
上限を超えると、新しい粒子が一番早く消えそうな粒子と入れ替わります。

**`game-juice` と一緒に使うときの注意は？**
粒子も停止に合わせたい場合は、`autoLoop` を `false` にして、毎フレーム `fx.step(juice.step(ミリ秒))` を呼びます。
