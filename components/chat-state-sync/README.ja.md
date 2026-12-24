# チャット状態の同期

プレイヤーが巻き戻し、再生成、分岐、会話の切り替えをしたとき、カード内の数値もそれに合った状態に戻します。まず項目ごとに担当を決めます。体力やアイテムはプログラムが変え、気分や場所は AI の返信が決める、というように分けるので、互いに上書きしません。

データだけを扱い、画面はなく、AI も呼び出しません。

**使いどころ**：チャットで数値を記録し、巻き戻したら数値も戻したいカードに向いています。全画面ゲームですでに `official/game-core` を使ってセーブしている場合は必要ありません。できあいのキャラクターシートが欲しいときは `community/rpg-sheet-kit` を組み合わせてください。

![chat-state-sync で同期した数値：左が会話、右がプログラムと AI がそれぞれ担当する項目](media/cover.webp)

*chat-state-sync で同期した数値：左が会話、右がプログラムと AI がそれぞれ担当する項目*

## インストール

いまあるカードに加えるときは、まずコンポーネントを入れます。必要なほかのコンポーネントも一緒に入ります。

```sh
hearthroom component add community/chat-state-sync --dir my-game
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
hearthroom component add community/chat-state-sync --dir my-game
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
  const { createChatStateSync } = await use('chat-state-sync');
  const sync = createChatStateSync({
    sdk,
    schema: {
      hp: { owner: 'code', initial: 20, min: 0, max: 20 },
      mood: { owner: 'model', initial: '穏やか', aliases: ['気分'] },
    },
    onWarn: (info) => console.warn(info.code),
  });

  sdk.stage.open('content');
  const root = sdk.stage.el();
  root.innerHTML = '<p></p><button style="min-height:44px">ダメージ −4</button>';
  const [view, button] = root.children;

  const render = () => {
    const { hp, mood } = sync.getState();
    const { status } = sync.getMeta();
    view.textContent = `体力 ${hp} · 気分 ${mood} · ${status}`;
    button.disabled = status !== 'ready';
  };
  sync.onChange(render);
  button.onclick = () => sync.applyOps([{ op: 'add', path: 'hp', delta: -4 }]);

  await sync.start();
  render();
}
```

`sdk` はどのカードにも用意されるプラットフォームの窓口です。`use('名前')` は素材リストを見て、入っているコンポーネントを読み込みます。バージョン番号を書かないので、更新してもコードを直す必要はありません。AI の返信に次のブロックがあると、気分は変わりますが、体力は変わりません。体力はプログラムの担当だからです。

```
[status]
気分：嬉しい
hp: 1
[/status]
```

`my-game/definition.md` で、毎回の返信にこのブロックを付けるよう AI に指示してください。

**4. 素材リストを更新して、プレビューを開きます。**

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

ターミナルに表示された URL を開くと画面が見られます。Ctrl-C でプレビューを終了します。

**表示されるもの**：「体力」「気分」の値と `ready` が 1 行で表示されます。「ダメージ −4」を押すと体力が 16 になります。実際の会話で巻き戻すと、体力も一緒に戻ります。

## API

### `createChatStateSync(options)`

| オプション | 既定値 | 説明 |
|---|---|---|
| `sdk` | なし | 渡さないと、同期もセーブもしません。 |
| `schema` | 必須 | 項目ごとの設定です。下の表を参照してください。 |
| `onWarn(info)` | なし | 問題が起きたときに呼ばれます。`info.code` を確認してください。 |
| `adapter` | なし | キャラクターシートをつなぎます。`createRpgSheetAdapter()` で作ります。 |
| `opHandlers` | `{}` | 独自の操作です：`(draft, op) => { … }`。 |
| `statusBlock` | `'status'` | 返信内のブロック名です。`false` にすると読みません。 |
| `modelSourcePriority` | `'state-first'` | カード変数とブロックの両方に値があるとき、どちらを優先するかです。もう一方の指定は `'status-first'` です。 |
| `extractModelState(item, current)` | なし | 独自の方法で返信から数値を読み取ります。 |
| `saveKey` | `'chat_state_sync'` | セーブに使う名前です。 |
| `maxBytes` | `58000` | セーブの大きさの上限です。最大 65000 です。 |
| `keepRecent`、`milestoneEvery`、`maxMilestones` | `12`、`10`、`6` | 会話ごとに残す直近のチェックポイント数、それより古いものを何件おきに残すか、その最大数です。 |
| `debounceMs` | `300` | 変更してからセーブに書き込むまでの時間です。 |
| `pushCodeToState` | `true` | `syncToState` を付けた項目をカード変数に書き戻すかどうかです。 |

`schema` の各項目：

| プロパティ | 説明 |
|---|---|
| `owner` | 必須です。`'code'` はプログラムが変え、`'model'` は AI の返信が決めます。 |
| `initial` | 初期値です。 |
| `min`、`max` | 数値の範囲です。超えた値は自動で範囲内に収めます。 |
| `aliases` | 別の書き方です。例：`['気分']`。 |
| `private` | `getPublicState()` に含めません。 |
| `syncToState` | カード変数に書き戻し、AI にも見えるようにします。 |
| `validate(value)` | 独自の確認です。`true` を返したときだけ受け付けます。 |

| メンバー | 説明 |
|---|---|
| `await start()` | 同期を始めます。 |
| `getState()`、`getCodeState()`、`getModelState()`、`getPublicState()` | 現在の値を読みます。 |
| `applyOps(ops, options?)` | プログラムから数値を変えます。下を参照してください。 |
| `applyCodePatch(patch)` | いくつかの項目に新しい値を直接指定します。 |
| `ingestModelState(input)` | AI が出した値を一時的に反映します。次の同期で計算し直されます。 |
| `getMeta()` | 状態の情報です。`status` が `'ready'` になってから数値を変えてください。 |
| `onChange(fn)` | 値が変わったときに呼ばれます。`fn` は `{ state, meta, transition, … }` を受け取ります。解除用の関数を返します。 |
| `await syncNow()`、`checkpoint()`、`await flush()` | すぐに同期します。チェックポイントを残します。すぐにセーブへ書き込みます。 |
| `dispose()` | 停止します。事前のセーブはしません。 |

### 数値を変える

`applyOps` には操作の一覧を渡します。

| 操作 | 説明 |
|---|---|
| `{ op: 'set', path, value }` | 値を設定します。 |
| `{ op: 'add', path, delta }` | 増減します。 |
| `{ op: 'push', path, value, unique }`、`{ op: 'remove', path, value }` | リストに追加、リストから削除します。 |
| `{ op: 'merge', path, value }`、`{ op: 'delete', path }` | オブジェクトを統合、削除します。 |

既定では、1 件でも不適切な操作があると全体を反映しません。`{ atomic: false }` にすると、不適切なものだけを飛ばします。`idempotencyKey` を渡すと、同じ操作が二重に反映されません。戻り値は `{ ok, applied, rejected, state }` です。

### キャラクターシートをつなぐ

```js
const adapter = createRpgSheetAdapter(sheet, { field: 'sheet' });
const sync = createChatStateSync({
  sdk,
  adapter,
  schema: { sheet: { owner: 'code' } },
});
```

`sheet` は `rpg-sheet-kit` の `createRpgSheet()` で作ったものです。つなぐと、`applyOps` で `item.add` や `stat.adjust` などの操作も使えます。

そのほかのエクスポート：`defineOwnership`、`applyStateOps`、`readHistorySnapshot`、`createSnapshotStore`、`parseStatusBlock(text, blockName?)`、`extractVariablesData`、`unwrapMvuValue`、識別子を計算する小さな関数群。

## エラー処理

`schema` の書き方が間違っていると、作成した時点で `TypeError` が発生します。

| メッセージ | 原因と対処 |
|---|---|
| `Field "…" must declare owner as "code" or "model"` | 項目に `owner` がありません。 |
| `Invalid or forbidden schema field key: …` | `rules`、`truth`、`solution`、`preset` などの使えない名前です。別の名前にしてください。 |
| `Alias "…" collides across fields` | 2 つの項目が同じ別名を使っています。 |

操作が失敗してもエラーは投げられません。理由は `rejected[].reason` にあります：`undeclared`（その項目がない）、`owned_by_model`（AI が担当する項目）、`invalid_value`、`validation_failed`、`unknown_op`。

`onWarn` でよく見る `code`：

| `code` | 原因と対処 |
|---|---|
| `OWNERSHIP_VIOLATION` | AI がプログラム担当の項目を変えようとしたか、その逆です。変更は止めてあり、項目名は `info.violations` にあります。 |
| `SNAPSHOT_TOO_LARGE` | データが大きすぎてセーブできません。項目の内容を減らしてください。 |
| `HOST_DENIED` | プラットフォームがセーブを許可していません。プレイヤーがログインしていない場合などです。 |
| `HISTORY_INVALID`、`HISTORY_LIMIT` | 会話の記録をすべて読めなかったため、今回は同期していません。 |

## 制限とよくある質問

**ページを開いてすぐに数値を変えたら、元に戻りました。なぜですか？**
会話の記録をまだ読み終えていないためです。サンプルのボタンのように、`getMeta().status` が `'ready'` になるまで待ってください。

**かなり前まで巻き戻すと、数値が合いません。**
会話ごとに残るのは直近の 12 個のチェックポイントと、それより古いいくつかだけです。さらに前まで戻すと、より古いチェックポイントを使い、それもなければ初期値になります。正確さが必要なら `keepRecent` を増やしてください。ただしセーブは大きくなります。

**画面を閉じる前に何をすればよいですか？**
`await sync.flush()` を実行してから `dispose()` を呼ぶと、変えたばかりの数値が失われません。

**`min` と `max` はいつ効きますか？**
`set`、`add`、`applyCodePatch` で項目全体を変えるときと、AI が出した値に対してです。`push`、`merge`、項目の内側の値は確認しません。

**気分を「嬉しい、少し疲れた」と書いたら、違うものになりました。なぜですか？**
カンマや読点はリストの区切りとして扱われます。AI にひと言だけ書いてもらうか、`extractModelState` で自分で読み取ってください。
