# Godot 4 エンジン

Godot から Web 向けに書き出したゲームをカードで遊べます。GDScript でシーンの描画と入力を扱い、ルールや AI ターン、セーブは `official/game-core` に任せます。

**こんなときに** — Godot 4.3 以降で GDScript と互換性レンダラーを使い、シングルスレッドで書き出す場合に適しています。JavaScript だけで作るなら Web ゲームローダーも使えます。

![Lantern Pier · Godot 4.8](media/preview.webp)

*Chrome でプレイした Lantern Pier（1600 × 900）。AI の応答とセーブはローカルプレビューのシミュレーションです。スマートフォン実機では未検証です。*

## インストール

[Godot 標準版](https://godotengine.org/download/)、同じバージョンの Web エクスポートテンプレート、[Hearthroom CLI](https://cli.hearthroom.club/guides/install/)、[Node.js](https://nodejs.org/) を用意し、空のフォルダーから始めます。

**1. コンポーネントを追加し、カードの外にプロジェクトをコピーする**

```sh
hearthroom card init my-game --language ja
hearthroom component add community/engine-godot@1.2.0 --dir my-game
```

Godot で開くのはコピーした方です。隠しフォルダー `.author` は素材一覧に入りません。macOS の Finder では **Command + Shift + .** で表示できます。次のどちらかでコピーしてください。

```sh
test ! -e godot-project && cp -R my-game/assets/components/community/engine-godot@1.2.0/.author/templates/starter/godot godot-project
```

Windows PowerShell

```powershell
if (!(Test-Path godot-project)) { Copy-Item -Recurse 'my-game/assets/components/community/engine-godot@1.2.0/.author/templates/starter/godot' 'godot-project' }
```

**2. Lantern Pier を書き出す**

`godot-project/project.godot` を開き、「エディター → エクスポートテンプレートの管理」でテンプレートを入れます。プロジェクト内に `build` を作成し、「プロジェクト → エクスポート」で Web を選び、**Thread Support** をオフにして `build/game.html` に書き出します。`godot` コマンドが使える場合は元のフォルダーで次の方法でも実行できます。

```sh
mkdir -p godot-project/build
godot --headless --path godot-project --export-release Web build/game.html
```

**3. 新しいカードにゲームを組み込む**

[setup-lantern.mjs](https://github.com/hearthroom/components-community/blob/main/components/engine-godot/templates/starter/setup-lantern.mjs) の **Download raw file** からファイルを取得し、`my-game` と同じ階層に保存します。スクリプトは一度だけ実行します。ローダー、WASM、PCK、生成された音声 worklet が `my-game/assets/godot/` にコピーされ、固定したバージョンの両コンポーネントにつながります。HTML はプロジェクト側に残します。

```sh
node setup-lantern.mjs
hearthroom media manifest my-game
hearthroom game check my-game --offline
hearthroom card check my-game
```

**4. カードをプレビューする**

```sh
hearthroom game preview my-game --serve
```

端末に表示された URL を開き、**Step North**（N）、**Ask Oracle (AI)** の順に押します。銀色の魚が出るのは模擬応答で、クレジットは消費しません。**Checkpoint**（S）を押し、**Saved** が出たら再読み込みして進行状況を確認します。**End Run** で終了します。

**5. 非公開で試す**

ゲームカードを送信できるのはテスト対象のアカウントだけです。「見つかりません」と出たら対象か確認するか、[公開のお知らせ](https://sukisuki.ai/updates)をお待ちください。ログイン後、`hearthroom card push my-game --dry-run` でカードの設定を確認してから `hearthroom card push my-game` で送信します。[料金と共有方法（英語）](STARTER-CARD.md)

## 最小構成の例

自作のプロジェクトでは `.author/addons/hearthroom` を `res://addons/hearthroom` にコピーしてプラグインを有効にします。素材一覧の `engine/godot` にインストール済みの `dist/index.mjs` を割り当てます。同時に書き出したファイルを使い、生成されなかった worklet の項目は省きます。以下はサンプルの game と SDK を使う例です。

```js
const { createGodotAdapter } = await import(game.assets.url('engine/godot'));
const adapter = createGodotAdapter({ sdk, files: {
  loader: 'godot/game.js', wasm: 'godot/game.wasm', pck: 'godot/game.pck',
  worklet: 'godot/game.audio.worklet.js',
  positionWorklet: 'godot/game.audio.position.worklet.js'
} });
sdk.stage.open('full');
await game.save.restore();
await adapter.mount(sdk.stage.el(), game);
```

```gdscript
func _on_step_pressed() -> void:
    Hearthroom.dispatch("step", {"direction": "north"})

func _on_ai_pressed() -> void:
    Hearthroom.run_turn([{"step": "ask_oracle"}])
```

## API

| JavaScript | GDScript |
| --- | --- |
| `game.state` / `game.turnNo` | `Hearthroom.get_state()` / `get_turn_no()` |
| `game.dispatch(cmd, args)` | `Hearthroom.dispatch(cmd, args)` → `events_received` |
| `game.turn.run(steps)` | `Hearthroom.run_turn(steps)` → `turn_step`, `turn_completed` |
| `game.save.checkpoint()` / `restore()` | `Hearthroom.checkpoint()` / `restore()` → `save_result` |
| `adapter.rebuild(state)` | `state_rebuilt` |
| `adapter.pause()` / `resume()` / `setMuted(bool)` | `paused_changed` / `muted_changed` |

進捗は `options.onProgress(loaded, total)` で受け取ります。`options.loadTimeoutMs` の初期値は 120000 ミリ秒です。レイアウト変更後は `adapter.resize()`、独自の操作で閉じる前は `adapter.unmount()` を呼びます。

## よくある質問

**画面が空のままです**

`webgl2_unsupported` なら WebGL 2 対応のブラウザーでハードウェアアクセラレーションを有効にします。`threads_unsupported` なら Thread Support をオフにして書き出し直します。C# は非対応です。

**読み込めないときは？**

`asset_missing` は表示された素材キーを、`loader_timeout` はローダーのパスと通信状態を確認してください。同じビルドのファイル一式に入れ替え、`hearthroom media manifest my-game` を実行します。上限は 1 ファイル 100 MiB です。

**更新が止まるのはなぜ？**

インストール先でプロジェクトを開くと `.godot` キャッシュができます。変更を残すため、バージョン別フォルダーごとカードの外へ移し、`hearthroom component restore my-game` を実行してから更新します。以降はコピーだけを編集します。

**「conflicting sources for game-core」と出たら？**

1.0.1 以前からの更新では、カードをバックアップし、まず `community/engine-godot` を削除します。他の依存がなければ `community/game-core` を削除し、新版を追加します。`official/game-core` が一緒に入ります。起動ルールの素材キーも更新します。

**スマートフォンでの注意点は？**

実機でタッチ、タップ後の音、再読み込みを試します。メモリ不足ならテクスチャを小さくします。エディターでは模擬動作になるので、Web プレビューで操作を確かめてください。

**プレイヤーが画面を閉じたあと、どうやって戻りますか？**
入力欄の上に「ゲームに戻る」ボタンが出ます。押すとステージが開き、今の状態からシーンを描き直すので、進行状況は失われません。別の会話に切り替えると、エンジンのボタンは消えます。`community/game-barrier` を使うカードでは、会話を切り替えた後も、そちらのボタンだけが表示されます。カードに独自の入口がある場合や、ステージが閉じたときに自分で `adapter.unmount()` を呼ぶ場合は、`returnEntry: false` を渡してください。「ゲームに戻る」を押したときはシーンだけがもう一度作られ、`await adapter.mount()` より後のコードは再実行されません。ゲームに入るたびに必要な処理はシーンの `_ready()` に書いてください。

**1.1.0 から更新するとき、変更は必要ですか？**
カードに独自の入口がある場合は、更新時に `returnEntry: false` を付けてください。付けないと入口が 2 つ出ます。ほかのカードは変更不要です。
