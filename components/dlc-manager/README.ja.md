# ゲーム内 DLC 管理

`community/dlc-manager` は、カードに公開した自分の DLC をゲーム内に一覧表示し、プレイヤーがゲームを離れずにオン・オフを切り替えられるようにします。ページを読み込み直す前にゲームを保存し、読み込み後は元の画面に戻して、何が変わったかを伝えます。

一覧に出るのはカード作者自身の DLC だけで、プレイヤーが作った拡張パックは含まれません。用意された一覧をそのまま使うことも、状態と切り替えだけを使って画面を自作することもできます。

**使いどころ**：キャラクターパック、マップ、ストーリーなどの DLC を、プレイ中に見つけてもらいたいゲームに向いています。1つの DLC の中にある世界設定のパックを切り替えるだけなら、`sdk.workshop.packs` を使ってください。

![community/dlc-manager でゲームの設定画面に表示した DLC 一覧](media/preview.webp)

*`community/dlc-manager` でゲームの設定画面に表示した DLC 一覧*

## インストール

```sh
hearthroom component add community/dlc-manager --dir my-game
hearthroom media manifest my-game
```

ファイルは `assets/components/community/dlc-manager@<バージョン>/` に入ります。素材マニフェストで `dist/index.mjs` に `dlc-manager` のような短いキー名を付けておくと、更新時にコードを変えずに済みます。

## 最小サンプル

```js
const { createDlcManager } = await import(url('dlc-manager'));

const dlc = createDlcManager({
  sdk,
  beforeReload: () => (playing ? game.save.checkpoint() : true),  // ゲームを保存。失敗すると切り替えは行われない
  screen: () => currentScreen,                                    // 小さな JSON 値。読み込み後にそのまま返る
  onResume: (screen) => openScreen(screen),                       // DLC の切り替えで読み込み直した直後
});

await restoreGame();                                              // 自分のコード：先にセーブを読み込む
await dlc.load();

// 設定画面で：
const remove = dlc.render(document.querySelector('#dlc'));
```

## API

### `createDlcManager(options)`

| 引数 | 必須 | 説明 |
|---|---|---|
| `sdk` | はい | サンドボックスでは `sdk`、通常ページでは `window.stage` |
| `beforeReload({ id, on })` | はい | ゲームを保存します。例外を投げるか、`false` または `{ ok: false }` を返すと切り替えは行われません。プラットフォームが待つのは最大 5 秒です。ゲームを始める前は `game.save.checkpoint()` に保存するものがなく失敗を返すので、代わりに `true` を返してください |
| `screen()` | いいえ | 読み込み後に戻る画面を、小さな JSON 値で返します |
| `onResume(screen)` | いいえ | 読み込み直したページで一覧を読めたときに一度だけ呼ばれ、`screen()` の値を受け取ります |
| `words(item)` | いいえ | 公開した名前や紹介文が長いときに、代わりの `{ name, summary }` を返します。`summary: ''` で紹介文を表示しません |
| `locale`、`copy` | いいえ | 言語の指定と文言の変更。`copy: { title: '船団の補給' }` で見出しが変わります |
| `store` | いいえ | 読み込みをまたいで記録を残す `{ get, set, remove }`。Promise ではなく結果をそのまま返してください。初期値はこのタブの `sessionStorage` |

### メソッド

| メソッド | 説明 |
|---|---|
| `render(container, { heading? })` | 一覧を表示し、取り除くための関数を返します。`heading: false` で見出しを隠します |
| `load()` | 一覧を読み込みます。ページの開始時に呼びます。`render()` も内部で呼びます |
| `set(id, on)` | DLC を1つ切り替えます。クリック処理の中で直接呼んでください |
| `getState()`、`subscribe(listener)` | 現在の状態と変更の通知。`subscribe` は購読を解除する関数を返します |
| `dismiss()`、`dispose()` | 結果のお知らせを消す／すべての動作を止める |

作るのは 1 ページに 1 つで十分です。`render()` は何度でも呼べます。

### 状態

| 項目 | 説明 |
|---|---|
| `phase` | `loading`、`ready`、`error`。プラットフォームにこの機能がないときは `unsupported` |
| `scope` | `chat`：この会話だけが変わります。`new`：まだ会話がなく、これから始める会話に反映されます |
| `canChange` | ログインしていないときは `false` |
| `items` | `{ id, name, summary, coverUrl, rating, kinds, on, state, costs, reloads, confirm, locked }` |
| `busy` | 切り替え中は `{ id, on, reloading }` |
| `notice` | 直前の結果。`{ kind: 'changed', … }` または `{ kind: 'failed', key, … }` |

`createDlcCore` は `render()`、`locale`、`text` がないだけで、使い方は同じです。`DLC_TEXT` には 5 言語の文言が入っています。

## うまくいかないとき

何が起きたかは一覧がプレイヤーに伝えます。画面を自作する場合は `getState()` を読んでください。切り替えが断られると、`notice` は `{ kind: 'failed', key, … }` になります。通信が途切れた場合を除き、DLC は元のままです。

| 起きたこと | 見分け方 | 作者がすること |
|---|---|---|
| セーブに失敗した、または 5 秒を超えた | `key: 'save'` | `beforeReload` を確認します。5 秒以内に終え、保存できたら `false` を返さないでください |
| `set()` をクリックから直接呼んでいない | `key: 'gesture'` | クリックの処理の中で直接呼び、その前にほかの処理を待たないでください |
| AI が返信中、または前の切り替えが終わっていない | `key: 'busy_reply'`、`'busy_calls'`、`'busy_set'` | 何もしなくて大丈夫です。プレイヤーがあとで切り替えます |
| ログインしていない、または年齢を確認していない | `key: 'login'`、`'adult'` | 何もしなくて大丈夫です |
| 切り替えの途中で通信が途切れた | `key: 'network'` | 切り替わっている可能性があるため、失敗とは表示しないでください。次の `load()` が一覧を読み直して結果を確かめます |
| ページは読み込み直されたが、DLC が切り替わっていない | `key: 'unchanged'` | 何もしなくて大丈夫です。プレイヤーがもう一度試せます |
| 一覧を読み込めない | `phase: 'error'` | `render()` は「もう一度試す」を表示します。画面を自作する場合は `load()` をもう一度呼びます |
| ここでは切り替えが提供されていない | `phase: 'unsupported'` | ゲームはそのまま続けてください。一覧が会話ページのメニューの「拡張」を案内します |

## よくある質問

**スイッチのない DLC があるのはなぜですか？**
初めから加わるように設定した DLC は、会話を始めるまでオフにできません。それまでは、スイッチの代わりに理由を表示します。

**プレイ中のゲームに影響しますか？**
ページが読み込み直されるので、セーブからゲームを復元してください。DLC がキャラクターなどのデータを提供する場合は、ゲームの開始時に必要な分をゲームの状態へコピーしておきます。

**カードの見た目に合わせるには？**
一覧はカードの `--chat-*` の色を使います。スタイルは CSS レイヤーに入っているので、カード側で `.hr-dlc-row` などの `.hr-dlc-*` に書いた通常の CSS が優先されます。

**名前もカバーもない DLC がありますが、不具合ですか？**
いいえ。年齢を確認するまで、プラットフォームはこの2つを渡しません。一覧には 18 歳以上向けと表示され、オンにするときにプラットフォームが年齢確認を開きます。
