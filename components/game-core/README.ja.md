# ゲームルールとセーブ

ゲームカードのルールとセーブを受け持ちます。開始時の状態とコマンドごとのルールを書くと、コマンドが有効かを確かめ、状態を更新し、画面に再描画を知らせ、進行状況をこの会話に保存します。プレイヤーがボタンを押すときも AI が一手を打つときも同じルールを通るので、AI が勝手に点数を変えることはできません。

画面は描きません。画面は普通の Web 要素で作るか、`community/engine-phaser`（2D）や `community/engine-three`（3D）と組み合わせてください。

このコミュニティ版と `official/game-core` は、1 枚のカードにどちらか一方だけ入れられます。ほかのコンポーネントはどちらとも組み合わせられます（`hearthroom` 0.13.43 以降が必要です）。

**使いどころ**：点数、ターン、勝ち負け、セーブがあるカードや、AI をルールに沿って動かしたいカードに向いています。AI の文章だけで進み、プログラムのルールがないカードには不要です。

![プレイヤーと AI が同じルールでコインを拾い、ページを開き直しても進み具合が残っている](media/cover.webp)

*プレイヤーと AI が同じルールでコインを拾い、ページを開き直しても進み具合が残っている*

## インストール

`hearthroom game init` で作った新しいカードには公式版が最初から入っているので、インストールは不要です。コミュニティ版に切り替えるときは、そのままインストールすれば公式版と入れ替わります。

```sh
hearthroom component add community/game-core --dir my-game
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
hearthroom component remove official/game-core --dir my-game
hearthroom component add community/game-core --dir my-game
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

`contexts/starter.json` と `card.json` の `collect` ツールは、カード作成時から入っています。自分のゲームを作るときは、ツール名をコマンド名と同じにしてください。

**3. `my-game/assets/game/main.mjs` を作り、次のコードを貼り付けます。**

```js
export async function start({ sdk, manifest, use }) {
  const { createGame } = await use('game-core');
  const game = createGame({
    id: 'token-demo',
    saveVersion: 1,
    initial: () => ({ tokens: 0 }),
    commands: {
      collect: {
        description: 'Collect one token',
        sources: ['player', 'model'],
        schema: { type: 'object', additionalProperties: false },
        validate: (state) => (state.tokens < 5 ? null : 'Round complete'),
        apply(state) {
          state.tokens += 1;
          return [{ type: 'token:collected' }];
        },
      },
    },
    steps: {
      aiCollect: { version: 1, channel: 'context', context: 'starter', tool: 'collect', vars: (state) => ({ tokens: state.tokens }) },
    },
  }, sdk, { assetManifest: manifest });

  sdk.stage.open('full');
  const root = sdk.stage.el();
  root.innerHTML = '<p id="count"></p><button id="me">1 枚拾う</button> <button id="ai">AI に 1 枚拾ってもらう</button><p id="note"></p>';
  const $ = (id) => root.querySelector('#' + id);

  const draw = () => {
    $('count').textContent = game.state.tokens + ' / 5';
    $('me').disabled = $('ai').disabled = game.state.tokens >= 5;
  };
  game.on('state:change', draw);

  $('me').onclick = () => {
    const move = game.dispatch('collect', {});
    if (move.ok) game.save.checkpoint();
    $('note').textContent = move.ok ? '' : move.error;
  };
  $('ai').onclick = async () => {
    $('ai').disabled = true;
    try {
      const { rows } = await game.turn.run([{ step: 'aiCollect' }]);
      $('note').textContent = rows[0].status === 'applied' ? 'AI が 1 枚拾いました' : 'AI の手は完了しませんでした';
    } catch (err) {
      $('note').textContent = 'AI の手は完了しませんでした (' + err.code + ')';
    }
    draw();
  };

  if (!(await game.save.restore())) game.save.startNew();
  draw();
}
```

`sdk` はどのカードにも用意されるプラットフォームの窓口です。`use('名前')` は素材リストを見て、入っているコンポーネントを読み込みます。バージョン番号を書かないので、更新してもコードを直す必要はありません。

**4. 素材リストを更新して、プレビューを開きます。**

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

ターミナルに表示された URL を開くと画面が見られます。Ctrl-C でプレビューを終了します。

**表示されるもの**：「0 / 5」と 2 つのボタンが表示されます。「1 枚拾う」を押すと数字が 1 増えます。「AI に 1 枚拾ってもらう」を押すと AI も同じルールで 1 増やし、下に「AI が 1 枚拾いました」と表示されます。5 になると両方のボタンが無効になります。再読み込みしても数字は残ります。プレビューの AI は模擬なので、ポイントは使いません。

## API

### `createGame(definition, sdk, options)`

`definition` はゲームのルールです。

| 項目 | 必須 | 説明 |
|---|---|---|
| `id` | はい | ゲームの識別名です。セーブはこれに結び付くので、公開後は変えないでください。 |
| `saveVersion` | はい | セーブのバージョンで、正の整数です。状態の形式を変えたら 1 増やし、`migrate` を用意します。 |
| `initial(seed)` | はい | 開始時の状態を返します。状態に入れられるのは JSON に変換できるものだけです。 |
| `commands` | はい | コマンドです。それぞれに `description`、`schema`（引数の形式）、`sources`（使える人：`player`、`model`、`system`）、省略できる `validate(state, args)`（文字列を返すと拒否の理由になります）、`apply(state, args, ctx)` があります。 |
| `steps` | いいえ | AI のターンのステップです。`version`、`channel`、`context`、`tool`、`vars(state, input)`、省略できる `fallback` を指定します。 |
| `derive(state)`、`project(state)` | いいえ | 保存しなくてよい値を計算します。公開してよい内容を決めます。 |

`apply` は受け取った `state` を直接書き換え、必ずイベントの配列を返します。イベントがないときは `[]` を返してください。乱数には `Math.random()` ではなく `ctx.rng` を使います。そうするとリプレイで同じ結果になります。

`options`：`assetManifest` は素材リストです。`seed` で乱数のシードを固定します。`slots: true` で複数のセーブ枠が有効になり、`slots: { label, max }` でセーブに名前を付け、枠の数を制限できます（1〜10）。

### ゲームの進行

| メンバー | 説明 |
|---|---|
| `game.state` | 現在の状態です。読み取りにだけ使います。 |
| `game.dispatch(name, args)` | コマンドを 1 つ実行し、`{ ok, error }` を返します。 |
| `game.on(event, fn)` | イベントを受け取り、解除用の関数を返します。`state:change` は状態が変わったときやセーブを読み込んだあとに発生します。コマンドが返したイベントもこれで受け取ります。 |
| `game.locked` | 進行状況がロックされた理由です。ロックされていなければ空の値です。 |
| `game.log()`、`game.replay(log)`、`hashState(state)` | コマンドの記録の書き出し、リプレイ、状態の比較です。不具合を調べるときに使います。 |

### AI のターン

| メンバー | 説明 |
|---|---|
| `await game.turn.run([{ step, input }])` | 1〜16 個のステップを実行し、`{ rows, charged }` を返します。各行の `status` は `applied`（完了）、`fallback`（予備の結果に切り替えた）、`failed`、`stopped`、`unknown`（結果がまだ確定していない）のいずれかです。 |
| `game.turn.stop()` | 実行中の AI を止めます。生成済みの分は使用量に応じてポイントが消費されます。 |
| `game.turn.retryable()`、`game.turn.retry()` | 失敗したステップを確認してやり直します。完了したステップはやり直しません。 |
| `game.turn.pending()`、`game.turn.resume({ manual: true })` | 結果がまだ確定していないステップを確認し、プレイヤーがボタンを押したときに照合します。 |

### セーブと素材

| メンバー | 説明 |
|---|---|
| `await game.save.restore()` | この会話のセーブを読み込みます。読み込めたら `true` を返します。 |
| `game.save.startNew(seed?, { replace })` | 新しいゲームを始めます。自分で作る「新しいゲーム」ボタンでは `replace: true` を渡してください。そうすると既存のセーブが置き換わります。 |
| `await game.save.checkpoint()` | 保存して `{ ok, reason }` を返します。AI のターンは自動で保存されますが、プレイヤー自身の操作は保存されません。ステージクリアやターン終了などのタイミングで呼んでください。 |
| `await game.save.restorable()` | 会話履歴からゲームをつなぎ直せるかを返します。`true` か `false` で、確かでないときは `null` です。1.9.12 からの機能です。`true` のときだけ復元ボタンを表示し、押されたら `game.save.restore(undefined, { manual: true })` を呼んでください。 |
| `game.save.continueFromSave()` | `unsaved_progress` が出たときに、セーブの時点から続けます。 |
| `game.slots.list()`、`saveAs(key?)`、`load(key)`、`startNew()`、`remove(key)`、`usage()` | 複数のセーブ枠を扱います。一覧、別の枠に保存、読み込み、新規開始、削除、使用量の確認です。`slots` を有効にする必要があります。 |
| `game.assets.url(key)`、`game.assets.preload(group)` | 素材の URL を取得します。素材のグループを先に読み込みます。 |

翌日を表示する前に入力を止め、`await game.save.checkpoint(undefined, { critical: true })` を呼び出します。`ok` のときだけ進みます。失敗したら `code` を表示し、報酬を再度付与せずに同じ状態で再試行します。`SAVE_TIMEOUT` は 8 秒以内に確認できなかったことを示し、後から保存が完了する場合があります。同じゲームで待機中の無名の通常セーブはまとめられます。成功時の `requestedRevision` と `savedRevision` で要求時と保存時の版を確認できます。名前付きセーブと課金記録は個別に保存されます。

セーブ枠、複数の AI の記憶、通信が切れたあとの照合について詳しくは、[開発メモ](https://github.com/hearthroom/components-community/blob/main/components/game-core/AGENTS.md)（英語）を読んでください。

## エラー処理

ルールに合わないコマンドはエラーを投げません。`game.dispatch` が `{ ok: false, error }` を返します。

| `error` | 原因と対処 |
|---|---|
| `Unknown command` | コマンド名が間違っているか、`commands` に書かれていません。 |
| `Command source is unavailable` | `sources` にこの呼び出し元がありません。たとえば AI 用のコマンドに `model` がない場合です。 |
| `Command arguments do not match the schema` | 引数が `schema` に合っていません。 |
| `validate` に書いた文字列 | ルールで認められていません。そのままプレイヤーに表示できます。 |
| `Command must return an array of typed events`、`Expected a JSON value` | `apply` がイベントの配列を返していないか、状態に JSON に変換できないものが入っています。 |

`game.turn.run` と `retry` は失敗するとエラーを投げます。`err.code` で判別してください。`err.sent === false` は、そのステップが AI に送られていないことを示します。

| `err.code` | 原因と対処 |
|---|---|
| `BUSY` | 前のステップがまだ実行中です。実行中はボタンを無効にしてください。 |
| `not_ready` | セーブの読み込みも新規開始もしていません。先に `restore()` か `startNew()` を済ませます。 |
| `invalid_plan` | ステップ名が存在しないか、数が 1〜16 の範囲外です。 |
| `capability_missing` | このカードか会話では AI やセーブを使えません。`err.data.capability` を確認してください。 |
| `save_unavailable`、`save_over_budget` | セーブの読み書きができないか、このゲームのデータが大きすぎます。後者の場合は、不要なセーブを削除するようプレイヤーに案内してください。 |
| `conversation_changed` | プレイヤーが会話を切り替えたため、このステップは無効です。 |
| `newer_progress` | 1.9.12 からです。別のタブにより新しい進行状況があるため、このステップは送られていません。ページを再読み込みするようプレイヤーに案内してください。 |
| `unsaved_progress` | セーブより後の進行状況をつなぎ直せません。プレイヤーがボタンを押すと `game.save.continueFromSave()` を呼ぶようにしてください。 |
| `slots_full`、`slot_busy`、`slot_unreadable` | セーブ枠がいっぱいか、その枠に結果が確定していないものがあるか、その枠を読み込めません。 |

`game.locked` に値があるときは、ページを再読み込みするようプレイヤーに案内してください。こうした案内を自分で作りたくない場合は、`community/game-barrier` と `community/game-turn-ux` を入れます。

インストール時に `conflicting sources for game-core` が表示されたら、`hearthroom` が 0.13.42 以前のバージョンです。`hearthroom upgrade` を実行してから、もう一度インストールしてください。カードは変更されていないので、そのまま使えます。

## 制限とよくある質問

**再読み込みすると、いくつかの操作が消えていたり、最初に戻ったりするのはなぜですか？**
プレイヤーの操作のあとに `game.save.checkpoint()` を呼んでいないためです。操作が多いゲームでは毎回保存せず、手が約 2 秒止まったら 1 回、操作が続く間は約 10 秒に 1 回保存してください。1 分あたりの書き込み回数に制限があるためです。また、ページを開いたときに先に `await game.save.restore()` を呼び、`false` が返った場合だけ新しいゲームを始めてください。

**同じ記録をリプレイしたのに結果が違うのはなぜですか？**
ルールの中で `Math.random()` か現在時刻を使っています。乱数は `ctx.rng` に変え、時刻はコマンドの引数で渡してください。

**隠している情報が AI に見えることはありますか？**
AI に見えるのは `vars` が返す内容だけなので、そこに答えを入れないでください。ステップの引数そのものが秘密の場合は、`replay: 'none'` も付けます。

**ゲームの `id` を変えると、以前のセーブはどうなりますか？**
別のゲームとして扱われるため、読み込めません。ルールや状態の形式を変えるだけなら、`id` はそのままにして `saveVersion` を上げ、`migrate` を用意してください。

**セーブがなくなっても、会話履歴からつなぎ直せますか？**
できる場合があります。AI のターンの記録から進行状況をすべて導き出せることが条件です。最後の AI のターンより後に実行したコマンドと、`replay: 'none'` を指定したステップは、記録に残りません。

**複数のセーブ枠はいくつまで使えますか？**
カードごとに 10 枠で、1 枠に 1 ゲームです。`saveAs()` はコピーを保存するので、その後のターンで書き換わりません。`load()` はこの会話でプレイ中のゲームを置き換えます。
