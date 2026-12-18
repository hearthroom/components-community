# 港ミニゲームテンプレート

このコンポーネント（`community/template-harbor`）は、`official/game-core` で作った完結済みのミニゲームです。プレイヤーは 6×6 の海で船を動かし、荷物を拾って港で売り、燃料が尽きる前に 10 コイン稼ぐと勝利します。プレイヤーは少しポイントを使って、AI が演じる港長に次の天気を決めてもらうこともできます。

読んでそのまま改造しやすいよう短くまとめています。コマンド、イベント、シード値によるランダム配置（リプレイで再現可能）、ゲームを止めない AI 呼び出し、AI が有効な返答を返せなかったときのルール側フォールバックを一通り確認できます。

**使いどころ**：最初のゲームカードの土台にしたいとき、AI の判断をターンに組み込む流れを見たいとき、エンジンや公開手順のテストにセーブ・復元・有料ステップを含む短いゲームが欲しいときに使います。サンプル用テンプレートなので、そのまま公開する完成作品ではありません。


![港長の天気予報が反映され、海が嵐になった状態](media/forecast.webp)

*港長の天気予報が反映され、海が嵐になった状態*

## インストール

```sh
hearthroom component add community/template-harbor --dir my-game
hearthroom media manifest my-game
```

インストール時に `official/game-core` も自動で入ります。画面を付けるには `official/engine-phaser`（2D）か `official/engine-three`（3D）を追加してください。どちらにもゲーム定義とシーンをまとめた `dist/templates/harbor.mjs` が同梱されています。

港長には追加 AI 呼び出し設定とツールが 1 つずつ必要です。
- `templates/contexts/harbormaster.json` とそのプリセットをカードの `contexts/` フォルダへコピーします。
- `templates/tools.json` のツールを `card.json` の `tools` に追加します。

## 最小サンプル

```js
const { createGame } = await import(url('core'));
const { harbor, harborScene } = await import(url('engine/harbor'));   // dist/templates/harbor.mjs
const { createPhaserAdapter } = await import(url('engine/adapter'));
const Phaser = (await import(url('engine/phaser'))).default;

const game = createGame(harbor, sdk, { assetManifest: MANIFEST });
await game.save.restore();          // セーブがないときはシーンが自動で新しく始めます
sdk.stage.open('full');
const adapter = createPhaserAdapter({ Phaser, sdk, scene: harborScene({ boatKey: 'boat', crateKey: 'crate' }) });
await adapter.mount(sdk.stage.el(), game);
```

ステータス欄、有料の天気予報、戻る案内まで含めた完全な起動例は、リポジトリ内の `cards/harbor/launch.mjs` を参照してください。

## API

### `dist/harbor.mjs` のエクスポート

| エクスポート | 説明 |
|---|---|
| `harbor` | `createGame` に渡す港ゲームの定義 |
| `SIZE`、`DOCK`、`GOAL` | 海の 1 辺（6）、港の座標、クリア目標（10 コイン） |
| `crateCells(state)` | 現在海に出ている荷物の位置一覧を返します |

### コマンド（Commands）

| コマンド | 発行元 | 引数と効果 |
|---|---|---|
| `start` | システム | 新しい海を作成：港に船を配置、燃料 30、荷物を配置 |
| `move` | プレイヤー | `{ dir: 'n' \| 's' \| 'e' \| 'w' }` で 1 マス移動。燃料 1 消費（嵐は 2）、霧では荷物 2 個まで |
| `dock` | プレイヤー | 港で荷物を売却（凪なら売値 2 倍）し、燃料を 4 回復 |
| `weather` | モデルまたはシステム | `{ kind: 'calm' \| 'fog' \| 'storm', line? }` で次の天気を決定（港長のセリフ付き可） |

天気予報ステップでは `harbormaster` に `weather` ツールを呼ばせます。ツールの引数形式が `weather` コマンドと同一のため、AI の返答もプレイヤー操作と同じくコアで検証されます。

### イベント（Events）

| イベント | 発生タイミング |
|---|---|
| `harbor:started` | 新しい海の準備が完了したとき |
| `boat:moved` | 船が 1 マス動いたとき |
| `crate:picked` | 荷物を 1 つ拾ったとき |
| `cargo:sold` | 港で荷物を売ったとき |
| `harbor:over` | 勝敗が決まったとき |
| `weather:changed` | 次の天気が更新されたとき |

## よくある質問

**天気予報ステップで勝手にポイントが減ることはありますか？**
ありません。プレイヤーが天気予報を実行したときだけ呼び出され、実際の使用量に応じて精算されます。実行前にポイント上限の確認ダイアログで操作を止めないでください。

**AI が不正な形式を返したとき、ゲームが止まりませんか？**
止まりません。有効な返答が得られない場合は、現在のコイン数に応じてルール側が天気を切り替え、プレイを続けられます。

**この会話で追加 AI 呼び出しが使えないときはどうなりますか？**
このテンプレートは追加 AI 呼び出しを使います。`community/game-barrier` を組み合わせていれば、「今は遊べません」の案内画面と会話へ戻るボタンが表示されます。

**サンプル内の UI 文言はそのまま公開できますか？**
`cards/harbor/launch.mjs` の文言は英語と繁体字の仮テキストです。公開するカードでは自分の文言に差し替えてください。
