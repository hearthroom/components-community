# オンラインマルチの座席管理

マルチプレイルームでの着席管理、開始時の空席補充、観戦からの着席や次戦予約、オフライン時の代行と次ターン復帰をまとめて管理します。座席の状態を切り替えてカードに知らせるだけで、モデルは呼び出しません。代行席の行動はカード側で決めます。

**使う場面**: 座席があるマルチプレイカード、空席補充や観戦者対応が必要なカード、誰が離席したかを隠したい正体隠匿系カード（`hiddenInfo: true`）。座席のない雑談ルームには不要で、`community/multiplayer-chat` 単体で十分です。

![6人卓のルームで、ホスト1人から参加者が順に席へつき、全員そろって開始できるまでの座席状態](media/cover.webp)

*6人卓のルームで、ホスト1人から参加者が順に席へつき、全員そろって開始できるまでの座席状態*

## インストール

```sh
hearthroom component add community/multiplayer-seats --dir my-game
hearthroom media manifest my-game
```

カードごとに一度だけ `rules.json`（`pageMode: "sandbox"` と `game-launch` ルール）、`welcome.md`（`⟦hearthroom-game-launch⟧`）、`assets/game/main.mjs` を接続します。ファイル変更後は次を実行します：

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

`hearthroom` CLI の導入は[インストールガイド](https://cli.hearthroom.club/guides/install/)を参照してください。

## 最小例

**1. カードを作成してコンポーネントを追加します。**

```sh
hearthroom game init my-game --engine dom --language ja
hearthroom component add community/multiplayer-seats --dir my-game
```

**2. `my-game/rules.json` に標準の `game-launch` ルールを設定し、`my-game/assets/game/main.mjs` を作成します。**

```js
export async function start({ sdk, use }) {
  const { createRoomSeats } = await use('multiplayer-seats');

  const seats = createRoomSeats({
    sdk,
    count: 6,
    hiddenInfo: true,
    handback: 'next-turn',
  });

  sdk.stage.open('full');
  const root = sdk.stage.el();
  seats.subscribe((snap) => {
    root.textContent = snap.seats
      .map((s) => `${s.seatId}: ${s.kind === 'human' ? s.name : s.kind}`)
      .join(' | ');
  });

  if (sdk.capabilities?.().rooms && sdk.room.info()) {
    await seats.sit();
    await seats.lock({ aiFill: true });
  }
}
```

## API

### `createRoomSeats(options)`

| オプション | 既定値 | 説明 |
|---|---|---|
| `sdk` | 必須 | サンドボックス SDK（`protocol >= 2`、`capabilities().rooms === true`）。 |
| `count` / `seatIds` | `6` / `seat_1..N` | 座席数または座席 ID 一覧。 |
| `hiddenInfo` / `hideOffline` | `false` | オフライン状態や代行を他の参加者の `snapshot()` から隠します。 |
| `aiFill` | `true` | `lock()` 時に空席を代行席（`kind: 'ai'`）で補完します。 |
| `takeoverOnOffline` | `true` | 猶予時間後にオフライン席を代行に切り替えます。 |
| `handback` | `'next-turn'` | `'next-turn'` は `applyReturns()` まで復帰待機、`'immediate'` は即時復帰。 |
| `keyPrefix` | `'seats'` | ルームデータキー接頭辞（`DEFAULT_KEY_PREFIX`）。 |

### 主なメソッド

| メソッド | 呼び出し元 | 説明 |
|---|---|---|
| `snapshot()` | 全員 | プレイヤー安全な座席状態（`seats[]`、`spectators[]`、`selfTakeover`、`selfPendingReturn`、`rematch` 等）。 |
| `leadState()` | リードのみ | 実際の `control` を含むリード端末上の完全な座席状態（非リードは `null`）。 |
| `sit(seatId?)` / `stand()` | 参加者 | ロビーで着席・離席します。 |
| `lock({ aiFill? })` / `unlock()` | ホスト／リード | 開始時に座席を固定、または解除します。 |
| `applyReturns()` | リードのみ | ターン境界で復帰待機中のプレイヤーに操作を返します。 |
| `queueForNextRound(want)` | 観戦者 | 次戦の着席待ちを予約・解除します。 |
| `wantRematch(want)` / `startRematch()` / `followRematch()` | 参加者／ホスト | 再戦希望の集計と次のルームへの移動を行います。 |
| `subscribe(fn)` / `destroy()` | 全員 | 購読と破棄。 |

## エラー処理

| コード | 原因と対処 |
|---|---|
| `NOT_IN_ROOM` | 入室前またはルーム終了後。`sdk.room.info()` を確認してください。 |
| `NOT_ALLOWED` | 非リードが `applyReturns()` を呼ぶなど権限不足。 |
| `SEAT_TAKEN` / `SEAT_LOCKED` | 座席が埋まっているかロック済み。最新の `snapshot()` を反映してください。 |

## 制限とよくある質問

**`hideOffline: true` でも本人は代行中だと分かりますか？**
はい。`selfTakeover` や `selfPendingReturn` は本人専用キーに保存され、他の参加者には一切見えません。

**途中でリードが切断されても大丈夫ですか？**
新しいリードが `<keyPrefix>.lead` から状態を引き継ぐため、座席や代行状態は維持されます。

**観戦者が次のゲームに参加したいときは？**
観戦者が `queueForNextRound(true)` を呼んでおくと、ホストが `startRematch()` で次のルームを開いた際に順番どおり優先的に着席できます。
