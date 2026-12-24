# ターンの段階とクールダウン

ゲームが今どの段階にあるか、その段階で何ができるか、スキルをあと何ターン待つかを管理します。段階とその切り替わり方を先に書いておくと、出てはいけない操作を止められます。

判定だけを受け持ち、画面の表示はせず、現在の段階も覚えません。段階とクールダウンはゲームの状態に持たせ、一緒にセーブします。

**使いどころ**：「カードを引く、行動する、敵のターン」のように流れが決まっているターン制ゲームや、一度使ったスキルを何ターンか待たせたい場合に向いています。画面が 1 種類で、いつでもどれでも押せる小さなゲームには必要ありません。クールダウンはターン単位で数えます。秒単位のカウントダウンは、自分で時間を計ってください。

![game-fsm で管理するターンの段階。今使える操作だけが点灯し、強撃はクールダウン中です](media/cover.webp)

*game-fsm で管理するターンの段階。今使える操作だけが点灯し、強撃はクールダウン中です*

## インストール

いまあるカードに加えるときは、まずコンポーネントを入れます。必要なほかのコンポーネントも一緒に入ります。

```sh
hearthroom component add community/game-fsm --dir my-game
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
hearthroom component add community/game-fsm --dir my-game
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
export async function start({ sdk, manifest, use }) {
  const { createGame } = await use('game-core');
  const { defineFsm, createTimers, setTimer, getTimer, isTimerReady, tickTimers } = await use('game-fsm');

  const phases = defineFsm({
    initial: 'player',
    states: {
      player: { allowedCommands: ['attack', 'slam'], on: { NEXT: 'enemy' } },
      enemy: { allowedCommands: ['enemyTurn'], on: { NEXT: 'player' } },
    },
  });

  const command = (name, check, apply) => ({
    description: name,
    schema: { type: 'object', additionalProperties: false },
    validate: (state) => phases.validateCommand(state.phase, name) ?? check(state),
    apply(state) {
      apply(state);
      state.phase = phases.transition(state.phase, 'NEXT', state);
      return [{ type: name }];
    },
  });

  const game = createGame({
    id: 'fsm-demo',
    saveVersion: 1,
    initial: () => ({ phase: phases.initial, enemyHp: 30, cooldowns: createTimers() }),
    commands: {
      attack: command('attack', () => null, (state) => { state.enemyHp -= 3; }),
      slam: command('slam', (state) => (isTimerReady(state.cooldowns, 'slam') ? null : '強撃はまだクールダウン中です'), (state) => {
        state.enemyHp -= 9;
        setTimer(state.cooldowns, 'slam', 2);
      }),
      enemyTurn: command('enemyTurn', () => null, (state) => { tickTimers(state.cooldowns); }),
    },
  }, sdk, { assetManifest: manifest });
  if (!(await game.save.restore())) await game.save.startNew();

  sdk.stage.open('full');
  const root = sdk.stage.el();
  root.innerHTML = '<h2></h2><p></p><button data-do="attack">攻撃</button> <button data-do="slam">強撃</button> <button data-do="enemyTurn">敵の行動</button><p></p>';
  const [title, info, , , , note] = root.children;

  const names = { player: 'プレイヤーのターン', enemy: '敵のターン' };
  const render = () => {
    title.textContent = names[game.state.phase];
    info.textContent = `敵の体力 ${game.state.enemyHp} · 強撃 ${getTimer(game.state.cooldowns, 'slam')}`;
  };
  game.on('state:change', render);
  for (const button of root.querySelectorAll('button')) {
    button.style.minHeight = '44px';
    button.onclick = () => {
      const result = game.dispatch(button.dataset.do, {});
      if (result.ok) game.save.checkpoint();
      note.textContent = result.ok ? '' : result.error;
    };
  }
  render();
}
```

`sdk` はどのカードにも用意されるプラットフォームの窓口です。`use('名前')` は素材リストを見て、入っているコンポーネントを読み込みます。バージョン番号を書かないので、更新してもコードを直す必要はありません。`manifest` は素材リストで、`game-core` に渡します。`game-core` は新しいカードを作った時点で入っています。

要点は 3 つです。`validateCommand` で操作の前に段階を確かめ、`transition` で次の段階に移り、`tickTimers` でクールダウンを 1 ターン減らします。

**4. 素材リストを更新して、プレビューを開きます。**

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

ターミナルに表示された URL を開くと画面が見られます。Ctrl-C でプレビューを終了します。

**表示されるもの**：見出しは「プレイヤーのターン」です。「強撃」を押すと敵の体力が 21 になり、敵のターンに変わります。ここで「攻撃」を押すと、この段階では使えないことを伝える英語の 1 行が下に表示されます。「敵の行動」を押してプレイヤーのターンに戻り、もう一度「強撃」を押すと、まだクールダウン中だと表示されます。

## API

### 段階

`defineFsm({ initial, states })` で流れを作ります。`initial` は最初の段階で、`states` には段階ごとの内容を書きます。

| 項目 | 説明 |
|---|---|
| `allowedCommands` | この段階で使える操作の名前です。`['*']` と書くとすべて使え、省くと何も使えません。 |
| `on` | どのイベントでどの段階に移るかを書きます。例：`{ NEXT: 'enemy' }` |

段階の切り替えには条件を付けられます：`{ target: 'win', guard: (state) => state.enemyHp <= 0 }`。リストで複数指定すると、上から順に見て最初に条件を満たしたものを使います。

| メンバー | 説明 |
|---|---|
| `validateCommand(phase, name)` | 使える場合は `null`、使えない場合は理由を返します。`game-core` のコマンドの `validate` にそのまま入れられます。 |
| `transition(phase, event, state)` | 次の段階の名前を返します。移れない場合はエラーになります。 |
| `can(phase, event, state)` | 移れるかどうかを `true` か `false` で返します。 |
| `allowsCommand(phase, name)`、`allowedCommands(phase)` | ある操作が使えるか、使える操作は何かを調べます。ボタンの有効・無効の切り替えに使います。 |
| `availableEvents(phase, state)` | 今起こせるイベントです。 |
| `hasPhase(name)`、`isTerminal(phase)` | その段階があるか、最後の段階（次がない）かを調べます。 |
| `initial`、`phases` | 最初の段階と、すべての段階の名前です。 |

### クールダウンとカウントダウン

クールダウンは `{ slam: 2 }` のような普通のオブジェクトで、時間が来た項目は削除されます。このオブジェクトを直接書き換えるのは、`setTimer`、`tickTimers`、`clearTimer` だけです。

| 関数 | 説明 |
|---|---|
| `createTimers(initial?)` | 新しく作ります。 |
| `setTimer(timers, key, turns)` | 待つターン数を設定します。0 は解除です。 |
| `getTimer(timers, key)` | 残りのターン数です。項目がなければ 0 です。 |
| `isTimerReady(timers, key)` | 使える状態かどうかを返します。 |
| `tickTimers(timers, turns?)` | すべてを減らします。指定しなければ 1 ターンです。今回切れた項目の名前を返します。 |
| `clearTimer(timers, key)` | すぐに削除します。削除できた場合は `true` を返します。 |

## エラー処理

流れの書き方が間違っていると、`defineFsm` がすぐに `TypeError` を発生させます。

| メッセージ | 原因と対処 |
|---|---|
| `FSM initial phase "…" must exist in states` | `initial` に書いた段階がありません。 |
| `Transition from "…" on "…" points to unknown target "…"` | 移り先の段階の名前が間違っています。 |
| `Transition guard on "…" must be a function` | `guard` は関数にします。 |
| `… cannot use reserved property name "…"` | `constructor` のような名前は使えません。 |

使っている途中で発生するエラー：

| メッセージ | 原因と対処 |
|---|---|
| `Event "…" is not allowed in phase "…"` | この段階にそのイベントはありません。先に `can()` で確かめます。 |
| `Transition from "…" on "…" blocked by guard` | 条件を満たしていません。 |
| `Unknown phase "…"` | 渡した段階がありません。状態に `phase` を保存し忘れているのがよくある原因です。 |
| `Timer turns must be a non-negative safe integer` | ターン数は 0 以上の整数にします。 |
| `timers must be a plain object` | クールダウンのデータがないか、別のものを渡しています。 |

`validateCommand`、`can`、`allowsCommand` はエラーを発生させません。

## 制限とよくある質問

**段階はどこに保存しますか？**
`state.phase` のように、ゲームの状態に入れます。このコンポーネントは段階を覚えないので、セーブの読み込みでもリプレイでも正しい段階に戻ります。

**クールダウンを 2 にすると、実際にはどれくらい待ちますか？**
`tickTimers` を呼ぶ場所で決まります。サンプルでは敵の行動で 1 減らすので、強撃のあとはプレイヤーのターンを 1 回はさめば、また使えます。

**`guard` の中で乱数を使えますか？**
使わないでください。何度も呼ばれることがあり、リプレイで結果が変わります。先にコマンド内で `rng` を使って決め、状態に保存してから `guard` で読みます。

**プレイヤーに英語の理由が表示される場合は？**
`validateCommand` の理由は開発時に見るためのものです。画面では `allowsCommand` を使ってボタンを無効にするか、案内文を自分で用意してください。
