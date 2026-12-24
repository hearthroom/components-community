# AI 実況ナレーション

ゲームに AI の実況を付けます。どの出来事を取り上げるかはあなたが決めます。出来事が起きるとコンポーネントが AI にひと言を頼み、生成しながら字幕バーに表示します。終了時の戦績レポートも書けます。間隔と 1 局あたりの回数には上限があるので、ポイントが減り続けることはありません。

話すだけで、ゲームの状態は変えず、リプレイにも影響しません。

**使いどころ**：`official/game-core` で作ったゲームに、実況、ツッコミ、終了時の戦績レポートを付けたいときに向いています。AI に採点や正誤の判定をさせるなら `community/ai-judge`、「AI が考え中」を表示するなら `community/game-turn-ux` を使ってください。

![ai-narrator でゲーム画面の下に AI の実況字幕を表示した画面](media/cover.webp)

*ai-narrator でゲーム画面の下に AI の実況字幕を表示した画面*

## インストール

いまあるカードに加えるときは、まずコンポーネントを入れます。必要なほかのコンポーネントも一緒に入ります。

```sh
hearthroom component add community/ai-narrator --dir my-game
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
hearthroom component add community/ai-narrator --dir my-game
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

**実況を担当する AI の設定として、ファイルをもう 2 つ追加します。**

`my-game/contexts/caster.json`：

```json
{ "id": "caster", "name": "実況", "preset": "contexts/caster.preset.json", "history": "none", "voice": "narrative", "stream": true }
```

`my-game/contexts/caster.preset.json`。最初の `content` が AI への指示です。

```json
{
  "schemaVersion": "hearthroom.st-preset.v1",
  "st": {
    "prompts": [
      { "identifier": "main", "role": "system", "content": "あなたは格闘大会の実況解説者です。たった今起きたことをひと言で講評してください。数字は作らないでください。" },
      { "identifier": "chatHistory", "marker": true },
      { "identifier": "input", "role": "user", "content": "{{lastUserMessage}}" }
    ],
    "prompt_order": [{ "character_id": 0, "order": [
      { "identifier": "main", "enabled": true },
      { "identifier": "chatHistory", "enabled": true },
      { "identifier": "input", "enabled": true }
    ] }]
  },
  "selection": { "profileId": 0 }
}
```

この 2 つのファイルは `community/context-kit` でも作れます。

**3. `my-game/assets/game/main.mjs` を作り、次のコードを貼り付けます。**

```js
export async function start({ sdk, manifest, use }) {
  const { createGame } = await use('game-core');
  const { createAiNarrator, mountNarratorBar } = await use('ai-narrator');

  const game = createGame({
    id: 'narrator-demo',
    saveVersion: 1,
    initial: () => ({ bossHp: 100 }),
    commands: {
      strike: {
        description: 'Hit the boss',
        schema: { type: 'object', additionalProperties: false },
        validate: (state) => (state.bossHp > 0 ? null : 'The boss is down'),
        apply(state) {
          state.bossHp -= 25;
          return [{ type: state.bossHp > 0 ? 'boss:hit' : 'boss:down' }];
        },
      },
    },
  }, sdk, { assetManifest: manifest });
  if (!(await game.save.restore())) await game.save.startNew();

  sdk.stage.open('full');
  const root = sdk.stage.el();
  root.innerHTML = '<button style="min-height:44px"></button><div></div>';
  const [button, slot] = root.children;

  let bar;
  const narrator = createAiNarrator({
    game,
    context: 'caster',
    project: (state) => ({ bossHp: state.bossHp }),
    scoreEvent: (event) => (event.type === 'boss:down' ? 100 : 70),
    localFallback: () => 'お見事な一撃！',
    onLine: (line) => bar.setLine(line),
  });
  bar = mountNarratorBar({ container: slot, narrator, locale: sdk.user.get().locale });

  const render = () => { button.textContent = `攻撃 ${game.state.bossHp}`; };
  game.on('state:change', render);
  button.onclick = () => {
    if (game.dispatch('strike', {}).ok) game.save.checkpoint();
  };
  render();
}
```

`sdk` はどのカードにも用意されるプラットフォームの窓口です。`use('名前')` は素材リストを見て、入っているコンポーネントを読み込みます。バージョン番号を書かないので、更新してもコードを直す必要はありません。

**4. 素材リストを更新して、プレビューを開きます。**

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

ターミナルに表示された URL を開くと画面が見られます。Ctrl-C でプレビューを終了します。

**表示されるもの**：「攻撃」ボタンと字幕バーが 1 つずつ表示されます。ボタンを押すと体力が減り、字幕にひと言の実況が出ます。手元のプレビューでは仮の返答を使い、AI を呼び出すのは実際のカードだけです。

## API

### `createAiNarrator(options)`

| オプション | 既定値 | 説明 |
|---|---|---|
| `game` | 必須 | `createGame` で作ったゲームです。 |
| `context` | 必須 | `contexts/` にある実況用 AI の ID です。 |
| `project(state, events)` | 必須 | AI に見せるデータを返します。プレイヤーにも見える内容だけを入れてください。 |
| `scoreEvent(event, state)` | 必須 | 出来事に点数を付けます。`threshold` に届いたものだけを実況します。 |
| `threshold` | `60` | 0 から 100 です。 |
| `cooldownMs` | `12000` | 実況と実況の間を最低何ミリ秒空けるかです。 |
| `cooldownTurns` | `2` | 実況と実況の間を最低何ターン空けるかです。 |
| `maxCallsPerMatch` | `12` | 1 局で AI を呼び出す回数の上限です。 |
| `overlapPolicy` | `'drop'` | 前のひと言がまだ流れているとき、`'drop'` は新しいほうを飛ばし、`'abortPrevious'` は新しいほうに切り替えます。 |
| `localFallback(event, state, reason)` | なし | AI を使えないときに代わりに表示する文章です。ポイントはかかりません。 |
| `onLine(line)` | なし | 新しい文章があるときに呼ばれます。`line.text` は追加分ではなく、その時点までの全文です。 |
| `enabled`、`maxLineChars` | `true`、`360` | 最初からオンにするかと、ひと言の最大文字数です。 |

| メンバー | 説明 |
|---|---|
| `await trigger(reason, extraVars?, options?)` | 自分からひと言を頼みます。終了時の戦績レポートなどに使います。`{ spoke, source, text, skippedReason }` を返します。 |
| `setEnabled(on)`、`enabled` | AI の実況をオン・オフします。 |
| `resetMatchQuota()` | 新しい局を始めるときに呼び、回数を 0 に戻します。 |
| `await abort()` | いま話しているひと言を止めます。 |
| `getStats()` | 使った回数、残りの回数、飛ばした回数を返します。 |
| `destroy()` | 監視をやめます。 |

### `mountNarratorBar(options)`

字幕バーと、実況をオフにするボタンを表示します。`container` は必須で、`narrator`、`speaker`（名札の文字）、`locale`、`copy`、`onToggle(enabled)` は任意です。戻り値は `element`、`setLine(line)`、`setEnabled(on)`、`clear()`、`destroy()` です。

`assertNarratorConfigSafe(config)` は、設定にツールが結び付いていないか、回数の上限が妥当かを調べます。テストに入れると便利です。

## エラー処理

設定が正しくないと、`createAiNarrator` はすぐに `TypeError` を投げます。メッセージは `ai-narrator:` で始まり、どのオプションかが書かれています。

AI が何も話さなかったときは、`trigger()` の結果に `skippedReason` が入ります。`localFallback` の文章に切り替えた場合、`spoke` は `true` のままです。

| 値 | 理由 |
|---|---|
| `disabled` | 実況がオフです。 |
| `quota_exhausted` | この局の回数を使い切りました。 |
| `cooldown_ms`、`cooldown_turns` | まだ間隔の時間内です。`trigger()` は既定で間隔を無視するため、`{ bypassCooldown: false }` を付けたときにだけ返ります。 |
| `busy`、`overlap_dropped` | AI のターンが実行中か、前のひと言がまだ流れています。 |
| `no_context_capability` | 現在、プラットフォームで追加の AI 呼び出しを使えません。 |
| `aborted` | 中止されたか、プレイヤーが新しいターンを始めました。 |
| `error` | AI から正常な返答がありませんでした。 |

実況がいつまでも出ず、エラーメッセージもないときは、まず `project` が返す項目名を確認してください。`answer`、`secret`、`truth`、`definition`、`preset` などの名前は使えません。自動の実況はこれらの名前があるとそのまま飛ばし、エラーを表示しません。`await narrator.trigger('test')` を使うとエラーを確認できます。

## 制限とよくある質問

**AI にはどのデータが見えますか？**
`project` が返す内容と、`game-core` の操作記録です。操作記録にはシード、コマンド名、引数が含まれます。秘密にしたいものはコマンドの引数に入れないでください。

**実況をオフにしたのに、文字が出るのはなぜですか？**
`setEnabled(false)` は AI の呼び出しを止めるだけで、`localFallback` の文章はそのまま表示されます。不要なら `localFallback` を指定しないでください。

**字幕が文の途中で止まりました。**
中止された実況は、それ以上字幕が更新されません。`bar.clear()` を呼んで消してください。

**終了時の戦績レポートが出ません。**
前のひと言がまだ流れていると飛ばされます。先に `await narrator.abort()` を実行してから、`trigger('match_end')` を呼んでください。

**プレイヤーの操作を妨げますか？**
いいえ。プレイヤーが新しい AI のターンを始めると、話している途中の実況は止まります。その回も回数に数えます。
