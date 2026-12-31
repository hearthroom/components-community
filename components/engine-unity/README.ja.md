# Unity 6 ゲームエンジン

実験版。カードで Unity 6 の Web ゲームを動かし、C# から AI の手番とセーブを扱います。

**使いどころ** — シングルスレッドの Web ビルド向けです。JS だけなら Web ゲームローダーを使えます。Unity のライセンスはご自身でご確認ください。

![Unity 6 ゲームエンジン](media/cover.webp)

*Unity 6 ゲームエンジン · WebGL 2*

ローカルステージで Chrome 159、Unity 6000.7.1f1、WebGL 2 を使用しました。AI と保存サービスは模擬動作で、スマートフォン実機は未検証です。

## インストール

**`.data` ファイルはそのままアップロードできます。** Hearthroom CLI 0.13.53 以降を使い、手順 1〜4 でカードをプレビューしてから、そのままプッシュまたはアップロードしてください。

[templates/Starter](https://github.com/hearthroom/components-community/tree/main/components/engine-unity/templates/Starter) · [C#](https://docs.unity3d.com/6000.0/Documentation/Manual/webgl-interactingwithbrowserscripting.html) · [Web](https://docs.unity3d.com/6000.0/Documentation/Manual/webgl-templates.html)

**1. ビルドする**

コンポーネントのフォルダーでサンプルをコピーし、Web Build Support を入れた Unity 6000.7.1f1 で開きます。Web に切り替え、**Five Stars → Build Web** でシーンを生成してビルドします。

```sh
test ! -e Starter && cp -R templates/Starter Starter
```

**ビルドサイズと読み込み**　サンプルは Disk Size with LTO、IL2CPP Optimize Size、High のコードストリッピングを使用します。ビルド時間が長くなる代わりにダウンロード量が減ります。名前で読み込む型を保持し、Web 版で動作を確認してください。終了時に描画コールバックと音声を解放するには、Web プラグインを含めて再ビルドします。起動中は進捗が表示され、失敗した場合は再試行できます。メモリ不足の場合は先に他のタブやアプリを閉じてください。再度開くときにも 4 ファイルのダウンロードが必要になることがあります。 [Unity Web](https://docs.unity.com/en-us/engine/6000.7/manual/platform-specific/webgl/building-distribution/web-optimization/c-sharp)

**2. ローカルで遊ぶ**

通常の Web プレビューでは一人用のゲームを二つ遊べます。トップページは Five Stars、`/runner.html` は横視点のアクションゲーム Beacon Run です。どちらも AI は模擬動作で、保存はこのタブのみです。

A・D または左右キーで移動し、スペースでジャンプ、X で攻撃します。同時押しも可能です。タッチ操作では左手で移動し、右手でジャンプや攻撃をします。赤い番兵を倒し、I で AI に明かりを灯してもらって塔を目指します。S で位置と番兵の状態を保存し、L でロードします。上段の AI、SAVE、LOAD も使えます。

```sh
cp dist/index.mjs templates/action/definition.mjs templates/action/runner.html Starter/Build/Stars/ &&
python3 -m http.server 8096 --bind 127.0.0.1 --directory Starter/Build/Stars
# http://127.0.0.1:8096/runner.html
# http://127.0.0.1:8096/
```

**3. 新しいカードに入れる**

下の `example=templates/action` は Beacon Run 用です。Five Stars なら `example=templates` に変更します。同じ版の起動ファイルと出力した 4 ファイルを使います。

```sh
example=templates/action
test ! -e my-game &&
hearthroom game init my-game --engine dom &&
hearthroom component add community/engine-unity --dir my-game &&
cp "$example/rules.json" my-game/rules.json &&
cp templates/main.mjs "$example/definition.mjs" my-game/assets/game/ &&
mkdir -p my-game/assets/stars &&
cp Starter/Build/Stars/Build/Stars.loader.js Starter/Build/Stars/Build/Stars.framework.js Starter/Build/Stars/Build/Stars.wasm Starter/Build/Stars/Build/Stars.data my-game/assets/stars/ &&
hearthroom media manifest my-game &&
node -e "const a=require('./my-game/assets/manifest.json').assets; for(const ext of ['loader.js','framework.js','wasm','data']) if(!a['stars/Stars.'+ext]) throw Error('Missing Stars.'+ext)"
```

**4. プレビューする**

四つのキーが一つでも欠けていれば中止します。四つともアセットマニフェストに含まれているか確認してください。プレビューでセーブ、ロード、終了、再開を試します。

```sh
hearthroom game check my-game
hearthroom game preview my-game --serve
```

**5. テストカードを送信する**

プレビューが成功したら非公開のテストカードを送信します。返されたリンクを開き、保存後に再開して進行状況を確認します。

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

## FAQ

**タッチで SuspendError が出るのはなぜですか？**

Chrome 159 で Unity 6000.7.1f1 のネイティブタッチ処理中に再現しました。Five Stars は `tapOnly` でクリックを受け取ります。Beacon Run は `options.controls` で指ごとの Pointer Events を追跡し、生のタッチイベントは Unity に渡しません。未指定なら従来の入力が使えます。ゲーム内メニューを開く前に一時停止し、閉じてから再開してください。押していたキーは押し直します。

**音とパフォーマンスの注意点は？**

最初のタップやキー操作で効果音が有効になります。一時停止やバックグラウンド移行で消音し、終了時に音声リソースを解放します。入力は Update で一度だけ読み、物理演算は Unity で行い、必要な時に保存します。対象端末で 10 分間プレイして前後のフレーム時間、入力遅延、メモリを比べ、必要に応じてテクスチャと描画解像度を下げてください。 [Unity Web Audio](https://docs.unity.com/en-us/engine/6000.7/manual/platform-specific/webgl/develop/audio)

**画面が空白になる場合は？**

WebGL 2 を選び、マルチスレッド、圧縮とデータキャッシュを無効にします。同じビルドの 4 ファイルを各 100 MiB 以内にします。追加の StreamingAssets、.br、.gz、.unityweb は非対応です。 [WebGL](https://docs.unity3d.com/6000.0/Documentation/Manual/webgl-technical-overview.html) · [Compression](https://docs.unity3d.com/6000.0/Documentation/Manual/webgl-deploying.html)

**スマートフォンでは？**

iOS Safari 15 以降と Android Chrome 58 以降の実機で確認します。通常のヒープ使用量に初期値を合わせ、テクスチャと展開後のデータを減らし、iframe 内の IndexedDB に依存しないでください。 [Browsers](https://docs.unity.com/en-us/engine/6000.7/manual/platform-specific/webgl/intro/browsercompatibility) · [Memory](https://docs.unity3d.com/6000.0/Documentation/Manual/webgl-memory.html)

**bridge_unavailable が出たら？**

付属ページかカードで実行してください。エディターの再生では接続できません。

**プレイヤーが画面を閉じたあと、どうやって戻りますか？**
入力欄の上に「ゲームに戻る」ボタンが出ます。押すとステージが開き、今の状態からシーンを描き直すので、進行状況は失われません。別の会話に切り替えると、エンジンのボタンは消えます。`community/game-barrier` を使うカードでは、会話を切り替えた後も、そちらのボタンだけが表示されます。カードに独自の入口がある場合や、ステージが閉じたときに自分で `adapter.unmount()` を呼ぶ場合は、`returnEntry: false` を渡してください。「ゲームに戻る」を押したときはシーンだけがもう一度作られ、`await adapter.mount()` より後のコードは再実行されません。ゲームに入るたびに必要な処理はシーンの `Start()` に書いてください。

**0.5.0 から更新するとき、変更は必要ですか？**
カードに独自の入口がある場合は、更新時に `returnEntry: false` を付けてください。付けないと入口が 2 つ出ます。ほかのカードは変更不要です。
