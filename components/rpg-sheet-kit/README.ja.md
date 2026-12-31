# 持ち物・関係・クエスト

テキストアドベンチャーのカードに、能力値、持ち物と装備、人間関係、任務、カウントダウンをまとめたキャラクターパネルを追加します。プレイヤーが道具のボタンを押すと対応する行動の文がチャットの入力欄に入り、送るかどうかはプレイヤーが決めます。

道具を拾う、好感度が上がるといった AI が提案する変更を確かめて、妥当なものだけをパネルに記録することもできます。それ自体はセーブしません。再読み込みすると、AI による変更は会話から計算し直せますが（「AI にパネルを更新させる」を参照）、それ以外は最初の値に戻ります。保存する方法はよくある質問を見てください。

**使いどころ**：道具、能力値、好感度、任務を記録するテキストアドベンチャーや TRPG 風のカードに向いています。巻き戻しや分岐に合わせてパネルも変えたいときは `community/chat-state-sync` と組み合わせてください。記録するデータがないカードには必要ありません。

![rpg-sheet-kit で表示した、能力値・持ち物・関係・任務のあるキャラクターパネル](media/cover.webp)

*rpg-sheet-kit で表示した、能力値・持ち物・関係・任務のあるキャラクターパネル*

## インストール

いまあるカードに加えるときは、まずコンポーネントを入れます。必要なほかのコンポーネントも一緒に入ります。

```sh
hearthroom component add community/rpg-sheet-kit --dir my-game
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
hearthroom component add community/rpg-sheet-kit --dir my-game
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
  const { createRpgSheet, createRpgSheetPanel } = await use('rpg-sheet-kit');
  const { locale } = sdk.user.get();

  const sheet = createRpgSheet({
    stats: [{ id: 'hp', label: '体力', value: 18, max: 20 }],
    inventory: {
      items: [
        { id: 'key', name: '銅の鍵', actionDraft: '{name}を取り出して、地下室の扉を開けてみる。' },
        { id: 'tonic', name: '鎮静剤', qty: 2, consumable: true, actionDraft: '{name}を 1 本飲む。' },
      ],
    },
    quests: {
      quests: [{
        id: 'cellar',
        title: '地下室を調べる',
        steps: [{ id: 's1', label: '鍵を見つける', status: 'past' }, { id: 's2', label: '地下室の扉を開ける', status: 'now' }],
      }],
    },
  }, { locale });

  sdk.stage.open('content');
  createRpgSheetPanel({ container: sdk.stage.el(), sheet, sdk, locale });

  sheet.applyOps([{ op: 'stat.adjust', id: 'hp', delta: -3 }]);
}
```

`sdk` はどのカードにも用意されるプラットフォームの窓口です。`use('名前')` は素材リストを見て、入っているコンポーネントを読み込みます。バージョン番号を書かないので、更新してもコードを直す必要はありません。

**4. 素材リストを更新して、プレビューを開きます。**

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

ターミナルに表示された URL を開くと画面が見られます。Ctrl-C でプレビューを終了します。

**表示されるもの**：キャラクターパネルの体力は 15/20 で、持ち物には銅の鍵と 2 本の鎮静剤があり、任務タブには進行中の任務が 1 つあります。「入力欄に入れる」を押すと、下書きがチャットの入力欄に入ります。手元のプレビューには本物のチャット入力欄がありません。自分の非公開カードにカードをプッシュすると、下書きを確認できます。

## API

### `createRpgSheet(initial, { locale })`

キャラクターのデータを作ります。`initial` は次の 4 つの部分からなり、どれも省略できます。

| 部分 | 内容 |
|---|---|
| `stats` | 能力値の一覧です：`{ id, label, value, min, max, unit }`。`max` を省くと上限はありません。 |
| `inventory` | `items` は道具です：`{ id, name, qty, category, slot, consumable, modifiers, description, actionDraft }`。`equipped` は最初から身に着けている装備で、たとえば `{ armor: 'coat' }` です。 |
| `relations` | `axes` は関係の種類、`characters` は人物とその値、`meters` は割合のバーです。 |
| `quests` | `quests` は任務、`timeline` は日程です。 |

下書きの文 `actionDraft` では `{name}` と `{qty}` が使えます。関係の種類の `display` で、プレイヤーにどこまで見せるかが決まります。`exact` は数値を表示し、`band` は段階の名前だけ、`fuzzy` はおおよその範囲だけを表示します。

| メンバー | 説明 |
|---|---|
| `applyOps(ops, options?)` | 変更をまとめて適用します。`{ ok, applied, rejected, publicSummary }` を返します。妥当でない変更は `rejected` に入り、ほかはそのまま反映されます。 |
| `setStat(id, value)`、`adjustStat(id, delta)`、`getStats()`、`setStats(list)` | 能力値を読み書きします。 |
| `inventory`、`relations`、`quests` | 3 つの部分それぞれの操作です。下を見てください。 |
| `getSnapshot()`、`loadSnapshot(data)` | すべてのデータを取り出したり、戻したりします。セーブに使います。 |
| `getPublicSummary()` | AI に見せてよい要約です。隠している正確な値は含みません。 |
| `onChange(fn)` | データが変わると呼ばれます。 |

| 部分 | よく使う関数 |
|---|---|
| `inventory` | `add`、`remove`、`consume`、`setQty`、`equip`、`unequip`、`getModifiers`、`list`、`get` |
| `relations` | `defineAxis`、`setCharacter`、`setValue`、`adjust`、`getPublicView`、`setMeters` |
| `quests` | `addQuest`、`updateQuest`、`advanceStep`、`completeQuest`、`failQuest`、`tickCountdown`、`setTimeline`、`advanceTimeline` |

`applyOps` が扱える変更：

| 種類 | 名前 |
|---|---|
| 道具 | `item.add`、`item.remove`、`item.consume`、`item.setQty`、`item.equip`、`item.unequip` |
| 能力値 | `stat.adjust`、`stat.set` |
| 関係 | `relation.adjust`、`relation.set` |
| 任務 | `quest.add`、`quest.advance`、`quest.complete`、`quest.fail`、`quest.tick`、`timeline.advance` |

`applyOps` のオプションは、`maxOps`（既定は 32）、`maxStatDelta` と `maxRelationDelta`（1 件で変えられる最大量。既定は無制限）、`allowedOps`（受け付ける種類）、`allowNewStats`（能力値の追加を認めるか。既定は認めません）です。

### `createRpgSheetPanel(options)`

| オプション | 既定 | 説明 |
|---|---|---|
| `container`、`sheet` | 必須 | 置く場所と、使うデータです。 |
| `sdk` | なし | 下書きを入力欄に入れる場合は渡します。 |
| `locale`、`title`、`copy` | プレイヤーの言語 | 画面の言語と文言です。 |
| `tabs`、`initialTab` | 3 つのタブ | 表示するタブです：`inventory`、`relations`、`quests`。 |
| `allowUse`、`allowEquip` | `true` | 「使う」と「装備する」のボタンを出すかどうかです。 |
| `draftMode` | `'set'` | `'set'` は入力欄の文を置き換え、`'append'` は後ろに続け、`'insert'` はカーソル位置に挿入します。 |
| `slotLabels` | `{}` | 装備する部位の名前です。たとえば `{ armor: '防具' }`。 |
| `onDraft`、`onUseItem`、`onEquipChange`、`onTabChange` | なし | プレイヤーの操作後に通知します。 |

`root`、`render()`、`setTab()`、`getTab()`、`setFeedback()`、`destroy()` を返します。

### AI にパネルを更新させる

手順は 4 つです。道具と任務の ID は、上の `main.mjs` のものを使います。

**1. AI に書き方を教えます。** 次の内容を `my-game/definition.md` の末尾に貼り付けます。

````text
物語の中で能力値、道具、任務が変わったときは、返信の最後に次のブロックを付けてください。変化がないときは書かないでください。

```rpg-ops
{ "ops": [
  { "op": "stat.adjust", "id": "hp", "delta": -2 },
  { "op": "item.add", "id": "lamp", "name": "ランプ" },
  { "op": "quest.advance", "id": "cellar" }
] }
```

ID：hp は体力、key は銅の鍵、tonic は鎮静剤、cellar は任務「地下室を調べる」です。新しい道具には、英語の新しい ID を付けてください。
````

**2. AI の返信は次のようになります。**

````text
扉を押し開けると、階段にはほこりが積もっていた。ゆるんだ板で手を切ってしまった。壁にはランプが掛かっている。

```rpg-ops
{ "ops": [
  { "op": "stat.adjust", "id": "hp", "delta": -2 },
  { "op": "item.add", "id": "lamp", "name": "ランプ" }
] }
```
````

**3. 返信を受け取ったら適用します。** `main.mjs` の最初の `const` の行にある波括弧の中に `parseSheetOpsBlock` を足してから、次のコードを `createRpgSheetPanel(…)` の後ろに貼り付けます。

```js
const applied = new Set();
sdk.on('message:done', (message) => {
  const id = message.serverId ?? message.id;
  if (message.role !== 'ai' || applied.has(id)) return;

  const block = parseSheetOpsBlock(message.content ?? '');
  if (!block.ok) return;

  applied.add(id);
  const result = sheet.applyOps(block.ops, {
    maxStatDelta: 5,
    allowedOps: ['stat.adjust', 'item.add', 'item.remove', 'quest.advance'],
  });
  if (result.rejected.length) console.warn(result.rejected);
});
```

同じ返信が 2 回以上届くことがあるので、`applied` で二重に数えないようにしています。ページを開き直すと、プラットフォームが過去のメッセージを順にもう一度送るため、パネルは会話のとおりに計算し直されます。プレイヤーが「使う」で減らした数は残りません。残したい場合は、よくある質問を見てください。

**4. ブロックを隠します。** このルールがないと、返信の中の JSON がプレイヤーに見えてしまいます。`my-game/rules.json` の `rules` に加えます。

```json
{
  "id": "hide-rpg-ops",
  "name": "Hide rpg-ops",
  "find": "/```rpg-ops[\\s\\S]*?```/g",
  "targets": ["ai"],
  "enabled": true,
  "replace": ""
}
```

手元のプレビューで試すには、`my-game/preview/game-replies.json` を作り、中身を `{ "main": "…" }` にします。手順 2 の返信を引用符の中に入れ（改行は `\n`、二重引用符は `\"` と書きます）、ブラウザーのコンソールで `sdk.message.send('扉を開ける')` を実行します。手元のプレビューは過去のメッセージを送り直さないので、再読み込みするとパネルは最初の値に戻ります。

カードのツールを使う方法もあり、AI が書き方を間違えにくくなります。`buildSheetToolSchema(sheet, { maxOps: 16 })` で定義を作って `card.json` の `tools` に入れ、メッセージを送るときに `sdk.message.send(text, { tool: 'update_rpg_sheet' })` と指定して、受け取った `message.toolCall.args.ops` を読みます。

| 関数 | 説明 |
|---|---|
| `parseSheetOpsBlock(text, tag?)` | `rpg-ops` ブロックを読み取り、`{ ok, ops, cleanText, reason }` を返します。`cleanText` はブロックを取り除いた文章です。 |
| `buildSheetToolSchema(sheet, { name, maxOps, allowedOps })` | カードのツール定義を作ります。定義には道具の ID が含まれないので、すでにある道具を AI に変更させるには `getPublicSummary()` も一緒に渡してください。 |

### `createSlotBag(options?, initial?)`

純粋なデータだけで動く固定スロット型のバッグです。同じ道具が 1 枠の上限に達すると、自動的に別の空き枠へあふれて収まります。既存の `createInventory` と `createRpgSheet` の動作は変わりません。

```js
const { createSlotBag } = await use('rpg-sheet-kit');
const bag = createSlotBag({ size: 6, defaultMaxStack: 5, stackLimits: { arrow: 20 } });
bag.add('arrow', 25);       // 枠 0 に arrow ×20、枠 1 に arrow ×5
bag.takeAt(0, 3);           // 枠 0 から 3 個取り出し、残りは 17 個
bag.swapOrMerge(1, 0);      // 同じ道具をまとめる：枠 0 は ×20 に戻り、枠 1 は ×2
bag.totalOf('arrow');       // 22
```

| オプション | 既定 | 説明 |
|---|---|---|
| `size` | `8` | 固定の枠数（正の整数）。 |
| `defaultMaxStack` | `99` | 1 枠あたりの既定の重ね上限（正の整数）。 |
| `stackLimits` | `{}` | 道具ごとの上限です。例：`{ arrow: 20, potion: 3 }`。 |
| `slots` / `initial` | 空 | 作成時に復元する枠の配列またはスナップショット `{ slots }`。上限縮小時は自動で再配置し、壊れたデータは `TypeError` を投げます。 |
| `onOverflow` | なし | コンストラクタ読み込みで入りきらない余りを受け取るコールバック `(items) => void`。省略時にあふれると `RangeError`（`err.overflow` 付き）を投げます。 |

| メンバー | 説明 |
|---|---|
| `add(itemId, qty?, { partial? })` | 未満の既存枠を先に埋め、残りを空き枠に入れます。既定は入りきらないと `bag_full` で無変更、`{ partial: true }` で入る分だけ詰めて `overflow` を返します。 |
| `remove(itemId, qty?)` | 複数の枠からまとめて減らします（後ろの枠から優先）。足りなければ `insufficient_qty` で無変更。 |
| `takeAt(index, qty?)`、`discardAt(index, qty?)`、`clear()` | 指定した枠から取り出す・捨てる（`discardAt(index)` は数量省略で枠ごと空にします）、または全体を空にします。 |
| `swap(from, to)`、`merge(from, to)`、`swapOrMerge(from, to)` | 2 枠の入れ替え、同じ道具の統合、または状況に応じた自動処理。同じ道具で移動先の枠が満杯なら `stack_full` を返し、何も変えません。 |
| `getSlot(i)`、`getSlots()`、`totalOf(id)`、`usedSlots()`、`emptySlots()`、`isFull()`、`maxStackOf(id)`、`freeSpaceFor(id)`、`canAdd(id, qty?)`、`size` | 枠の中身・合計数・残り容量を調べます。 |
| `toJSON()`、`fromJSON(snapshot)`、`onChange(fn)` | 道具を失わない JSON 保存・復元。`fromJSON` は枠数や上限の縮小時に空き枠へ再配置し、`{ ok: true, repacked, overflow, snapshot }` で余りを返します。壊れたデータは既存の枠を保ったまま `{ ok: false, reason: 'invalid_snapshot', errors, overflow: [], snapshot }` を返します。 |

ほかに `applySheetOps`、`createInventory`、`createSlotBag`、`createRelations`、`createQuestLedger`、`fillInputDraft`、`renderCrossingMeter`、`renderTimelineTrack`、`normalizeSegments` と、定数の `SHEET_OPS`、`SHEET_CSS_VARS`、`SHEET_TEXT` を公開しています。色を変えるには、外側の要素に `--hr-sheet-accent` などの変数を設定します。すべての変数は `SHEET_CSS_VARS` にあります。

## エラー処理

操作に失敗しても、ほとんどの場合はエラーを投げず、`{ ok: false, reason }` を返します。

| `reason` | 原因と対処 |
|---|---|
| `not_found` | その道具や任務がありません。`adjustStat` を直接呼んだ場合は、能力値がないときも含みます。ID を確認します。 |
| `unknown_stat`、`unknown_character`、`unknown_axis` | `applyOps` がその能力値、人物、関係の種類を見つけられません。ID を確認します。 |
| `insufficient_qty` | 数が足りません。何も減っていません。 |
| `not_consumable`、`not_equippable` | 道具に `consumable` または `slot` が設定されていません。 |
| `stack_full`、`bag_full` | 重ねられる上限か、持ち物の枠数を超えています。 |
| `invalid_slot`、`empty_slot`、`same_slot`、`different_item`、`invalid_snapshot` | `createSlotBag` の枠番号が範囲外・空・同じ枠、`merge` で異なる道具を指定、または `fromJSON` に壊れたデータ（既存の枠は保持）。 |
| `too_many_ops` | 一度に渡した変更が多すぎます。`maxOps` を増やします。 |

`TypeError` が発生するのは、`createRpgSheetPanel needs a container`、`createRpgSheetPanel needs a sheet`、`createSlotBag` の不正な `size`／`defaultMaxStack` または壊れたコンストラクタ `initial`、そして `buildSheetToolSchema` の名前が規則に合わない場合です（コンストラクタ `initial` が容量を超えて `onOverflow` がない場合は `err.overflow` 付きの `RangeError`）。`createInventory` の最初のデータのうち、`id` がない項目や数量がおかしい項目は、警告なしに読み飛ばします。

## 制限とよくある質問

**セーブするには？**
`sheet.getSnapshot()` を自分で保存し、ページを開くときに `loadSnapshot()` で戻します。会話の巻き戻しに合わせるには `community/chat-state-sync` を使います。

**「使う」を押すとどうなりますか？**
すぐに数が 1 つ減り、下書きが入ります。プレイヤーが送らなくても同じです。それが困る場合は `allowUse: false` にして、物語の中で減らしてください。

**装備の補正は能力値に加算されますか？**
されません。`inventory.getModifiers()` で合計を取得できるので、使い方は自分で決めます。

**AI は道具を勝手に追加できますか？**
できます。`item.add` は新しい ID をすべて受け付け、すでにある ID を使うと名前も変えられます。許可したくない場合は `allowedOps` に入れないでください。

**`band` と `fuzzy` では本当に数値が見えませんか？**
画面、`getPublicSummary()`、`applyOps()` の結果には正確な値が含まれません。`getSnapshot()` には含まれるので、プレイヤーや AI には見せないでください。`fuzzRadius` が小さすぎると、範囲が狭くなって推測できてしまいます。
