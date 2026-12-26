# オンラインマルチの待合室

友だちと遊ぶカードに必要な、ゲーム前後の画面をまとめたものです。最初の二つのボタン、席と招待のある待合室、再接続中の表示、戻りを待つカウントダウン、離れていた間の代行内容を表示します。席と手番は `community/multiplayer-seats` と `community/multiplayer-turns` が管理し、ルールとゲーム画面はカード側で決めます。

**使う場面：** 複数人が同じルームで遊ぶカード。ひとり用のカードには不要です。

![待合室の三つの画面。ルームを開いた直後、四人が席に着いた状態、そして再接続中の表示です。](media/cover.webp)

*待合室の三つの画面。ルームを開いた直後、四人が席に着いた状態、そして再接続中の表示です。*

## インストール

```sh
hearthroom component add community/multiplayer-lobby --dir my-card
hearthroom media manifest my-card
```

## 最小の例

```js
const { createRoomSeats } = await use('multiplayer-seats');
const { createRoomUi } = await use('multiplayer-lobby');
const seats = createRoomSeats({ sdk, count: 6 });
const ui = createRoomUi({ sdk, seats, capacity: 6, sizes: [6, 8, 12] });
ui.mount(document.querySelector('#before'), { title: 'マイゲーム', onAlone: startAlone });
ui.mountStrip(document.querySelector('#strip'));
ui.subscribe((view) => { if (view.phase === 'play') showGame(); });
```

`#before` にはゲーム開始前の画面がすべて入り、始まると自動で隠れます。`mountHold` と `mountRecap` には `community/multiplayer-turns` が必要です。色と角丸はページに合わせて決まり、`--hr-room-*` 変数で変更できます。

## よくある質問

**接続が切れたことは誰に見えますか？** 最初の三秒は誰にも見えません。そのあと本人の画面に一行表示され、友だちにはアイコンが薄く見えます。オンライン状態を隠す設定なら、友だちの画面は変わりません。

**席の見た目は自分で描けますか？** はい。`seatArt(seat, document)` で席ごとに画像のアドレスか要素を返します。

**開始後も参加できますか？** `openSeats: true` と、自分の `onStart`、`started` を指定してください。
