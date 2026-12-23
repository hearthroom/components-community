# ゲームルールとセーブコア

このコンポーネント（`community/game-core`）は、ゲームカードのルールとセーブをまとめて管理します。初期状態と各アクションのルール（例：トークンを拾う、ターンを終える）を定義すると、コアが操作の妥当性を検証して JSON 状態を更新し、画面へ再描画を通知します。AI が手を打つときも同じルールを通るため、スコアを勝手に書き換えることはできません。

進行状況はその会話に自動で保存されます。ページの再読み込み、会話の切り替え、巻き戻しをしても状態が食い違いません。AI ターンはプレイヤーの操作でそのまま実行でき、事前の見積もりや上限表示は不要です。通信が切れても二重課金を防ぎ、実際の消費はプラットフォームの操作履歴に表示されます。

**使いどころ**：コードでルールやスコア、セーブを管理したいゲームカード全般で使います。他の公式コンポーネント 4 つも自動でこれを同梱します。AI の文章だけで進むテキストアドベンチャーのように、コードのルールが不要なカードには要りません。

![community/game-core が管理するルール検証・会話セーブ同期・リプレイの仕組み](media/cover.webp)

*`community/game-core` が管理するルール検証・会話セーブ同期・リプレイの仕組み*

## インストール

コンポーネントカタログにアクセスできるアカウントでログインし、カードフォルダの 1 つ上の階層で実行します（`my-game` は自分のフォルダ名に置き換えてください）。

```sh
hearthroom component add community/game-core --dir my-game
hearthroom component verify my-game
```

CLI がバージョンと配置先を `hearthroom.lock.json` に記録します。このファイルをカードと一緒に残しておくと、他の人とも同じバージョンで揃えられます。

## 最小サンプル

Node.js 24 以上が必要です。下のコードを `my-game/demo-counter.mjs` として保存すると、SDK の代わりに空オブジェクトを渡して手元でカウントルールを試せます。

```js
import { readFile } from 'node:fs/promises';

const lockUrl = new URL('./hearthroom.lock.json', import.meta.url);
const { components } = JSON.parse(await readFile(lockUrl, 'utf8'));
const core = components.find(({ id }) => id === 'community/game-core');
if (!core) throw new Error('Install community/game-core first.');

const { createGame } = await import(new URL(`${core.dir}/dist/index.mjs`, import.meta.url));
const game = createGame({
  id: 'demo-counter',
  saveVersion: 1,
  initial: () => ({ tokens: 0 }),
  commands: {
    collect: {
      description: 'Collect one token',
      schema: { type: 'object', additionalProperties: false },
      apply(state) {
        state.tokens += 1;
        return [{ type: 'token:collected' }];
      },
    },
  },
}, {}, { seed: 'counter-demo' });

const move = game.dispatch('collect', {});
if (!move.ok) throw new Error(move.error);
console.log(game.state.tokens); // 1
```

実行するとターミナルに `1` と表示されます。

```sh
node my-game/demo-counter.mjs
```

### カード画面への接続

実際の起動時は、環境から渡される `sdk` と生成済みの素材マニフェスト `assetManifest` を `createGame(definition, sdk, { assetManifest })` に渡します（[港カードの起動サンプル](../../cards/harbor/launch.mjs) を参照）。

`game.on('state:change', () => render(game.state))` で状態変更や復元に合わせて画面を更新します。セーブを使う場合は `await game.save.restore()` が `true` を返してから操作を受け付けてください。プレイヤーが新規開始を選んだら `game.save.startNew()` を呼び、同じく `true` を確認してから操作を解放します。`{ slots: true }` のときは、このボタンで `await game.slots.startNew()` を呼びます。`game.save.startNew()` は、セーブがない状態で開いたときにカードが自動で始めるゲームにだけ使ってください。

## API

### `createGame(definition, sdk, options)`

ルール定義、環境 SDK、素材マニフェストを紐づけてゲームインスタンスを作成します。

| パラメータ | 必須 | 説明 |
|---|---|---|
| `definition` | はい | `id`、`saveVersion`、`initial()`、`commands` を含むゲーム定義オブジェクト |
| `sdk` | はい | ゲーム環境が提供する SDK オブジェクト。手元でルールだけ試すときは `{}` を渡せます |
| `options` | いいえ | 手元リプレイ用の `{ seed }` や本番起動用の `{ assetManifest }` などの追加設定。`{ slots: true }` でセーブ枠を使います（下記）。`{ slots: { label(state) } }` ならセーブに名前も付けます。`{ slots: { max: 8 } }` で、使うセーブキーを 10 個より少なくできます（FAQ を参照）。 |

### 主なメソッドとプロパティ

| メンバー | 説明 |
|---|---|
| `game.dispatch(name, args)` | 操作を検証して実行し、結果（`{ ok, error }`）を返します |
| `game.state` | 現在のゲーム状態（JSON オブジェクト） |
| `game.on('state:change', fn)` | 状態の変更や復元後にコールバックを呼び、画面を更新します |
| `game.log()`、`game.replay(log)`、`hashState(state)` | 操作ログの取得、同じ起点からのリプレイ、状態ハッシュの比較でバグを追えます |
| `game.turn.run(steps)` | プレイヤーの操作で AI ターンを直接実行します。見積もりや上限は表示せず、実際の消費はプラットフォームの操作履歴に表示されます |
| `game.turn.resume({ manual: true })` | 有料ターンの送信結果が不明なとき、プレイヤーの確認操作を受けて状態を再照合します |
| `game.turn.stop()` | カード独自の停止ボタン用。送信中の呼び出しを止め、使った分だけ課金し、以後は何も送りません。既定の動作があるステップはその動作で終わり、それ以外は `game.turn.retry()` で止めたステップから再開できます。実行中の呼び出しがなければ `false` を返します。`ai.call` の応答が届かず `unknown` になったときは、ゲームの状態を変えずに同じ呼び出しをもう一度行うと、最初の結果を受け取れます。二重には課金されません |
| `game.save.continueFromSave()` | ターンが `unsaved_progress` を投げたとき（セーブ以降の有料ターンを再生できない。例：`replay: 'none'` のステップ）、セーブから続けます。その後ターンをもう一度実行します |
| `game.save.restore()`、`game.save.startNew()`、`game.save.checkpoint()` | 現在の会話のセーブ読み込み、新規開始、チェックポイント保存を行います |
| `game.save.failure()`、`game.save.retry()`、`game.save.waiting()` | 完了したターンは、プラットフォームに保存できなくても結果が有効です。保存されるまで `failure()` は `{ code, full, message, tries }` を返し、通常は `null` です。ゲームは自動で保存し直し、`retry()` はすぐにもう一度保存します。保存できるまで、次のステップは送信前に止まることがあります（`error.heldBySave`、消費なし）。`save:recovered` を受けてから始めてください。`waiting()` は、書き込みがプラットフォームの回数制限を待っているかを返します。イベント：`save:failed`、`save:recovered`、`save:waiting`、`save:caught-up` |
| `game.assets.url(key)`、`game.assets.preload(group)` | 素材マニフェストから URL を取得、またはグループ単位で先読みします |
| `game.locked` | より新しい進行が見つかった、または照合できないためロックされた状態を示します |
| `TURN_ERROR_CODES` | `game.turn.run()` が投げるエラーのコード（`err.code`）。`err.sent === false` はモデルに届いていないことを表します |
| `game.slots.list()`、`saveAs(key?)`、`load(key)`、`startNew()`、`remove(key)`、`usage()` | `{ slots: true }` のときだけ使えます。セーブ枠の一覧、プレイ中のゲームのコピー保存、セーブをこの会話のオートセーブへロード、新しいゲーム、枠の削除（`'legacy'` で 1.x のセーブを削除）、10 枠の使用数 |
| `definition.channel` | `{ slots: true }` で、ホストにカードストリームがあるとき：AI 席はプラットフォーム経由で記憶し、セーブ・ロード・新規ゲームで記憶もゲームと一緒に移ります（FAQ 参照） |

詳しい組み込み方は [統合ガイド](./AGENTS.md) と [TypeScript 型定義](../../contracts/game.d.ts) を参照してください。

## よくある質問

**同じログをリプレイしたのに結果が一致しないときは？**
状態とコマンド引数は JSON 化できる値にしてください。乱数が必要な処理では `Math.random()` ではなく `ctx.rng` を使うと、リプレイでも同じ結果になります。

**有料 AI ターンの条件は？送信結果が不明なときはどうしますか？**
書き込み可能なセーブ、照合済みの現在進行、およびそのステップに必要な SDK 機能が揃っている必要があります。結果が不明な場合は未確定状態のまま保持し、プレイヤーが確認操作をしたときに `game.turn.resume({ manual: true })` を呼んでください。

**AI に見られたくない隠し情報を扱うには？**
秘密情報はモデル入力に入れないでください。隠し情報を含むステップには `replay: 'none'` を指定し、AI に知らせてよい項目だけを渡します。

**`game.locked` がロックされたら画面はどう表示しますか？**
より新しいセーブが見つかったか、進行を照合できない状態です。ページを再読み込みするか、一度離れてから入り直すようテキストで案内してください。

**このコンポーネント自体に描画機能はありますか？**
ありません。画面は通常の HTML/DOM で組むか、`official/engine-phaser`（2D）や `official/engine-three`（3D）と組み合わせて作ります。

**カードのゲームを別のものに差し替えたら、古いセーブはどうなりますか？**
セーブは定義のゲーム `id` に紐づきます。`id` が違うゲームに差し替えると、古いゲームのセーブは無視され、新しいゲームの最初のセーブで上書きされます。進行状況を引き継ぎたい場合は同じ `id` のまま、`saveVersion` を上げて `migrate` を用意してください。

**セーブに履歴が入らなくても、AI 席はどうやって覚えていますか？（1.3.0）**
定義に `channel` を渡し（テーブルゲームなら `community/multi-context-table` 1.4.0 の `tableChannel()`）、`{ slots: true }` を使います。AI を呼ぶ前に、コアはゲームがその後に記録した内容を会話のカードストリームへ書き込み、各席の context は自分の分をそこから読みます。`saveAs` はコピーにストリームを固定し、`load` は全席をそのセーブに戻します（別の会話のセーブや、固定が押し出されたセーブでは、席はゲーム自身の記録から新しく始まります）。新規ゲームは空のストリームから始まり、セーブの削除や上書きではその固定が外れるため、どのセーブからも指されないデータは残りません。席の履歴がモデルに収まらなくなると、課金の前に拒否され、`row.reason === 'context_full'` になります。ストリームのないホストでは何も変わりません。

**セーブ枠はどう動きますか？**
`createGame(definition, sdk, { slots: true })` を使います。会話ごとに 1 枠（オートセーブ）でプレイし、毎ターン書き込みます。`game.slots.saveAs()` はそのゲームを別の枠にコピーし、以降のターンでは変わりません。`game.slots.load(key)` はセーブをこの会話のオートセーブにコピーするので、セーブ自体はそのまま残り、どの会話からでも何度でもロードできます。各枠は圧縮され、1 枠 1 ゲーム、カードごとに 10 枠です。1.x の旧セーブは一覧の 1 行として表示され、削除はできますが続きからは遊べません。オプションを付けなければ動作は変わりません。`game-turn-ux` の `renderSlots` で既製のセーブ画面を表示できます。`{ slots: { label: (state) => '2 日目・夜' } }` を渡すと保存のたびにゲームの状態から名前を付け、オートセーブとそこから保存したセーブにはターン数ではなくその名前が出ます。`{ slots: { max: 8 } }` にすると、カードが使うセーブキーが 8 個になった時点で新しい枠を増やしません。カード自身のキーも数えます。`usage()` と満杯の判定もこの数に従い、すでにある枠はそのまま使えます。8 以下なら、枠がすべて埋まっていて呼び出し中にページが閉じても、結果を受け取り直す場所が残ります。公開済みのカードで減らすときは、先にプレイヤーへ知らせてください。有料の結果が失われた場合や、最後のチャット返信が削除・書き直しされた場合、ゲームを続けられないことがあります。プレイヤーがページを再読み込みし、別に保存したセーブをロードするか新しいゲームを始めれば、同じ会話で続けられます。止まったゲームのオートセーブからは続けられないので、ときどき別の枠に保存するよう案内してください。ゲームが先へ進めなくなっている場合、これはページを開いてから 2 分以内に行う必要があります。過ぎると `load()` と `startNew()` は拒否されるので、もう一度再読み込みしてすぐにロードするよう案内してください。続けられるゲームにこの時間制限はありません。結果を待っている間は、先に再試行してもらってください。
