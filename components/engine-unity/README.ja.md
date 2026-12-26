# Unity 6 ゲームエンジン

実験版。カードで Unity 6 の Web ゲームを動かし、C# から AI の手番とセーブを扱います。

**使いどころ** — シングルスレッドの Web ビルド向けです。JS だけなら Web ゲームローダーを使えます。Unity のライセンスはご自身でご確認ください。

![Unity 6 ゲームエンジン](media/cover.webp)

*Unity 6 ゲームエンジン · WebGL 2*

Unity 6000.7.1f1 の出力は 4 ファイルで計 16.35 MiB です。Chrome 159 でキャッシュを無効にし、ローカルのステージで各 1 回測定しました。起動から C# の最初の状態要求に応答するまで、デスクトップ（1600×900）で 3.15 秒、タッチ操作のエミュレーション（390×844）で 2.81 秒でした。AI と保存サービスは模擬動作で、スマートフォンの実機は未検証です。

## インストール

**現在は `.data` をアップロードできません。まず手順 1 と 2 を試し、対応後に手順 3 から進めてください。**

[templates/Starter](https://github.com/hearthroom/components-community/tree/main/components/engine-unity/templates/Starter) · [C#](https://docs.unity3d.com/6000.0/Documentation/Manual/webgl-interactingwithbrowserscripting.html) · [Web](https://docs.unity3d.com/6000.0/Documentation/Manual/webgl-templates.html)

**1. ビルドする**

コンポーネントのフォルダーでサンプルをコピーし、Web Build Support を入れた Unity 6000.7.1f1 で開きます。Web に切り替え、**Five Stars → Build Web** でシーンを生成してビルドします。

```sh
test ! -e Starter && cp -R templates/Starter Starter
```

**2. ローカルで遊ぶ**

下記の URL を開き、星を一つ点灯して保存し、AI に次の星を点灯してもらってからロードします。星は一つに戻り、AI は模擬動作で、保存はこのタブのみです。

```sh
python3 -m http.server 8096 --bind 127.0.0.1 --directory Starter/Build/Stars
# http://127.0.0.1:8096/
```

**3. 新しいカードに入れる**

別の端末でコンポーネントのフォルダーに戻り、同じバージョンのソースから新しいカードを作ります。出力した四つのファイルだけをコピーし、プロジェクトはカードの外に置きます。

```sh
test ! -e my-game &&
hearthroom game init my-game --engine dom &&
hearthroom component add community/engine-unity --dir my-game &&
cp templates/rules.json my-game/rules.json &&
cp templates/main.mjs templates/definition.mjs my-game/assets/game/ &&
mkdir -p my-game/assets/stars &&
cp Starter/Build/Stars/Build/Stars.loader.js Starter/Build/Stars/Build/Stars.framework.js Starter/Build/Stars/Build/Stars.wasm Starter/Build/Stars/Build/Stars.data my-game/assets/stars/ &&
hearthroom media manifest my-game &&
node -e "const a=require('./my-game/assets/manifest.json').assets; for(const ext of ['loader.js','framework.js','wasm','data']) if(!a['stars/Stars.'+ext]) throw Error('Missing Stars.'+ext)"
```

**4. プレビューする**

チェックが通っても `.data` が抜ける場合があるので、四つのキーが揃わなければ中止します。プレビューでセーブ、ロード、終了、再開を試します。

```sh
hearthroom game check my-game
hearthroom game preview my-game --serve
```

**5. テストカードを送信する**

プレビューが成功したら非公開のテストカードを送信します。返されたリンクを開き、保存後に再開して星の数を確認します。

```sh
hearthroom card push my-game
```

## 最小例

自作ゲームでは `ai.sukisuki.hearthroom` を `Packages` にコピーし、最初のシーンの読み込み前にブリッジを開きます。

同梱の起動ファイルを使うか、導入したエントリに engine/unity を割り当てます。ルール、AI の手番、セーブは game-core が管理します。コールバックで最新状態を読みます。

```js
const { createUnityAdapter } = await import(game.assets.url('engine/unity'));
const adapter = createUnityAdapter({ sdk, files: {
  loader: 'stars/Stars.loader.js', framework: 'stars/Stars.framework.js',
  wasm: 'stars/Stars.wasm', data: 'stars/Stars.data'
} });
sdk.stage.open('full');
if (!(await game.save.restore())) await game.save.startNew();
await adapter.mount(sdk.stage.el(), game);
```

```cs
var bridge = Hearthroom.Web.HearthroomBridge.Open();
bridge.Ask("aiCollect", reply => {
    if (reply.ok) { /* update the scene from reply.state */ }
});
```

## API

| JavaScript | C# |
| --- | --- |
| `adapter.mount(target, game)` | `HearthroomBridge.Open()` |
| `game.dispatch(command, args)` | `bridge.Dispatch(command, args, done)` |
| `game.turn.run([{step}])` | `bridge.Ask(step, done)` |
| `game.save.checkpoint()` / `restore()` | `bridge.Save(done)` / `Load(done)` |
| `adapter.resize()` / `pause()` / `resume()` / `unmount()` | `bridge.Changed += OnChange` |
| `options.onProgress(0…1)` / `options.timeoutMs` | `Reply.ok` / `code` / `state` / `rows` |

サンプルはボタン操作のみです。Unity のタッチ処理で `SuspendError` が発生したため、`options.tapOnly: true` でブラウザーのクリックを使います。ドラッグやマルチタッチが必要なら既定値の `false` のまま実機で検証してください。

## FAQ

**画面が空白になる場合は？**

WebGL 2 を選び、マルチスレッド、圧縮とデータキャッシュを無効にします。同じビルドの 4 ファイルを各 100 MiB 以内にします。追加の StreamingAssets、.br、.gz、.unityweb は非対応です。 [WebGL](https://docs.unity3d.com/6000.0/Documentation/Manual/webgl-technical-overview.html) · [Compression](https://docs.unity3d.com/6000.0/Documentation/Manual/webgl-deploying.html)

**スマートフォンでは？**

iOS Safari 15 以降と Android Chrome 58 以降の実機で確認します。通常のヒープ使用量に初期値を合わせ、テクスチャと展開後のデータを減らし、iframe 内の IndexedDB に依存しないでください。 [Browsers](https://docs.unity.com/en-us/engine/6000.7/manual/platform-specific/webgl/intro/browsercompatibility) · [Memory](https://docs.unity3d.com/6000.0/Documentation/Manual/webgl-memory.html)

**bridge_unavailable が出たら？**

付属ページかカードで実行してください。エディターの再生では接続できません。
