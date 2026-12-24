# AI の待ち時間画面

AI の返信を待つ間、指定した場所に待機パネルを表示します。今何をしているか、何秒待ったか、順番に切り替わる短い文、タップして遊べる小さなボタンが並びます。返信に失敗すると、再試行やモデル変更など、プラットフォームが用意するボタンに切り替わります。

メッセージの送信も自動の再試行もしません。短い文と小さなボタンの内容は自分で用意します。

**使いどころ**：プレイヤーが AI の返信を待つ、全画面のカードに向いています。`official/game-core` で AI のターンを進めていて、状態を 1 行出せば足りる場合は `community/game-turn-ux` を使ってください。通常のチャット画面にはプラットフォームの待機表示があるので不要です。

![秒数、短い文、小さなボタンがある、wait-stage で表示した待機画面](media/cover.webp)

*秒数、短い文、小さなボタンがある、wait-stage で表示した待機画面*

## インストール

いまあるカードに加えるときは、まずコンポーネントを入れます。必要なほかのコンポーネントも一緒に入ります。

```sh
hearthroom component add community/wait-stage --dir my-game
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
hearthroom component add community/wait-stage --dir my-game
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
  const { createWaitStage } = await use('wait-stage');
  const waitStage = createWaitStage({
    sdk,
    banters: ['暖炉の火がぱちぱちと音を立てています。', '遠くから鐘の音が聞こえます。'],
    interactions: [{ id: 'tea', label: 'お茶を一杯いれる', reply: 'お茶の香りがゆっくり広がります。' }],
  });

  sdk.stage.open('content');
  const root = sdk.stage.el();
  waitStage.mount(root);

  const button = document.createElement('button');
  button.textContent = '8 秒の待ち時間を試す';
  button.style.minHeight = '44px';
  button.onclick = () => {
    waitStage.start('thinking');
    setTimeout(() => waitStage.stop(), 8000);
  };
  root.append(button);
}
```

`sdk` はどのカードにも用意されるプラットフォームの窓口です。`use('名前')` は素材リストを見て、入っているコンポーネントを読み込みます。バージョン番号を書かないので、更新してもコードを直す必要はありません。実際のカードでは、`sdk` を渡せば AI が返信を始めると自動で現れ、終わると閉じます。`start()` や `stop()` を自分で呼ぶ必要はありません。

**4. 素材リストを更新して、プレビューを開きます。**

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

ターミナルに表示された URL を開くと画面が見られます。Ctrl-C でプレビューを終了します。

**表示されるもの**：ボタンが 1 つ表示されます。押すと上に「AI が思考中」が現れ、3 秒後から秒数が表示されます。「お茶を一杯いれる」を押すと返事が一言表示され、8 秒後に閉じます。

## API

### `createWaitStage(options)`

オプションはすべて省略できます。

| オプション | 初期値 | 説明 |
|---|---|---|
| `sdk` | なし | AI の開始と終了を知るために使います。`sdk` も `game` も渡さない場合は、`start()` と `stop()` を手動で呼ぶしかありません。 |
| `game` | なし | `game-core` のゲームです。その AI のターンに合わせて表示します。 |
| `recovery` | `'auto'` | 失敗時にプラットフォームのボタンを出すかどうかです。`'auto'` では、`game` を渡すと表示しません。 |
| `banters` | `[]` | 順番に表示する短い文です。`{ default, preparing, summarizing, thinking, writing }` のように段階ごとに分けることもでき、その段階の指定があればそれだけを使います。 |
| `interactions` | `[]` | 小さなボタン：`{ id, label, reply, onTap }`。`reply` はタップ後の返事で、文字列か関数を指定します。 |
| `elapsedThresholdSec` | `3` | 何秒待ったら秒数を表示するかです。 |
| `rotateMs` | `3800` | 短い文を切り替える間隔です。 |
| `locale`、`copy` | プレイヤーの言語 | 画面の言語と文言です。 |
| `onStateChange(state)`、`onInteraction(item, ctx)` | なし | 状態が変わったとき、プレイヤーが小さなボタンを押したときに呼ばれます。 |

| メンバー | 説明 |
|---|---|
| `mount(container, { mode, renderSlot })` | 待機パネルを描き、取り外し用の関数を返します。`mode` は `'card'`（縦並び）、`'bar'`（横並び）、`'overlay'`（縦並びと影）です。`renderSlot(element, state)` で独自の内容を入れられ、待っている間は 1 秒ごとに呼ばれます。 |
| `start(phase, options?)`、`stop()` | 手動での表示と、閉じる操作です。段階は `preparing`、`summarizing`、`thinking`、`writing` です。 |
| `setPhase(phase)`、`setPreview(text, ms)` | 段階の変更と、一言の短時間表示です。 |
| `setOutcome(outcome)`、`dismissOutcome()` | 失敗画面の表示と、閉じる操作です。 |
| `nextBanter()`、`triggerInteraction(id)` | 次の文への切り替えと、小さなボタンの作動です。 |
| `await act(action)` | 失敗画面の操作を実行します。プレイヤーのクリック時に呼び出してください。 |
| `getState()`、`dispose()` | 現在の状態の取得と、停止です。 |

`createWaitStageCore(options)` は画面のない版です。

## エラー処理

`act()` はエラーを投げません。失敗すると `{ ok: false, code }` を返します。プラットフォームから返された失敗は画面にも表示されますが、`RECOVERY_DISABLED` と `INVALID_ARGS` は戻り値で返るだけです。

| `code` | 原因と対処 |
|---|---|
| `BUSY` | 前の操作がまだ終わっていません。 |
| `NOT_SUPPORTED` | プラットフォームがこの操作を用意していません。 |
| `RATE_LIMITED` | 押しすぎです。少し待ってからもう一度お試しください。 |
| `RECOVERY_DISABLED` | `game` を渡したか、`recovery` をオフにしています。プラットフォームのボタンが必要なら `recovery: true` にします。 |
| `INVALID_ARGS` | 操作が指定されていないか、コンポーネントがすでに停止しています。 |

`mount()` に存在しない要素を渡すと `TypeError` が発生します。`renderSlot` や `onTap` の中のエラーは、そのまま外へ投げられます。

## 制限とよくある質問

**マウントしても何も表示されないのはなぜですか？**
待つものがないときは非表示です。AI が返信を始めると現れます。

**待機パネルが閉じないのはなぜですか？**
手動で `start()` した場合は、自分で `stop()` する必要があります。メッセージを送るときは `try { … } finally { waitStage.stop() }` と書けば、送信が止められた場合も閉じます。失敗画面は `dismissOutcome()` で閉じます。

**`'overlay'` が画面を覆わないのはなぜですか？**
影と重なり順が加わるだけです。ページ全体を覆うには、外側のコンテナに `position: fixed` を指定してください。

**`renderSlot` の内容がどんどん増えるのはなぜですか？**
1 秒ごとに呼ばれます。要素を追加し続けず、内容を上書きしてください。

**画面を離れるときは何をしますか？**
`mount` が返した関数を呼び、続けて `dispose()` を呼びます。
