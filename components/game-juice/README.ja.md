# ヒット演出

打撃、アイテム入手、クリアの手応えを強くします。画面の揺れ、命中の瞬間の一時停止、光、浮かぶ数字、ボタンの弾みです。`crit` のように名前を指定すると、ひとそろいの効果をまとめて再生します。

音は鳴らさず、粒子も描きません。一緒に出すには、`community/sfx-synth` と `community/particle-fx` を渡してください。

**使いどころ**：打撃、得点、レベルアップがあるゲームに向いています。Web ページ、Phaser、Three.js で使えます。文章だけのカードには必要ありません。

![game-juice で再生したクリティカルの効果。光と浮かぶ数字と拡大](media/cover.webp)

*game-juice で再生したクリティカルの効果。光と浮かぶ数字と拡大*

## インストール

いまあるカードに加えるときは、まずコンポーネントを入れます。必要なほかのコンポーネントも一緒に入ります。

```sh
hearthroom component add community/game-juice --dir my-game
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
hearthroom component add community/game-juice --dir my-game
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
  const { createJuice } = await use('game-juice');

  sdk.stage.open('full');
  const root = sdk.stage.el();
  root.innerHTML = '<div style="height:60vh;display:grid;place-items:center;background:#1d2438">'
    + '<button style="width:160px;height:160px;border-radius:24px;font-size:24px">叩く</button></div>';
  const field = root.firstChild;
  const target = field.firstChild;

  const juice = createJuice({ container: field, shakeTarget: field, autoLoop: true });
  target.onclick = () => juice.cue('crit', {
    text: '-42',
    x: field.clientWidth / 2,
    y: field.clientHeight / 2 - 100,
    flashTarget: target,
    punchTarget: target,
  });
}
```

`sdk` はどのカードにも用意されるプラットフォームの窓口です。`use('名前')` は素材リストを見て、入っているコンポーネントを読み込みます。バージョン番号を書かないので、更新してもコードを直す必要はありません。`autoLoop: true` にすると、アニメーションを自分で動かします。すでにゲームループがある場合はこれを外し、毎フレーム `juice.step(ミリ秒)` を呼びます。

**4. 素材リストを更新して、プレビューを開きます。**

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

ターミナルに表示された URL を開くと画面が見られます。Ctrl-C でプレビューを終了します。

**表示されるもの**：暗い領域の中央に大きなボタンがあります。押すと画面が揺れ、ボタンが光って大きくなり、上に「-42」が浮かびます。

## API

### `createJuice(options)`

オプションはすべて省略できます。

| オプション | 既定 | 説明 |
|---|---|---|
| `container` | なし | 浮かぶ文字をこの要素の中に出します。幅と高さが必要です。指定しないと文字は出ません。 |
| `shakeTarget` | なし | 揺らす要素です。 |
| `autoLoop` | `false` | アニメーションを自分で動かします。`false` の場合は毎フレーム `step()` を呼ばないと、効果が画面に止まったままになります。 |
| `sfx`、`particles` | なし | `sfx-synth` と `particle-fx` で作ったオブジェクトです。 |
| `reducedMotion` | `'auto'` | プレイヤーが動きを減らす設定にしていると、揺れと停止はなくなり、ほかの効果は控えめになります。 |
| `maxShakePx`、`maxShakeDeg`、`shakeDecay` | `14`、`2.5`、`2.6` | 揺れの最大の距離と角度、収まる速さです。 |
| `maxHitstopMs`、`maxFloatingTexts` | `250`、`40` | 停止の最長時間と、同時に出せる浮かぶ文字の数です。 |
| `onCue(cue)` | なし | 再生のたびに `{ preset, sfx, particle, … }` を受け取ります。 |

| メンバー | 説明 |
|---|---|
| `cue(name, options?)` | ひとそろいの効果を再生します。下を見てください。 |
| `impact(options)` | 項目ごとの強さを自分で指定します。 |
| `shake(強さ)`、`hitstop(ミリ秒)`、`setTimeScale(倍率, ミリ秒?)` | 揺れ（0〜1）、停止、スローや早送りです。 |
| `flash(要素, { color, durationMs, opacity })`、`punch(要素, { scale, durationMs })` | 光らせる、弾ませる効果です。関数を渡して、ゲームの物体に自分で反映することもできます。 |
| `floatingText({ text, x, y, preset })` | 浮かぶ文字です。見た目は `damage`、`crit`、`heal`、`coin`、`combo`、`info` があります。 |
| `tween({ from, to, durationMs, ease, onUpdate, onDone })` | 数値を少しずつ変化させます。 |
| `step(ミリ秒)` | 1 フレーム進め、画面のアニメーションを進める時間を返します。停止中は 0 です。 |
| `shakeOffset()`、`applyShake(要素?)` | 今の揺れのずれを取得する、要素に反映する操作です。 |
| `setSfx`、`setParticles`、`setReducedMotion`、`clear()`、`destroy()` | 設定の変更、効果の消去、取り外しです。 |

### `cue()` に必要なもの

| 出したい効果 | 渡すもの |
|---|---|
| 揺れ | 作成時の `shakeTarget` |
| 光 | `flashTarget` |
| 拡大 | `punchTarget` |
| 浮かぶ文字 | `text`、`x`、`y` と、作成時の `container` |
| 粒子 | `x`、`y` と、作成時の `particles` |
| 効果音 | 作成時の `sfx` |

内蔵の名前：`hit`、`crit`、`hurt`、`slash`、`explode`、`pickup`、`comboUp`、`powerup`、`heal`、`levelUp`、`victory`、`gameover`、`stamp`、`click`、`reject`。このうち `heal` と `click` は揺れません。

ほかに `JUICE_PRESETS`、`JUICE_PRESET_NAMES`、`FLOATING_TEXT_PRESETS`、`EASINGS`、`JUICE_CSS_VARS` を公開しています。

## エラー処理

| 状況 | 原因と対処 |
|---|---|
| `Unknown game-juice preset: …` | `cue()` の名前が間違っています。使える名前は `JUICE_PRESET_NAMES` にあります。 |
| 文字が止まったまま、ボタンが大きいまま | `autoLoop` がオフで、毎フレームの `step()` も呼んでいません。 |
| ある効果だけ出ない | 上の表のものが足りません。この場合はエラーになりません。 |

## 制限とよくある質問

**命中した瞬間に画面を静止させたいです。**
`step()` が返す時間で画面のアニメーションを進めてください。停止中は 0 を返すので、画面が止まります。ゲームのルールにはこの時間を使わないでください。使うと `game-core` のリプレイ結果が変わります。

**もっと長く止められますか？**
1 回は最大 250 ミリ秒、どの 1 秒間でも合計は約 360 ミリ秒です。これより長いと、固まったように見えます。

**Phaser や Three.js ではどう使いますか？**
`flash` と `punch` には関数を渡せます。受け取った値を物体に反映してください。揺れは `shakeOffset()` で取得し、カメラの位置に足します。

**終了するときは何をしますか？**
`destroy()` を呼びます。渡した `sfx` と `particles` は別に後片付けしてください。
