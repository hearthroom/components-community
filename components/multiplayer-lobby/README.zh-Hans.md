# 多人联机等待室

朋友一起玩的卡片，开局前后需要的画面都在这里：开头的两个按钮、有座位和邀请的等待室、断线时的提示、等人回来的倒计时，以及离开时替你代打了什么。座位与轮次由 `community/multiplayer-seats` 和 `community/multiplayer-turns` 管理，规则与游戏画面仍由你的卡片决定。

**什么时候用：** 好几个人在同一个房间玩的卡片。单人卡片不需要。

![等待室的三种画面：刚开房、四位朋友入座准备开始，以及有人断线正在重新连接。](media/cover.webp)

*等待室的三种画面：刚开房、四位朋友入座准备开始，以及有人断线正在重新连接。*

## 安装

```sh
hearthroom component add community/multiplayer-lobby --dir my-card
hearthroom media manifest my-card
```

## 最小示例

```js
const { createRoomSeats } = await use('multiplayer-seats');
const { createRoomUi } = await use('multiplayer-lobby');
const seats = createRoomSeats({ sdk, count: 6 });
const ui = createRoomUi({ sdk, seats, capacity: 6, sizes: [6, 8, 12] });
ui.mount(document.querySelector('#before'), { title: '我的游戏', onAlone: startAlone });
ui.mountStrip(document.querySelector('#strip'));
ui.subscribe((view) => { if (view.phase === 'play') showGame(); });
```

`#before` 放开局前的所有画面，开局后会自己收起。`mountHold` 和 `mountRecap` 需要 `community/multiplayer-turns`。颜色与圆角跟着页面，要换就设置 `--hr-room-*` 变量。

## 常见问题

**有人断线时谁看得到？** 前三秒没有人看得到。之后他自己会看到一行提示，朋友只看到他的头像变淡。座位设置成隐藏在线状态时，朋友的画面完全不变。

**座位可以自己画吗？** 可以。`seatArt(seat, document)` 为每个座位返回图片地址或元素。

**开始后朋友还能加入吗？** 可以，设置 `openSeats: true`，并提供自己的 `onStart` 与 `started`。
