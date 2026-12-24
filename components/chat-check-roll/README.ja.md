# ダイス判定

ダイスを振るカードです。プレイヤーがボタンを押すと、キャラクターの能力値と難易度からプログラムが成否を決め、結果を会話に送って、AI にその続きを書いてもらいます。結果はプログラムが計算するので、AI は変えられません。

d20・2d6・d100 の 3 種類のルールに対応し、自分で用意した表から 1 件を引くこともできます。難易度は、初期設定ではプレイヤーにも AI にも見えません。

**使いどころ**：TRPG や冒険もののカードで、成否を能力と運で決める場面に向いています。乱数が一つほしいだけなら、`community/game-rng-kit` で足ります。

![鍵開け判定に成功したカード](media/cover.webp)

*鍵開け判定に成功したカード*

## インストール

いまあるカードに加えるときは、まずコンポーネントを入れます。必要なほかのコンポーネントも一緒に入ります。

```sh
hearthroom component add community/chat-check-roll --dir my-game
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
hearthroom component add community/chat-check-roll --dir my-game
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
  const { createCheckRoller } = await use('chat-check-roll');

  sdk.stage.open('content');
  const root = sdk.stage.el();
  root.innerHTML = '<div></div><p></p>';
  const [box, door] = root.children;

  const roller = createCheckRoller({ seed: 'lock-2', sdk });
  roller.mount(box, {
    label: '鍵開け',
    system: 'd20',
    stat: 3,
    statLabel: '器用さ',
    modifiers: [{ label: 'さびた道具', value: -1 }],
    dc: 12,
    triggers: {
      success: { effect: '音もなく鍵が開いた', stateDelta: { doorOpen: true } },
      failure: { effect: '鍵が引っかかった' },
    },
  }, {
    onRoll: ({ internal }) => {
      door.textContent = internal.stateDelta?.doorOpen ? '扉：開いている' : '扉：閉まっている';
    },
  });

  sdk.on('dispose', () => roller.destroy());
}
```

`sdk` はどのカードにも用意されるプラットフォームの窓口です。`use('名前')` は素材リストを見て、入っているコンポーネントを読み込みます。バージョン番号を書かないので、更新してもコードを直す必要はありません。

**4. 素材リストを更新して、プレビューを開きます。**

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

ターミナルに表示された URL を開くと画面が見られます。Ctrl-C でプレビューを終了します。

**表示されるもの**：「鍵開け」の判定カードが表示され、器用さ +3、さびた道具 −1 と書かれています。「ダイスを振る」を押すと 13 が出て成功し、下の表示が「扉：開いている」に変わります。続けて「判定結果を送信」を押すと、次の文がプレイヤーの発言として送られ、AI が続きを書きます。

> 【判定結果】鍵開け（成功、僅差；音もなく鍵が開いた）

手元のプレビューでは実際には送られず、チャットの入力欄も表示されません。非公開カードにプッシュすると確認できます。サンプルはシードを固定しているので、毎回同じ結果になります。

## API

### `createCheckRoller(options)`

| オプション | 既定値 | 説明 |
|---|---|---|
| `seed` | 固定の文字列 | 乱数のシードです。指定しないと、ページを開くたびに同じ結果になります。公開するカードでは、会話ごとに違う値を指定してください。 |
| `rng` | なし | 自前の乱数の元で、`next()` と `int(max)` が必要です。指定すると `seed` は使いません。 |
| `sdk` | なし | プラットフォームの窓口です。結果の送信や入力欄への書き込みには必要です。 |
| `locale`、`copy` | プレイヤーの言語 | 画面の言語と、差し替える文言です。 |
| `maxHistory` | `50` | 残すダイス履歴の件数です。 |

| メンバー | 説明 |
|---|---|
| `roll(check)` | カードを表示せず、結果だけを計算します。 |
| `mount(element, check, options)` | 要素の中に判定カードを置きます。 |
| `formatPrompt(result)` | AI に送る文を作ります。 |
| `history()` | ダイス履歴で、新しいものが最後です。 |
| `destroy()` | すべてのカードを取り除きます。 |

### 判定の内容

| フィールド | 説明 |
|---|---|
| `label` | 必須。判定の名前です。 |
| `system` | `d20`（既定）、`2d6`、`d100`、`opposed`。`opposed` は相手と出目を比べます。`table` を指定すると、代わりに出目の合計に対応する行を表から取ります。 |
| `stat`、`statLabel`、`modifiers` | 能力値、その名前、最大 16 個の修正値 `{ label, value }` です。 |
| `dc` | 難易度です。`d20` はこの値以上で成功です。`d100` ではこれが技能値で、この値以下で成功です。`2d6` では完全成功の基準で、既定は 10 です。 |
| `opponentStat`、`opponentModifiers`、`opponentExpr` | `opposed` で使う相手の能力値、修正値、ダイスです。既定では `1d20` を振ります。 |
| `stance` | `normal`、`advantage`（有利）、`disadvantage`（不利）。 |
| `partialMargin`、`partialAt` | どこまで足りなくても部分成功にするか。`2d6` の部分成功の基準で、既定は 7 です。 |
| `critSuccessOn`、`critFailureOn` | 大成功・大失敗になる出目を変えます。`null` で無効になります。 |
| `triggers` | 結果ごとの `{ effect, stateDelta }` です。`effect` はプレイヤーと AI に見せる一文、`stateDelta` はプログラム専用です。 |
| `firewall` | 既定は `true` で、難易度を表示しません。`false` にすると難易度も表示し、送信します。 |

`triggers` には `critSuccess`、`success`、`partial`、`failure`、`critFailure` を指定できます。

### カードのオプション

| オプション | 説明 |
|---|---|
| `onRoll(result)` | 振り終えたときに呼ばれます。`result.internal` には難易度と `stateDelta` があります。画面には表示しないでください。 |
| `onSend(prompt)`、`onFill(prompt)` | 送信したあと、入力欄に入れたあとに呼ばれます。 |
| `fillInput` | `true` にすると「入力欄に入れる」ボタンが増え、プレイヤーは直してから送れます。 |
| `allowReroll` | `true` にすると振り直せます。 |
| `rollDurationMs`、`reducedMotion` | ダイスのアニメーションの長さ（既定は 520 ミリ秒）と、アニメーションを止めるかどうかです。 |

ほかに `resolveCheck`、`mountCheckCard`、`formatCheckPrompt`、`createSeededRng` もエクスポートしています。履歴が必要ない場合は、単独で使えます。

## エラー処理

設定が正しくないと `TypeError` か `RangeError` が発生します。メッセージは `chat-check-roll:` で始まります。

| メッセージ | 原因と対処 |
|---|---|
| `check spec requires a non-empty label` | `label` を指定していません。 |
| `unsupported system …`、`unsupported stance …` | ルール名か、有利・不利の名前が間違っています。 |
| `opposed table must be a non-empty array …` | `table` が空です。表を使わない場合は、この項目を書かないでください。 |
| `partialAt cannot exceed dc/fullAt` | 部分成功の基準が完全成功より高くなっています。 |
| `resolveCheck requires options.rng (preferred) or options.seed` | `resolveCheck` か `mountCheckCard` を単独で使うときに、乱数の元を指定していません。 |

## 制限とよくある質問

**再読み込みするたびに同じ結果になるのはなぜですか？**
シードが変わっていないためです。公開するカードの `seed` には、会話やターンの番号など、変化する値を入れてください。

**AI は難易度を知ることができますか？**
初期設定では知りません。送るのは成否、差の大きさ、`effect` だけです。`effect` はそのまま送るので、起きなかったことは書かないでください。たとえば「罠は作動しなかった」と書くと、そこに罠があるとプレイヤーに分かります。

**結果でゲームの状態は自動的に変わりますか？**
変わりません。`onRoll` で `result.internal.stateDelta` を読み、どう変えるかはプログラムで決めます。

**結果は保存されますか？**
保存されません。再読み込みすると、カードも `history()` も空になります。残したい場合は、`game-core` の状態に入れるなど、自分で保存してください。
