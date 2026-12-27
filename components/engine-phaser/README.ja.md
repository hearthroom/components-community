# Phaser 2D エンジン

Phaser 4 で全画面の 2D ゲーム画面を作ります。Phaser とゲームのルールをつなぐので、状態に合わせて絵を描けば、プレイヤーのタップがコマンドになります。拡大縮小、バックグラウンドでの一時停止、スマートフォンで最初のタップ後に音を出せるようにする処理、離れるときの後片付けは対応済みです。Phaser 本体も含まれているので、別にダウンロードする必要はありません。

点数、ルール、セーブは `game-core` が受け持ち、このコンポーネントは画面を描くだけです。

**使いどころ**：キャラクターの移動、当たり判定、アニメーションがある 2D ゲームに向いています。文章とボタンだけのゲームは普通の Web 要素で十分です。3D には `community/engine-three` を使ってください。

![engine-phaser で描いた港の小さなゲーム](media/harbor-2d.webp)

*engine-phaser で描いた港の小さなゲーム*

## インストール

いまあるカードに加えるときは、まずコンポーネントを入れます。必要なほかのコンポーネントも一緒に入ります。

```sh
hearthroom component add community/engine-phaser --dir my-game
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
hearthroom component add community/engine-phaser --dir my-game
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

新しいカードには `game-core` が最初から入っているので、別にインストールする必要はありません。

**3. `my-game/assets/game/main.mjs` を作り、次のコードを貼り付けます。**

```js
export async function start({ sdk, manifest, use }) {
  const { createGame } = await use('game-core');
  const { createPhaserAdapter } = await use('engine-phaser');
  const { default: Phaser } = await use('engine-phaser', 'dist/phaser.esm.min.js');

  const game = createGame({
    id: 'coin-demo',
    saveVersion: 1,
    initial: () => ({ coins: 0 }),
    commands: {
      collect: {
        description: 'Collect one coin',
        schema: { type: 'object', additionalProperties: false },
        apply(state) {
          state.coins += 1;
          return [{ type: 'coin:collected' }];
        },
      },
    },
  }, sdk, { assetManifest: manifest });

  const scene = {
    create(ctx) {
      const { width, height } = ctx.scene.scale;
      ctx.label = ctx.scene.add.text(20, 20, '', { fontSize: '24px', color: '#ffffff' });
      ctx.coin = ctx.scene.add.circle(width / 2, height / 2, 48, 0xf2c14e).setInteractive();
      ctx.coin.on('pointerdown', () => ctx.dispatch('collect', {}));
      ctx.label.setText('コイン ' + ctx.game.state.coins);
    },
    onEvents(ctx) {
      ctx.game.save.checkpoint();
      ctx.label.setText('コイン ' + ctx.game.state.coins);
      ctx.scene.tweens.add({ targets: ctx.coin, scale: 1.2, duration: 90, yoyo: true });
    },
  };

  sdk.stage.open('full');
  const root = sdk.stage.el();
  root.innerHTML = '<div style="position:relative;height:100dvh"></div>';

  if (!(await game.save.restore())) game.save.startNew();
  const adapter = createPhaserAdapter({ Phaser, sdk, scene, config: { backgroundColor: '#1b2440' } });
  await adapter.mount(root.firstChild, game);
}
```

`sdk` はどのカードにも用意されるプラットフォームの窓口です。`use('名前')` は素材リストを見て、入っているコンポーネントを読み込みます。バージョン番号を書かないので、更新してもコードを直す必要はありません。2 番目の引数でコンポーネント内の別のファイルを指定します。Phaser 本体は `dist/phaser.esm.min.js` にあります。

**4. 素材リストを更新して、プレビューを開きます。**

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

ターミナルに表示された URL を開くと画面が見られます。Ctrl-C でプレビューを終了します。

**表示されるもの**：紺色の画面の中央にコインが 1 枚、左上に「コイン 0」と表示されます。コインをタップするたびに数字が 1 増え、コインが弾んで、そのつど保存されます。再読み込みしても数字は残ります。

## API

### `createPhaserAdapter(options)`

| オプション | 必須 | 説明 |
|---|---|---|
| `Phaser` | はい | `dist/phaser.esm.min.js` から読み込んだ Phaser です。 |
| `sdk` | はい | プラットフォームの窓口です。 |
| `scene` | はい | 自分で書くシーンです。次の表を参照してください。 |
| `config` | いいえ | `backgroundColor` など、Phaser の設定に追加するオプションです。拡大縮小の方式は常にコンテナに合わせます。 |
| `returnEntry` | いいえ | `false` を渡すと、画面を閉じたあとの「ゲームに戻る」ボタンを出しません（既定値 `true`）。 |

### シーン

| 関数 | 実行されるタイミング |
|---|---|
| `create(ctx)` | 必須です。`ctx.game.state` に合わせて描きます。 |
| `preload(ctx)` | `create` の前です。`ctx.load(key)` で素材を読み込みます。 |
| `onEvents(ctx, events)` | コマンドの完了後に、そのコマンドで発生したイベントを受け取ります。 |
| `update(ctx, time, delta)` | 毎フレーム実行します。一時停止中は実行しません。 |
| `rebuild(ctx, state)` | セーブの読み込みや巻き戻しのあとです。書かない場合は、シーンを空にして `create` を実行し直します。 |
| `snapshotTransient(ctx)`、`restoreTransient(ctx, data)` | 画面をしまって開き直すときに、ゲームの状態に含まれない演出を保ちます。自動では実行されません。しまう前に `adapter.snapshotTransient()` を呼んでデータを取得し、開き直したあとに `adapter.restoreTransient(data)` で戻してください。 |

`ctx` には `scene`（Phaser のシーン）、`Phaser`、`game`、`adapter`、`dispatch(name, args)`、`url(key)`、`load(key, kind?)` があります。

### 返されるオブジェクト

| メンバー | 説明 |
|---|---|
| `await mount(element, game)`、`unmount()` | 要素の中で開始し、片付けます。要素には高さが必要です。 |
| `pause()`、`resume()` | 一時停止と再開です。 |
| `resize()` | すぐにコンテナの大きさに合わせます。 |
| `setMuted(on)` | 消音します。 |

## エラー処理

| メッセージ | 原因と対処 |
|---|---|
| `createPhaserAdapter: Phaser is required` | `Phaser` を渡していないか、読み込んだものが `dist/phaser.esm.min.js` ではありません。その `default` を使ってください。 |
| `createPhaserAdapter: scene.create is required` | シーンに `create` 関数がありません。 |
| `engine-phaser: unsupported asset kind …` | `ctx.load` が対応するのは `image`、`audio`、`json` だけです。ほかのファイルは `ctx.url(key)` で URL を取得し、自分で読み込んでください。 |

画像や音声の読み込みに失敗してもゲームは止まりません。シーンの `onEvents` が `asset:error` イベントを受け取ります。

**古いカードの更新で `conflicting sources for game-core` と表示される場合**：`hearthroom` 0.13.42 以前のバージョンでのみ起こります。`hearthroom` を更新してから、もう一度実行してください。それまでカードは変更されないので、そのまま使えます。

```sh
hearthroom upgrade
hearthroom component update community/engine-phaser --dir my-game
```

## 制限とよくある質問

**画面が真っ白になるのはなぜですか？**
画面を置く要素に高さがありません。サンプルでは `height:100dvh` でページいっぱいにしています。

**シーンの中で `game.state` を直接書き換えてもいいですか？**
できません。`ctx.dispatch` でコマンドを送ってください。直接書き換えた内容は保存されず、画面にも通知されません。

**画像はどこに置きますか？**
`assets/` の下に置き、`hearthroom media manifest my-game` を実行してから、素材リストの名前を指定して `ctx.load` を呼びます。

**自作の閉じるボタンを押しても、裏でゲームが動き続けるのはなぜですか？**
`sdk.stage.close()` はコンポーネントに通知しません。`community/game-barrier` の `closeButton()` を使ってください。

**プレイヤーが画面を閉じたあと、どうやって戻りますか？**
入力欄の上に「ゲームに戻る」ボタンが出ます。押すとステージが開き、今の状態からシーンを描き直すので、進行状況は失われません。別の会話に切り替えると、エンジンのボタンは消えます。`community/game-barrier` を使うカードでは、会話を切り替えた後も、そちらのボタンだけが表示されます。カードに独自の入口がある場合や、ステージが閉じたときに自分で `adapter.unmount()` を呼ぶ場合は、`returnEntry: false` を渡してください。「ゲームに戻る」を押したときはシーンだけがもう一度作られ、`await adapter.mount()` より後のコードは再実行されません。ゲームに入るたびに必要な処理は `scene.create` に書いてください。

**1.0 から更新するとき、変更は必要ですか？**
カードに独自の入口がある場合は、更新時に `returnEntry: false` を付けてください。付けないと入口が 2 つ出ます。ほかのカードは変更不要です。
