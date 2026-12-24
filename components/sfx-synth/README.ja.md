# 効果音シンセ

効果音をプログラムで作るので、音声ファイルは要りません。クリックやコインから爆発まで 32 種類を内蔵しています。文章で説明することもでき、たとえば「wet slime hit by a wooden stick」（濡れたスライムを木の棒で叩く）と書くと、一番近い内蔵の効果音を選び、材質や形容詞に合わせて調整します。

作れるのは短い効果音だけです。BGM はなく、自分の音声ファイルも再生できません。

**使いどころ**：ボタン、打撃、得点などの短い効果音に使います。音楽、声、録音した音が必要な場合は、自分の音声ファイルを使ってください。

![sfx-synth で作った効果音の試聴ページ。ボタンごとに違う音が鳴ります](media/cover.webp)

*sfx-synth で作った効果音の試聴ページ。ボタンごとに違う音が鳴ります*

## インストール

いまあるカードに加えるときは、まずコンポーネントを入れます。必要なほかのコンポーネントも一緒に入ります。

```sh
hearthroom component add community/sfx-synth --dir my-game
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
hearthroom component add community/sfx-synth --dir my-game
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
  const { createSfxSynth, describe } = await use('sfx-synth');
  const sfx = createSfxSynth();

  const sounds = {
    'コイン': 'coin',
    'ドアを開ける': 'door',
    'スライムを叩く': describe('wet slime hit by a wooden stick'),
  };

  sdk.stage.open('full');
  for (const [label, sound] of Object.entries(sounds)) {
    const button = document.createElement('button');
    button.textContent = label;
    button.style.cssText = 'min-height:44px;margin:8px';
    button.onclick = async () => {
      await sfx.unlock();
      sfx.play(sound);
    };
    sdk.stage.el().append(button);
  }
}
```

`sdk` はどのカードにも用意されるプラットフォームの窓口です。`use('名前')` は素材リストを見て、入っているコンポーネントを読み込みます。バージョン番号を書かないので、更新してもコードを直す必要はありません。ブラウザーの決まりで、プレイヤーが画面を操作するまで音は出せません。そのためクリックの中で `await sfx.unlock()` を実行してから再生します。

**4. 素材リストを更新して、プレビューを開きます。**

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

ターミナルに表示された URL を開くと画面が見られます。Ctrl-C でプレビューを終了します。

**表示されるもの**：3 つのボタンがあり、押すとそれぞれ違う効果音が鳴ります。3 つ目の音は文章の説明から作っています。

## API

### `createSfxSynth(options)`

オプションはすべて省略できます。

| オプション | 既定 | 説明 |
|---|---|---|
| `volume` | `0.8` | 音量です。0〜1。 |
| `muted` | `false` | 最初から消音にするかどうかです。 |
| `maxVoices` | `8` | 同時に鳴らせる音の数です。1〜32。超えると一番古い音がフェードアウトします。 |
| `audioContext`、`destination` | 自動で作成 | 自分の音声システムにつなぐ場合だけ使います。`audioContext` だけを渡してもかまいません。`destination` を渡すときは、それが属する `audioContext` も一緒に渡します。 |

| メンバー | 説明 |
|---|---|
| `await unlock()` | ブラウザーで音を出せるようにします。プレイヤーがクリックしたときに呼びます。 |
| `play(sound, { volume, pitch, pan, vary, cooldownMs })` | 再生します。`sound` は名前か音色です。`pitch` は音の高さの倍率、`pan` は左右の位置（-1〜1）、`vary` は毎回少し変化させる量（0〜0.3）、`cooldownMs` は同じ音が続けて重なるのを防ぎます。 |
| `define(name, sound)` | 自分の音色を登録し、後から名前で再生します。 |
| `setVolume(value)`、`setMuted(on)` | 音量の調整と消音です。 |
| `volume`、`muted`、`activeVoices` | 今の音量、消音かどうか、再生中の数です。 |
| `destroy()` | 使用を終了します。 |

### 音色を作る

次の 3 つの関数は音色を返します。`play()` か `define()` に渡します。

| 関数 | 説明 |
|---|---|
| `describe(text, seed?)` | 文章で説明して作ります。中国語と英語に対応しています。同じ文章なら毎回同じ結果で、`seed` を足すと別の変化になります。 |
| `preset(name, seed?)` | 内蔵の音色を取り出します。`seed` を足すと少し変化します。 |
| `mutate(sound, amount?, seed?)` | 音色を微調整します。`amount` は 0〜1、既定は 0.15 です。 |

### 内蔵の効果音

名前は `PRESET_NAMES` からも取得できます。

| 種類 | 名前 |
|---|---|
| 操作画面 | `click`、`hover`、`confirm`、`cancel`、`error`、`alert`、`typewriter` |
| 戦闘 | `hit`、`crit`、`hurt`、`slash`、`laser`、`explosion`、`shield`、`whoosh` |
| 報酬と結末 | `coin`、`pickup`、`powerup`、`heal`、`unlock`、`levelUp`、`victory`、`gameover` |
| 動作と物 | `jump`、`step`、`splash`、`magic`、`door`、`cardFlip`、`diceRoll`、`stamp`、`gavel` |

## エラー処理

| メッセージや状況 | 原因と対処 |
|---|---|
| `Unknown sound: …`、`Unknown preset: …` | 名前が間違っているか、`define()` で登録していません。 |
| `Invalid sound target` | `play()` に名前でも音色でもないものを渡しています。 |
| `Bad name`、`Bad patch`、`Bad layer` | `define()` の名前が空か、音色の形式が違います。 |
| 音が出ない | `unlock()` していない、消音している、音量が 0、ブラウザーが対応していない、のいずれかです。この場合はエラーになりません。 |

## 制限とよくある質問

**最初に押したときに音が出ません。**
`unlock()` には少し時間がかかります。`await` してから `play()` を呼んでください。

**`describe` は AI を呼び出しますか？**
呼び出しません。プレイヤーの端末でキーワードを照合するので、ポイントは使いません。どのキーワードにも当てはまらない場合も音は出ますが、説明とは関係のない音になります。

**再生中の音は止められますか？**
1 つだけを止めることはできません。`setMuted(true)` で全部を消音できます。どの音も短いので、自然に終わります。

**ゲームの出来事とはどうつなぎますか？**
`game-core` を使う場合は、`game.on('state:change', …)` の中で出来事の名前に応じて `play()` を呼びます。画面の効果も一緒に出したい場合は、`community/game-juice` に渡します。
