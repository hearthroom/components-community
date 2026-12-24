# Godot 4 ゲームエンジン

このコンポーネント（`community/engine-godot`）を使うと、Godot 4.3 以降からシングルスレッドで Web 出力したゲームをカードの全画面で動かせます。ルール、AI の手番、セーブは `official/game-core` に任せ、Godot 側はシーンの描画と操作を担当し、同梱の GDScript プラグイン（Autoload `Hearthroom`）経由でコマンドと状態をやり取りします。キャンバスのサイズ調整、出力ファイルの URL 対応付け、バックグラウンド時の一時停止、初回タップでの音声アンロック、終了時の WebGL 2 リソース解放まで自動で管理します。

Godot の `.js` ローダー、`.wasm`、`.pck`、音声 Worklet は同じ Godot バージョンから出力された組でそろえる必要があるため、このコンポーネント自体には `.wasm` 本体を同梱せず、カードの `assets/` に配置する仕組みになっています。パッケージには JavaScript 連携ラッパー（`dist/index.mjs`）、スターター起動モジュール（`dist/templates/starter.mjs`）、GDScript プラグイン（`.author/addons/hearthroom/`）、最小構成の Godot 4 入門プロジェクト（`.author/templates/starter/godot/`）が入っています。

**使いどころ**：Godot 4 エディタと GDScript で RPG、探索マップ、タクティクス盤面、インタラクティブな演出シーンを作り、イベントやキャラクターを AI の手番とつなぎたい作者に向いています。GDScript で作成し、**Thread Support** をオフ（シングルスレッド）かつ **Compatibility** レンダラーで Web 出力したプロジェクトに対応します。C# プロジェクトとマルチスレッド Web 出力はカード環境では動作しません。JavaScript で直接 2D や 3D を描く場合は、`community/engine-phaser` または `community/engine-three` の方が軽量です。

## インストールと Web 出力

ゲーム機能は現在、テスト対象のアカウントのみ利用できます。一般公開は[アップデート情報](https://sukisuki.ai/updates)でお知らせします。

[Hearthroom CLI](https://cli.hearthroom.club/guides/install/) v0.13.36 以降と [Godot の標準エディター](https://godotengine.org/download/) 4.3 以降を使用します。**Editor → Manage Export Templates** でエディターと同じバージョンのテンプレートをインストールします。

**Godot で開く前に `.author/templates/starter/godot/` をカードのフォルダーの外へコピーしてください。**

```sh
hearthroom auth login
hearthroom card init my-game --language en
hearthroom component add community/engine-godot@1.0.3 --dir my-game
cp -R my-game/assets/components/community/engine-godot@1.0.3/.author/templates/starter/godot godot-project
```

ファイルマネージャーによっては `.author` が非表示になります。macOS の Finder では **Command + Shift + .** で隠しファイルを表示します。Windows PowerShell では、下のコピーコマンドを使用してください。

```powershell
Copy-Item -Recurse 'my-game/assets/components/community/engine-godot@1.0.3/.author/templates/starter/godot' 'godot-project'
```

`official/game-core` も一緒にインストールされます。バージョン付きのフォルダーには実行用アダプターと編集用ファイルが入ります。素材一覧に含まれるのは実行用ファイルです。

インストール先で直接プロジェクトを開くと、`.godot/` などの追加ファイルにより `component update` が停止する場合があります。変更を残すには、インストール済みのバージョンフォルダー全体をカードのフォルダーの外に移動します。`hearthroom component restore my-game` で検証済みの組み合わせに戻してから更新してください。編集は別のプロジェクトで続けます。

エクスポート前に [Lantern Pier のカード設定（英語）](STARTER-CARD.md)（英語）を行います。ゲーム宣言、素材キー、起動ルールと AI コンテキストを作成します。

1. 既存のプロジェクトに組み込む場合は、コンポーネントの `.author/addons/hearthroom/` をプロジェクトの `addons/hearthroom/` にコピーします。**Project → Project Settings → Plugins** で **Hearthroom Bridge** を有効にすると `Hearthroom` Autoload が登録されます。
2. プロジェクト設定でレンダラーを **Compatibility**（`gl_compatibility`）にし、モバイルや Safari でのメモリ消費を抑えるため **ETC2/ASTC** VRAM テクスチャ圧縮を有効にします。
3. **Web** のエクスポートプリセットを追加し、**Thread Support** をオフ（`variant/thread_support=false`）にして `game.html` として出力します。生成された `game.js`、`game.wasm`、`game.pck`（出力された場合は `game.audio.worklet.js` と `game.audio.position.worklet.js` も）をカードの `assets/godot/` に置きます。
4. プッシュ前に素材一覧を更新し、カードを確認します。

```sh
hearthroom media manifest my-game
hearthroom game check my-game
hearthroom card check my-game
```

サイト内の素材ライブラリ（`library`）と GitHub ホスティング（`github`）は、どちらも 1 ファイル 100 MiB までの `.js`、`.wasm`、`.pck` に対応しています。Godot の `.wasm` は非圧縮で約 30 MiB あるため、大きなビルドでは 2 GiB の素材ライブラリ枠を圧迫しないよう `card.json` で `github` ホスティングを選ぶことをおすすめします。サンプルは CLI が生成した素材キーを使います。起動スクリプトを自作する場合は、`dist/index.mjs` に `engine/godot` などの短いキーを付けられます。

## 最小サンプル

カードの起動スクリプト（JavaScript）：

```js
const { createGodotAdapter } = await import(url('engine/godot'));

sdk.stage.open('full');
const adapter = createGodotAdapter({
  sdk,
  files: {
    loader: 'godot/game.js',
    wasm: 'godot/game.wasm',
    pck: 'godot/game.pck',
    worklet: 'godot/game.audio.worklet.js',
    positionWorklet: 'godot/game.audio.position.worklet.js',
  },
  options: {
    onProgress(loaded, total) {
      // ここで読み込みプログレスバーを更新します
    },
  },
});
await adapter.mount(sdk.stage.el(), game);
```

`url(key)` はカードの素材マニフェストから URL を取得する関数（`game.assets.url(key)` など）、`game` は `official/game-core` の `createGame` が返すインスタンスです。お使いの Godot バージョンで音声 Worklet ファイルが出力されない場合は、`worklet` や `positionWorklet` を省略してください。

Godot のシーンスクリプト（GDScript。動作する完全な例は `.author/templates/starter/godot/main.gd` にあります）：

```gdscript
extends Control

func _ready() -> void:
	Hearthroom.events_received.connect(_on_events)
	Hearthroom.state_rebuilt.connect(_on_state_rebuilt)
	Hearthroom.turn_completed.connect(_on_turn_completed)
	_render(Hearthroom.get_state())

func _on_move_pressed() -> void:
	Hearthroom.dispatch("step", {"direction": "north"})

func _on_ask_ai_pressed() -> void:
	Hearthroom.run_turn([{"step": "ask_oracle", "input": {"prompt": "Listen to the harbor bell."}}])

func _on_save_pressed() -> void:
	Hearthroom.checkpoint({"scene": "pier"})

func _on_events(_events: Array) -> void:
	_render(Hearthroom.get_state())

func _on_state_rebuilt(state: Dictionary) -> void:
	_render(state)

func _on_turn_completed(_req_id: String, result: Dictionary) -> void:
	if result.get("ok", false):
		_render(result.get("state", Hearthroom.get_state()))

func _render(state: Dictionary) -> void:
	pass
```

デスクトップ版の Godot エディタでそのままプレビュー実行したときは、`Hearthroom` が自動でローカルのスタブモードに切り替わるため、Web 出力前に画面や UI 操作を確認できます。

## API

### `createGodotAdapter({ sdk, files, options })`

出力ファイルのキー、環境 SDK、`official/game-core` を結びつけた Godot コントローラーを作成します。

| パラメータ | 必須 | 説明 |
|---|---|---|
| `sdk` | はい | 終了・片付けイベントを受け取るためにゲーム環境から渡される SDK オブジェクトです |
| `files` | はい | 素材マニフェストのキー定義です。`loader`（`.js`）、`wasm`（`.wasm`）、`pck`（`.pck`）が必須で、`worklet`（`.audio.worklet.js`）、`positionWorklet`（Godot 4.8 以降の `.audio.position.worklet.js`）、`extra`（`{ 別名: 素材キー }`）は任意です |
| `options` | いいえ | 読み込みと実行の設定です。`executableName`（既定値 `'game'`）、`loadTimeoutMs`（既定値 `120000` ミリ秒）、`muted`（既定値 `false`）、`focusCanvas`（既定値 `true`）、`onProgress(loaded, total)`、`onPrint`、`onPrintError`、`onContextLost`、`onContextRestored`、`onAudioUnlock`、`engineConfig` を指定できます |

`dist/index.mjs` からは `computeCanvasMetrics(width, height, devicePixelRatio?)` もエクスポートされます。`dist/templates/starter.mjs` からは `starterGameDef`、`defaultGodotFiles`、`mountGodotStarter({ sdk, game, files?, options? })` がエクスポートされます。

### 戻り値のメンバー

| メンバー | 説明 |
|---|---|
| `mount(el, game, mountOpts?)` | コンテナ `el` 内にキャンバスを作成し、WebGL 2 の確認と素材 URL の対応付けを行って Godot を起動します。WebGL 2 非対応の環境では `code: 'webgl2_unsupported'`、マルチスレッド出力を読み込んだ場合は `code: 'threads_unsupported'` のエラーを送出します |
| `unmount()` | Godot に終了を通知し、イベントと URL 対応付けを解除して WebGL 2 コンテキストを解放し、キャンバスを取り除きます |
| `pause()`、`resume()` | 一時停止と再開を切り替え、`paused_changed` シグナルで GDScript へ伝えます |
| `resize()` | コンテナの現在サイズに合わせてキャンバスを再計算します（デバイスピクセル比は最大 `2`、総ピクセル数は最大 `2,400,000` です） |
| `setMuted(on)` | ミュート状態を切り替え、`muted_changed` シグナルで GDScript へ伝えます |
| `snapshotTransient()`、`restoreTransient(data)` | `checkpoint` 時に GDScript が添えた一時的な画面データを読み書きします |
| `canvas`、`engine`、`paused`、`muted` | 現在のキャンバス要素、Godot インスタンス、一時停止・ミュート状態を参照する読み取り専用プロパティです |

### GDScript `Hearthroom` Autoload

| メソッドまたはシグナル | 説明 |
|---|---|
| `dispatch(command, args = {}) -> Dictionary` | プレイヤーの操作を `game.dispatch` へ送り、`{ "ok": true, "events": [...] }` またはエラー理由を返します |
| `get_state() -> Dictionary`、`get_turn_no() -> int` | 現在のゲーム状態スナップショットと手番数を取得します |
| `get_locked() -> String`、`get_capabilities() -> Dictionary` | 進行ロックの理由（未ロック時は空文字列）とカードで有効な機能一覧を取得します |
| `run_turn(steps: Array) -> String` | 1 から 16 個の AI ステップを直接実行して `req_id` を返します。経過と完了は `turn_step` と `turn_completed` で届きます。実際の消費ポイントはカードの操作履歴に表示され、モデル選択は全画面コントロールバーと `card.json` の `model.prefer` が管理します |
| `get_pending()`、`resume_pending(manual = false)`、`cancel_turn()` | 未完了の手番を確認したり、プレイヤーが確認ボタンを押したときに `manual = true` で照合を再開したり、実行中の手番を中止したりします |
| `checkpoint(transient = {}, label = "") -> String`、`restore() -> String` | 会話セーブの書き込み・読み込みを行います（一時的な画面データやラベルを添付可能）。結果は `save_result` で届きます |
| `is_web_platform() -> bool`、`is_connected_to_host() -> bool` | Web 環境で動作しているかと、カード環境に接続済みかを判定します |
| Signal `events_received(events)`、`state_rebuilt(state)` | コマンドでイベントが発生したときや、起動時の接続完了・ロード・巻き戻し・会話切り替えによる復元後に発火します |
| Signal `turn_step(row)`、`turn_completed(req_id, result)` | AI の各ステップ更新時と手番全体の完了時に発火します |
| Signal `save_result(req_id, result)` | `checkpoint` または `restore` が完了したときに発火します |
| Signal `paused_changed(paused)`、`muted_changed(muted)`、`capability_missing(info)` | バックグラウンド一時停止、ミュート切り替え、必要なカード機能の不足時に発火します |

## よくある質問

**C# プロジェクトやマルチスレッド Web 出力に対応していないのはなぜですか？**
Godot 4 公式が C# プロジェクトの Web 出力に対応しておらず、マルチスレッド Web 出力に必要なクロスオリジン分離（`SharedArrayBuffer`）もカードのサンドボックスでは無効になっているためです（読み込むと `threads_unsupported` になります）。Godot 4.3 以降で GDScript を使い、**Thread Support** をオフ、レンダラーを **Compatibility** にして出力してください。

**ゲーム状態を `dispatch` に通さず、GDScript の変数だけで持ってもいいですか？**
ルールと正式な状態は `official/game-core` に置き、状態変更はすべて `Hearthroom.dispatch(command, args)` から送って、`events_received` と `state_rebuilt` でノードの表示を更新してください。そうすることでローカルの `hearthroom game test` リプレイとブラウザ実行の結果が一致し、再読み込みや会話切り替えでも進行が正しく復元されます。

**Safari やスマートフォンで止まったりメモリ不足になったりするのを防ぐにはどうすればいいですか？**
レンダラーに **Compatibility** を選び、**ETC2/ASTC** VRAM テクスチャ圧縮を有効にしてください。長い BGM はインポート設定またはプレイヤー設定で `PLAYBACK_TYPE_STREAM` にし、短い効果音は `Sample` のままにするとシングルスレッドでの音飛びを抑えられます。初回は約 30 MiB の `.wasm` ダウンロードに数秒かかるため、`options.onProgress` で読み込みバーを表示することをおすすめします（既定のタイムアウトは 120 秒です）。

**GDScript からカードの非公開 Lorebook、出力整形ルール、プロンプトを読めますか？**
読めません。Lorebook、プロンプト、出力整形ルールはすべてサーバー側で組み立てられます。ブラウザ内のブリッジは凍結されており、JSON 形式のコマンド、ステップ入力、状態スナップショットだけをやり取りし、生の `sdk`、`window.parent`、`postMessage` は GDScript に公開されません。

**自前の閉じるボタンで全画面ゲームを閉じたのにリソースが解放されません。**
`sdk.stage.close()` を直接呼ぶと `stage:close` イベントが届きません。`community/game-barrier` の閉じるボタンを使えば終了処理と WebGL の片付けまで自動で走ります。レイアウト変更時は `adapter.resize()` も呼んでください。
