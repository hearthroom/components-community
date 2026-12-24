# 対戦前の席決め

対戦前の席の一覧です。プレイヤーがどの席に座るか、AI を何人入れるか、AI ごとのモデルとスタイルを決められます。全部の席を AI にして、そばで観戦することもできます。

席を並べるだけで、ゲームの開始も AI の呼び出しも行いません。席とスタイルは保存されず、開き直すと初期状態に戻ります。モデルの選択はプラットフォームが覚えています。

**使いどころ**：何人もの AI と一緒に遊ぶボードゲーム、カードゲーム、推理ゲームに向いています。AI の対戦相手が 1 人だけの場合や、プレイヤーがモデルを選ぶ必要がない場合は不要です。

![AI ごとにモデルとスタイルを選べる、ai-player-roster で表示した対戦前の席](media/cover.webp)

*AI ごとにモデルとスタイルを選べる、ai-player-roster で表示した対戦前の席*

## インストール

いまあるカードに加えるときは、まずコンポーネントを入れます。必要なほかのコンポーネントも一緒に入ります。

```sh
hearthroom component add community/ai-player-roster --dir my-game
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
hearthroom component add community/ai-player-roster --dir my-game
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

**AI ごとに 1 つずつ、ファイルを 2 つ追加します。** `my-game/contexts/bot-2.json`：

```json
{ "id": "bot-2", "name": "AI 2", "preset": "contexts/starter.preset.json", "history": "none" }
```

`my-game/contexts/bot-3.json` も同じように書き、`2` をすべて `3` に変えます。`starter.preset.json` はカードを作った時点で用意されているファイルです。本番のカードでは AI ごとに専用の設定を書いてください。`community/context-kit` で生成できます。

**3. `my-game/assets/game/main.mjs` を作り、次のコードを貼り付けます。**

```js
export async function start({ sdk, use }) {
  const { createRoster } = await use('ai-player-roster');

  sdk.stage.open('full');
  const root = sdk.stage.el();
  root.innerHTML = '<div></div><button style="min-height:44px">開始</button><p></p>';
  const [lobby, begin, note] = root.children;

  let bots = '';
  const roster = createRoster({
    sdk,
    minPlayers: 2,
    maxPlayers: 3,
    slots: [
      { seatId: 's1' },
      { seatId: 's2', contextId: 'bot-2' },
      { seatId: 's3', contextId: 'bot-3' },
    ],
    personas: [{ id: 'bold', label: '大胆' }, { id: 'calm', label: '冷静' }],
    onChange: (state) => {
      begin.disabled = state.seats.filter((seat) => seat.kind !== 'empty').length < 2;
      // AI の席の顔ぶれが変わったときだけモデルを読み直し、無限ループを防ぐ
      const now = state.seats.filter((seat) => seat.kind === 'bot').map((seat) => seat.seatId).join();
      if (now !== bots) {
        bots = now;
        queueMicrotask(() => roster.syncFromHost());
      }
    },
  });

  await roster.mount(lobby);
  begin.onclick = () => {
    note.textContent = roster.getState().seats.map((seat) => `${seat.seatId}: ${seat.kind}`).join(' / ');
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

**表示されるもの**：「あなた」と「AI 1」の 2 席です。「AI プレイヤーを追加」で 3 席目を足し、AI のスタイルとモデルを変えられます。「開始」を押すと、下に現在の席の割り当てが表示されます。

## API

### `createRoster(config)`

| オプション | 初期値 | 説明 |
|---|---|---|
| `slots` | 必須 | 席の一覧：`{ seatId, contextId, allowHuman }`。AI を置けるのは `contextId` がある席だけです。プレイヤーは最初の席に座ります。場所を変えるには、その席を `allowHuman: true`、最初の席を `false` にします。人間は最大 1 人です。 |
| `minPlayers`、`maxPlayers` | 必須 | 人数の下限と上限です。 |
| `personas` | 必須 | スタイル：`{ id, label, hint, promptVars }`。空の配列でもかまいません。 |
| `sdk` | なし | モデルの取得と変更に使います。 |
| `defaultActiveBots` | `1` | 最初にいる AI の人数です。 |
| `allowSpectate` | `true` | 観戦の切り替えを表示するかどうかです。 |
| `requiresTools` | `false` | AI がカードのツールを使う必要があるゲームでは `true` にします。対応していないモデルは選べなくなります。コンポーネント自身のメニューでのみ有効です。 |
| `locale`、`copy` | プレイヤーの言語 | 画面の言語と文言です。 |
| `onChange(state)` | なし | 席が変わると呼ばれます。作成時にも、AI が 1 人席に着くたびに 1 回呼ばれます。 |

席と画面：

| メンバー | 説明 |
|---|---|
| `await mount(element)` | 席の一覧を描きます。要素の中身はいったん消去されます。 |
| `getState()` | `{ spectating, seats }`。各席には `seatId`、`kind`（`human`、`bot`、`empty`）、`name`、`modelName`、`personaId` などがあります。 |
| `addBot(seatId?)`、`removeBot(seatId)` | AI を追加または削除します。成功すると `true` を返します。 |
| `setSpectating(on)`、`setSeatPersona(seatId, personaId)` | 観戦の切り替えと、スタイルの変更です。 |
| `seatVars(seatId)` | この AI のスタイル情報です。AI を呼び出すときに一緒に渡します。 |
| `markSeatError(seatId, code)` | 席に「このモデルではこの手番を進められません」と表示します。`null` を渡すと消えます。 |
| `unmount()` | 画面を片付けて停止します。以後は使えません。 |

モデル（すべて `await` が必要です）：

| メンバー | 説明 |
|---|---|
| `syncFromHost()` | 各 AI の現在のモデルを読み直します。 |
| `pickModel(seatId)` | モデルのメニューを開き、プレイヤーが選び終えてから戻ります。プレイヤーのクリック時に呼び出してください。 |
| `setSeatModel(seatId, modelId)`、`listModels(seatId)` | モデルの直接指定と、使えるモデルの一覧取得です。`null` はメインの会話に連動します。 |
| `randomizeSeatModels()`、`clearSeatModels()` | 全員のランダム設定と、全員を連動に戻す操作です。 |

`createRosterCore(config)` は画面のない版です。ほかに `groupModels`、`rosterView`、`modelMenuView`、`rosterLocale`、`rosterCopy`、`ROSTER_TEXT` もエクスポートしていますが、席の表を自分で描くときにだけ使います。

## エラー処理

設定が正しくないと、すぐに `TypeError` が発生します。メッセージは `ai-player-roster:` で始まります：

| メッセージ | 原因と対処 |
|---|---|
| `slots must list at least one seat`、`slot N needs a unique seatId` | 席がないか、ID が重複しているか、ID に英字、数字、`_`、`-` 以外の文字を使っています。 |
| `need 1 <= minPlayers <= maxPlayers <= number of slots` | 人数の範囲が正しくありません。 |
| `personas need id and label` | スタイルに ID か名前がありません。 |
| `mount needs an element` | 渡した要素が存在しません。 |

席の追加と削除は、失敗すると `false` を返します。モデルに関する操作はエラーを投げず、`{ ok: false, error }` を返します：

| `error` | 原因と対処 |
|---|---|
| `INVALID_ARGS` | その席が AI ではないか、`contextId` がないか、すでに `unmount()` しています。 |
| `NOT_SUPPORTED` | プラットフォームが AI ごとのモデル変更に対応していません。 |
| `NO_MODELS` | 使えるモデルがありません。 |
| `MODEL_UNSUPPORTED` | このモデルは使えません。席にお知らせが表示されます。 |

`pickModel()` が `cancelled: true` を返すのは、プレイヤーがメニューを閉じた場合です。

## 制限とよくある質問

**AI のモデルがずっと「読み込み中」のままなのはなぜですか？**
`syncFromHost()` を呼び出してください。新しい AI を追加した後も、もう一度呼び出す必要があります。サンプルの書き方なら自動で処理されます。`onChange` のたびに呼ぶと無限ループになります。

**ゲーム開始後もモデルを変えられますか？**
変えられます。ただし、先に `unmount()` しないでください。席の一覧を隠しておき、後で `pickModel(seatId)` を呼び出します。

**AI を 1 人外すと、ほかの AI の名前が変わりました。**
名前は順番に番号が振られます。どの AI かを覚えておくには `seatId` を使ってください。

**観戦にすると席はどうなりますか？**
プレイヤーの席は AI に変わり、`contextId` がなければ空席になります。そのうえで AI が 2 人以上になるまで追加され、`minPlayers` のほうが多い場合はその人数まで追加されます。観戦をオフにしても、追加された AI は残ります。
