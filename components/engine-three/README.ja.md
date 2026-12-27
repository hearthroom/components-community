# Three.js 3D エンジン

Three.js を使って、カード内に 3D シーンを描きます。Three.js は同梱されているので、別途ダウンロードする必要はありません。キャンバスのサイズ調整、毎フレームの更新、オブジェクトのタップ判定、タブがバックグラウンドに回ったときの一時停止、離れるときのリソース解放は、このコンポーネントが受け持ちます。

シーンに何を置くか、カメラをどう配置するかは、自分のコードで決めます。glTF や FBX などの 3D モデルファイルは読み込めず、カメラを回転させる機能も付いていません。

**使いどころ**：立体的なシーンが必要な全画面ゲームに向いています。2D の画面だけなら `community/engine-phaser` のほうが軽量です。3D モデルの取り込みや本格的なゲームエディターが必要な場合は `community/engine-godot` を使ってください。

![engine-three で作った港のミニゲーム。船と木箱と灯台があります](media/harbor-3d.webp)

*engine-three で作った港のミニゲーム。船と木箱と灯台があります*

## インストール

いまあるカードに加えるときは、まずコンポーネントを入れます。必要なほかのコンポーネントも一緒に入ります。

```sh
hearthroom component add community/engine-three --dir my-game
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
hearthroom component add community/engine-three --dir my-game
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
  const { THREE, createThreeAdapter } = await use('engine-three');

  const game = createGame({
    id: 'three-demo',
    saveVersion: 1,
    initial: () => ({ turns: 0 }),
    commands: {
      spin: {
        description: 'Turn the box',
        schema: { type: 'object', additionalProperties: false },
        apply(state) {
          state.turns += 1;
          return [{ type: 'box:spun' }];
        },
      },
    },
  }, sdk, { assetManifest: manifest });
  if (!(await game.save.restore())) await game.save.startNew();

  let box;
  const scene = {
    create(ctx) {
      ctx.scene.background = new THREE.Color('#1b2238');
      ctx.scene.add(new THREE.HemisphereLight('#ffffff', '#445577', 3));
      ctx.camera.position.set(4, 4, 8);
      ctx.camera.lookAt(0, 0, 0);
      box = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 2), new THREE.MeshStandardMaterial({ color: '#ff6b8f' }));
      box.rotation.y = game.state.turns * Math.PI / 4;
      ctx.scene.add(box);
    },
    pick(ctx, hits) {
      if (hits.length && ctx.dispatch('spin', {}).ok) game.save.checkpoint();
    },
    update(ctx, dt) {
      const target = game.state.turns * Math.PI / 4;
      box.rotation.y += (target - box.rotation.y) * Math.min(1, dt * 8);
    },
  };

  sdk.stage.open('full');
  const view = document.createElement('div');
  view.style.height = '100dvh';
  sdk.stage.el().append(view);
  await createThreeAdapter({ THREE, sdk, scene }).mount(view, game);
}
```

`sdk` はどのカードにも用意されるプラットフォームの窓口です。`use('名前')` は素材リストを見て、入っているコンポーネントを読み込みます。バージョン番号を書かないので、更新してもコードを直す必要はありません。`manifest` は素材リストで、`game-core` に渡します。`game-core` は新しいカードを作った時点で入っています。

`create` で照明・カメラ・オブジェクトを配置します。プレイヤーが画面をタップすると `pick` が呼ばれます。`update` は毎フレーム呼ばれ、アニメーションに使います。

**4. 素材リストを更新して、プレビューを開きます。**

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

ターミナルに表示された URL を開くと画面が見られます。Ctrl-C でプレビューを終了します。

**表示されるもの**：紺色の背景にピンクの立方体が 1 つ表示されます。タップすると 45 度回転します。再読み込みしても、最後の角度のままです。

## API

### `createThreeAdapter({ THREE, sdk, scene, options })`

| オプション | 説明 |
|---|---|
| `THREE` | 必須です。このコンポーネントがエクスポートしているものを使います。 |
| `scene` | 必須です。自分で用意するシーンで、内容は下の表のとおりです。 |
| `sdk` | 渡しておくと、プレイヤーが画面を閉じたときにシーンを自動で片付けます。 |
| `options.fov` | カメラの視野角です。既定は 50 度です。 |
| `options.renderer` | Three.js のレンダラーに渡す設定です。例：`{ alpha: true }` |
| `returnEntry` | `false` を渡すと、画面を閉じたあとの「ゲームに戻る」ボタンを出しません（既定値 `true`）。 |

`scene` で必須なのは `create` だけです。

| 関数 | 呼ばれるタイミング |
|---|---|
| `create(ctx)` | 開始時にシーンを組み立てます。`async` にもできます。 |
| `update(ctx, dt)` | 毎フレーム呼ばれます。`dt` は前のフレームからの秒数で、最大 0.1 です。 |
| `pick(ctx, hits, event)` | プレイヤーが画面を押したときです。`hits` は押した位置の判定結果で、近い順に並び、オブジェクトは `hits[0].object` にあります。何もない場所では空の配列です。 |
| `onEvents(ctx, events)` | ゲームの状態が変わったときに、今回のイベントを受け取ります。 |
| `resize(ctx, width, height)` | 画面のサイズが変わったときです。開始時にも 1 回呼ばれます。 |
| `key(ctx, event)` | キャンバスにフォーカスがある状態でキーが押されたときです。 |
| `rebuild(ctx, state)` | セーブの読み込みや、描画の中断から復帰したあとです。書かない場合は、シーンを空にして `create` をもう一度呼びます。 |
| `dispose(ctx)` | 終了時に、自分で作ったものを解放します。 |

`ctx` の中身：

| メンバー | 説明 |
|---|---|
| `scene`、`camera`、`renderer`、`THREE` | Three.js のシーン、カメラ、レンダラーです。 |
| `game`、`dispatch(name, args)` | ゲームと、プレイヤーの操作を送る関数です。 |
| `await texture(key)` | 画像をテクスチャとして読み込みます。`key` は素材リスト内の名前です。 |
| `await audio(key)`、`listener` | 効果音を読み込みます。再生するには `new THREE.Audio(ctx.listener).setBuffer(buffer).play()` を使います。 |
| `url(key)`、`active()` | 素材の URL と、このシーンがまだ残っているかどうかです。 |

戻り値のオブジェクト：

| メンバー | 説明 |
|---|---|
| `await mount(element, game)` | 開始します。要素には高さが必要です。 |
| `unmount()` | 終了してリソースを解放します。そのあと、もう一度 `mount` できます。 |
| `pause()`、`resume()` | 画面の更新を一時停止・再開します。音は止まりません。 |
| `setMuted(on)`、`muted` | ミュートです。 |
| `resize()`、`renderer` | すぐにサイズを測り直す関数と、現在のレンダラーです。 |

港のシーンのテンプレートも付いています。ファイルは `dist/templates/harbor.mjs` です。`use('engine-three', 'dist/templates/harbor.mjs')` で読み込むと、`harborScene` がエクスポートされています。

## エラー処理

| メッセージや症状 | 原因と対処 |
|---|---|
| `createThreeAdapter: THREE is required` | `THREE` を渡していません。 |
| `createThreeAdapter: scene.create is required` | シーンに `create` がありません。 |
| `Error creating WebGL context` | プレイヤーの端末が 3D を表示できません。`mount` のエラーを受け取り、代わりに説明文を表示します。 |
| `Scene closed` | 画像や音の読み込みが終わる前に、プレイヤーが離れました。エラーを受け取るだけで、ほかの対処は不要です。 |
| 画像の読み込みに失敗する | `ctx.texture()` がエラーになり、受け取らないとシーン全体が開きません。`try` で受け取り、単色に切り替えます。 |
| 画面が真っ黒になる | 照明がないか、カメラが原点のままです。照明を追加し、`ctx.camera.position` を設定します。 |

`ctx.dispatch()` はエラーを発生させません。操作できない場合は `{ ok: false, error }` を返します。

**古いカードの更新で `conflicting sources for game-core` と表示される場合**：`hearthroom` 0.13.42 以前のバージョンでのみ起こります。`hearthroom` を更新してから、もう一度実行してください。それまでカードは変更されないので、そのまま使えます。

```sh
hearthroom upgrade
hearthroom component update community/engine-three --dir my-game
```

## 制限とよくある質問

**3D モデルファイルは読み込めますか？**
できません。読み込めるのは画像と音だけです。`THREE` に用意されている形状を組み合わせるか、Godot を使ってください。

**見えないオブジェクトがタップに反応するのはなぜですか？**
Three.js は非表示のオブジェクトも判定に含めるためです。`pick` の中で、先に `hit.object.visible` を確認してください。

**自動で解放されるのは何ですか？**
シーンに残っている形状・マテリアル・テクスチャと、`ctx.texture()` で読み込んだ画像です。すでにシーンから外したオブジェクト、背景のテクスチャ、再生中の音は、`dispose` で自分で処理してください。

**スマートフォンには重すぎませんか？**
解像度は最大 2 倍、画面全体は 240 万ピクセル以内で、自動的に下げられます。画面に変化がなくても描き直し続けるので、オブジェクトは増やしすぎないでください。

**`game-core` を使わなくてもよいですか？**
はい。`on` 関数を持つオブジェクトを渡せば開始できます：`mount(element, { on: () => () => {} })`。`ctx.texture`、`ctx.audio`、`ctx.url`、`ctx.dispatch` を使う場合は、`assets` と `dispatch` も用意してください。

**プレイヤーが画面を閉じたあと、どうやって戻りますか？**
入力欄の上に「ゲームに戻る」ボタンが出ます。押すとステージが開き、今の状態からシーンを描き直すので、進行状況は失われません。別の会話に切り替えると、エンジンのボタンは消えます。`community/game-barrier` を使うカードでは、会話を切り替えた後も、そちらのボタンだけが表示されます。カードに独自の入口がある場合や、ステージが閉じたときに自分で `adapter.unmount()` を呼ぶ場合は、`returnEntry: false` を渡してください。「ゲームに戻る」を押したときはシーンだけがもう一度作られ、`await adapter.mount()` より後のコードは再実行されません。ゲームに入るたびに必要な処理は `scene.create` に書いてください。

**1.0 から更新するとき、変更は必要ですか？**
カードに独自の入口がある場合は、更新時に `returnEntry: false` を付けてください。付けないと入口が 2 つ出ます。ほかのカードは変更不要です。
