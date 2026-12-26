# 多人聯機等待室

朋友一起玩的卡片，開局前後需要的畫面都在這裡：開頭的兩顆按鈕、有座位和邀請的等待室、斷線時的提示、等人回來的倒數，以及離開時替你代打了什麼。座位與輪次由 `community/multiplayer-seats` 和 `community/multiplayer-turns` 管理，規則與遊戲畫面仍由你的卡片決定。

**什麼時候用：** 好幾個人在同一個房間玩的卡片。單人卡片不需要。

![等待室的三種畫面：剛開房、四位朋友入座準備開始，以及有人斷線正在重新連線。](media/cover.webp)

*等待室的三種畫面：剛開房、四位朋友入座準備開始，以及有人斷線正在重新連線。*

## 安裝

```sh
hearthroom component add community/multiplayer-lobby --dir my-card
hearthroom media manifest my-card
```

## 最小範例

```js
const { createRoomSeats } = await use('multiplayer-seats');
const { createRoomUi } = await use('multiplayer-lobby');
const seats = createRoomSeats({ sdk, count: 6 });
const ui = createRoomUi({ sdk, seats, capacity: 6, sizes: [6, 8, 12] });
ui.mount(document.querySelector('#before'), { title: '我的遊戲', onAlone: startAlone });
ui.mountStrip(document.querySelector('#strip'));
ui.subscribe((view) => { if (view.phase === 'play') showGame(); });
```

`#before` 放開局前的所有畫面，開局後會自己收起。`mountHold` 和 `mountRecap` 需要 `community/multiplayer-turns`。顏色與圓角跟著頁面，要換就設定 `--hr-room-*` 變數。

## 常見問題

**有人斷線時誰看得到？** 前三秒沒有人看得到。之後他自己會看到一行提示，朋友只看到他的頭像變淡。座位設定成隱藏在線狀態時，朋友的畫面完全不變。

**座位可以自己畫嗎？** 可以。`seatArt(seat, document)` 替每個座位回傳圖片位址或元素。

**開始後朋友還能加入嗎？** 可以，設定 `openSeats: true`，並提供自己的 `onStart` 與 `started`。
