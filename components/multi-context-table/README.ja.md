# AI ごとに別の記憶

複数の AI を同じ卓に座らせ、それぞれが自分で見聞きしたことだけを覚えるようにします。出来事を一つずつ記録して誰に見えるかを指定すると、ある AI の番が来たとき、前回より後の、自分に見える新しい内容だけが渡されます。これで潜入役が知らないはずのことを口にすることがなくなり、対戦が長くなっても毎回すべての記録を送り直さずに済みます。

受け持つのは「誰が何を知っているか」だけです。発言の順番や勝敗は、ゲームのルールで決めます。

**使いどころ**：人狼、ワードウルフ、交渉テーブルのように、それぞれが秘密を持つ多人数ゲームに向いています。AI が一人だけの場合や、全員が同じものを見る場合は必要ありません。

![同じ卓の 2 人の AI が見ている記録は別々で、秘密を知っているのは AI 1 だけ](media/cover.webp)

*同じ卓の 2 人の AI が見ている記録は別々で、秘密を知っているのは AI 1 だけ*

## インストール

いまあるカードに加えるときは、まずコンポーネントを入れます。必要なほかのコンポーネントも一緒に入ります。

```sh
hearthroom component add community/multi-context-table --dir my-game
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
hearthroom component add community/multi-context-table --dir my-game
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

このサンプルには AI が二人いるので、用意するファイルが増えます。

`my-game/contexts/ai-1.json` を作ります。次に `ai-2.json` という名前でコピーし、中の `ai-1` を `ai-2` に、`AI 1` を `AI 2` に変えます。AI ごとに専用のファイルが必要です。自分の以前のターンを覚えるように、`history` は必ず `append` にします。

```json
{ "id": "ai-1", "name": "AI 1", "preset": "contexts/table.preset.json", "history": "append", "assembly": "platform", "playerLore": "deny", "playerPersona": "omit", "tools": ["speak"] }
```

`my-game/contexts/table.preset.json` を作ります。二人の AI はこの指示を共有します。

```json
{
  "schemaVersion": "hearthroom.st-preset.v1",
  "st": {
    "prompts": [
      { "identifier": "main", "role": "system", "content": "You are one player at a table. The input is JSON: delta lists what you have heard since your last turn. Answer in character by calling speak once, with one or two sentences in the language of the other players." },
      { "identifier": "chatHistory", "marker": true },
      { "identifier": "input", "role": "user", "content": "{{lastUserMessage}}" }
    ],
    "prompt_order": [{ "character_id": 0, "order": [{ "identifier": "main", "enabled": true }, { "identifier": "chatHistory", "enabled": true }, { "identifier": "input", "enabled": true }] }]
  },
  "selection": { "profileId": 0 }
}
```

次のツールを `my-game/card.json` の `tools` 配列の、もとからある `collect` の後ろに追加します。

```json
{
  "name": "speak",
  "description": "Say one or two sentences to the table.",
  "schema": {
    "type": "object",
    "additionalProperties": false,
    "required": [
      "text"
    ],
    "properties": {
      "text": {
        "type": "string",
        "maxLength": 200
      }
    }
  }
}
```

**3. `my-game/assets/game/main.mjs` を作り、次のコードを貼り付けます。**

```js
export async function start({ sdk, manifest, use }) {
  const { createGame } = await use('game-core');
  const { createTableState, attachTable, defineTableStep, deriveRunId } = await use('multi-context-table');

  const speak = {
    type: 'object', additionalProperties: false, required: ['text'],
    properties: { text: { type: 'string', maxLength: 200 } },
  };
  const seatStep = (seatId, context) => defineTableStep({ seatId, context, tool: 'speak', purpose: 'speak' });

  const game = createGame({
    id: 'table-demo',
    saveVersion: 1,
    initial(seed) {
      const state = {
        table: createTableState({
          runId: deriveRunId(seed, 1),
          seats: [
            { seatId: 's1', isHuman: true, label: 'あなた', channels: ['public'] },
            { seatId: 's2', isHuman: false, contextId: 'ai-1', label: 'AI 1', channels: ['public', 'secret'] },
            { seatId: 's3', isHuman: false, contextId: 'ai-2', label: 'AI 2', channels: ['public'] },
          ],
        }),
      };
      attachTable(state.table).pushEvent({ round: 1, phase: 'day', channel: 'secret', speaker: 'system', text: 'あなただけが知っています：鍵は植木鉢の下にあります。' });
      return state;
    },
    commands: {
      say: {
        description: 'The player speaks to the whole table',
        sources: ['player'],
        schema: speak,
        apply(state, { text }) {
          attachTable(state.table).pushEvent({ round: 1, phase: 'day', channel: 'public', speaker: 's1', text });
          return [{ type: 'table:said' }];
        },
      },
      turnOf: {
        description: 'Give the turn to one AI seat',
        sources: ['system'],
        schema: { type: 'object', additionalProperties: false, required: ['seat'], properties: { seat: { type: 'string' } } },
        apply(state, { seat }) {
          attachTable(state.table).beginSeatTurn(seat);
          return [{ type: 'table:turn' }];
        },
      },
      speak: {
        description: 'The AI seat whose turn it is speaks',
        sources: ['model'],
        schema: speak,
        apply(state, { text }) {
          const table = attachTable(state.table);
          table.pushEvent({ round: 1, phase: 'day', channel: 'public', speaker: table.requireActiveSeat(), text });
          table.endSeatTurn({ advanceCursor: true });
          return [{ type: 'table:said' }];
        },
      },
    },
    steps: { speak_s2: seatStep('s2', 'ai-1'), speak_s3: seatStep('s3', 'ai-2') },
  }, sdk, { assetManifest: manifest });

  sdk.stage.open('full');
  const root = sdk.stage.el();
  root.innerHTML = '<ul></ul><button data-seat="s2">AI 1</button> <button data-seat="s3">AI 2</button><h3>それぞれが聞いたこと</h3><p id="s2"></p><p id="s3"></p>';
  const $ = (q) => root.querySelector(q);

  const draw = () => {
    const table = attachTable(game.state.table);
    $('ul').replaceChildren(...table.publicView().events.map((event) => {
      const line = document.createElement('li');
      line.textContent = `${event.speaker}: ${event.text}`;
      return line;
    }));
    for (const seat of ['s2', 's3']) {
      $('#' + seat).textContent = `${table.getSeat(seat).label}: ${table.getPrivateTranscript(seat).map((event) => event.text).join(' / ')}`;
    }
  };
  game.on('state:change', draw);

  for (const button of root.querySelectorAll('button')) {
    button.onclick = async () => {
      const { seat } = button.dataset;
      game.dispatch('turnOf', { seat }, { source: 'system' });
      await game.turn.run([attachTable(game.state.table).buildTurnStep(seat, { step: 'speak_' + seat })]);
    };
  }

  if (!(await game.save.restore())) {
    game.save.startNew();
    game.dispatch('say', { text: 'みなさん、おはようございます。昨夜、何か物音を聞いた人はいますか？' });
  }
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

**表示されるもの**：一番上に全員が見られる発言があり、その下にボタンが二つ並びます。「AI 1」か「AI 2」を押すと、その AI が発言します。下の「それぞれが聞いたこと」では、AI 1 の記録には鍵の秘密の一文が加わっていて、AI 2 にはありません。この欄は違いを確かめるためのもので、実際のゲームでは表示しないでください。プレビューの AI は模擬なので、発言はいつも「preview」になり、ポイントはかかりません。

## API

### 作成

| 関数 | 説明 |
|---|---|
| `createTableState({ runId, seats, limits })` | 一つの卓のデータを作ります。`game-core` の開始時の状態に入れます。各席には `seatId`、`isHuman`、`label`、`channels` があり、AI の席には `contextId` も必要です。 |
| `attachTable(state.table)` | この卓を操作するオブジェクトを取得します。アクションの中で毎回取得し直します。 |
| `defineTableStep({ seatId, context, tool, purpose, … })` | この席の AI のステップを作ります。`steps` に入れます。 |
| `deriveRunId(seed, matchNo)` | この対戦の ID を生成します。固定の値を自分で書かないでください。新しい対戦が以前の記憶を引き継いでしまいます。 |

### 記録と発言

| メンバー | 説明 |
|---|---|
| `pushEvent({ round, phase, channel, speaker, text })` | 出来事を記録します。そのチャンネルを持つ席に見えます。`visibleTo` で席を直接指定することもできます。 |
| `pushThought(seatId, { round, phase, text })` | この席だけが知る考えを記録します。 |
| `recordVote({ round, voter, target, privateReason })`、`getVotes(round)` | 公開投票を記録し、読み取ります。`target` が `null` なら棄権です。 |
| `beginSeatTurn(seatId)` | この AI の席の番を始めます。 |
| `requireActiveSeat()` | AI が使うアクションの中で、今が誰の番かを取得します。AI が自分で申告した席は信用しないでください。 |
| `endSeatTurn({ advanceCursor: true })` | この番を完了します。次回はこれより新しい内容だけを渡します。代わりの結果を使ったときは `false` を渡します。 |
| `buildTurnStep(seatId, { step, input })` | `game.turn.run` に渡すステップを作ります。 |

### 読み取りと管理

| メンバー | 説明 |
|---|---|
| `publicView()` | 公開の発言、投票、席の状態だけを返します。画面にはこれを使います。 |
| `getPrivateTranscript(seatId)` | ある席が知っているすべてです。対戦後の振り返りに使います。 |
| `getSeats()`、`getAliveSeats()`、`validateSeatTarget(…)` | 席を読み取り、AI が選んだ相手が選べる相手かを確認します。 |
| `eliminateSeat(seatId)`、`setSeatChannels(seatId, channels)` | 脱落させます。以後に見えるチャンネルを変更します。 |
| `resetRun(runId)`、`branchRun(runId)` | 新しい対戦を始めます。セーブを読み込んだあと、新しい ID に変えて続けます。 |
| `snapshot()`、`restore(data)` | 書き出しと復元です。`game-core` の状態に入れている場合は、自分で行う必要はありません。 |

`community/ai-player-roster` と組み合わせる場合は、`seatsFromRoster(roster)` で席をそのまま作れます。

`limits` で保持する量を調整できます：`maxEvents`（120）、`maxStateBytes`（32768）、`maxTextChars`（240）、`maxThoughtChars`（160）。超えると古いものから削除し、長すぎる文章は切り捨てます。

配信型の共有記録（`tableChannel`、`pushBrief`、`channelOutbox`）、テスト用の検査関数、そのほかのオプションは、[開発者向けの説明](https://github.com/hearthroom/components-community/blob/main/components/multi-context-table/AGENTS.md)（英語）を参照してください。

## エラー処理

使い方が正しくないと、すぐにエラーが発生します。アクション内でエラーが発生した場合、そのアクションは反映されません。

| メッセージ | 原因と対処 |
|---|---|
| `seats must list at least one seat` | 席がありません。 |
| `seat … needs boolean isHuman` | どの席にも `isHuman: true` か `false` を指定します。 |
| `no active seat turn in progress — call beginSeatTurn(seatId)…` | 先に `beginSeatTurn` を呼んでいません。 |
| `human seat "…" does not run an AI turn` | 人間の席で AI に発言させることはできません。 |
| `eliminated seat "…" cannot begin an AI turn` | この席はすでに脱落しています。 |
| `StepDef must set replay: "none"…` | ステップは `defineTableStep` で作ってください。 |

**古いカードの更新で `conflicting sources for game-core` が出たとき**：1.5.1 以前のバージョンはコミュニティ版のコアを使っていて、現在のコアとは併用できません。次の 3 行を順に実行すれば解決します。実行するまでカードは変更されておらず、これまでどおり使えます。

```sh
hearthroom component remove community/multi-context-table --dir my-game
hearthroom component remove community/game-core --dir my-game
hearthroom component add community/multi-context-table --dir my-game
```

## 制限とよくある質問

**AI が知らないはずのことを言ってしまいます。**
まず `getPrivateTranscript(seatId)` で、実際に何を受け取ったかを確認してください。よくある原因は、チャンネルの指定ミスか、共有の指示に秘密を書いていることです。

**AI ごとに専用のファイルが必要ですか？**
はい。`contexts/` に一人一つ必要です。指示は同じ preset を共有できます。

**プレイヤーは秘密を見られますか？**
画面で `publicView()` だけを使えば表示されません。ただし状態全体はプレイヤーのブラウザーにあり、技術に詳しい人なら見つけられます。見られると台無しになる内容は入れないでください。

**対戦が長くなると、AI は最初のことを忘れますか？**
ここで保持するのは直近の 120 件だけですが、AI 自身の会話履歴は残っています。大事なことは、新しい日にもう一度記録しておくこともできます。
