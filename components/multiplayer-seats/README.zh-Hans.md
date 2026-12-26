# 多人联机座位管理

管理多人房间里谁坐在哪一席、开局时要不要补齐空位、旁观者入座或预约下一局，以及真人离线后的代打、回来在下个回合接回控制权。组件只切换座位状态并通知卡片，不调用模型；代打座位怎么行动由卡片决定。

**什么时候用**：有固定或可调座位、需要补位、旁观入座，或是隐藏身份玩法不能让别人看出谁离线（`hiddenInfo: true`）的联机卡片。没有座位的纯群聊房间不需要，直接用 `community/multiplayer-chat` 即可。

![六人联机桌从房主开房、朋友陆续入座到全员到齐准备开始的座位状态](media/cover.webp)

*六人联机桌从房主开房、朋友陆续入座到全员到齐准备开始的座位状态*

## 安装

把组件加进既有的卡片文件夹：

```sh
hearthroom component add community/multiplayer-seats --dir my-game
hearthroom media manifest my-game
```

接着接好三个文件（每张卡只做一次）：

1. `rules.json`：若还没有，直接沿用下方最小示例；已有则加上 `game-launch` 规则并把 `pageMode` 设为 `sandbox`。
2. `welcome.md`：加一行 `⟦hearthroom-game-launch⟧`（玩家看不到）；其他备选开场也要加。
3. `assets/game/main.mjs`：照下方最小示例写入启动程序。

放好文件后更新素材清单并开本地预览：

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

第一次使用 `hearthroom` 命令？请参考[安装指南](https://cli.hearthroom.club/guides/install/)。

## 最小示例

**1. 创建卡片并安装组件。**

```sh
hearthroom game init my-game --engine dom --language zh-Hans
hearthroom component add community/multiplayer-seats --dir my-game
```

**2. 把 `my-game/rules.json` 换成标准 `game-launch` 沙箱规则。**

```json
{
  "pageMode": "sandbox",
  "cardFormat": "tavern",
  "mountLayer": "over",
  "rules": [
    {
      "id": "game-launch",
      "name": "启动游戏",
      "find": "⟦hearthroom-game-launch⟧",
      "enabled": true,
      "replace": "<script type=\"module\">\nconst manifest = /*hr:manifest*/{\"version\":1,\"assets\":{}}/*/hr:manifest*/;\nconst url = (key) => new URL(manifest.assets[key].url, location.origin).href;\nconst use = (name, file = 'dist/index.mjs') => import(url(Object.keys(manifest.assets).find((k) => k.includes('/' + name + '@') && k.endsWith('/' + file))));\nconst { start } = await import(url('game/main.mjs'));\nawait start({ sdk: window.sdk, manifest, url, use });\n</script>"
    }
  ]
}
```

**3. 创建 `my-game/assets/game/main.mjs`。**

```js
export async function start({ sdk, use }) {
  const { createRoomSeats } = await use('multiplayer-seats');

  const seats = createRoomSeats({
    sdk,
    count: 6,
    hiddenInfo: true,
    handback: 'next-turn',
  });

  sdk.stage.open('full');
  const root = sdk.stage.el();
  const render = (snap) => {
    root.textContent = snap.seats
      .map((s) => `${s.seatId}: ${s.kind === 'human' ? s.name : s.kind}`)
      .join(' | ');
  };
  seats.subscribe(render);

  if (sdk.capabilities?.().rooms && sdk.room.info()) {
    await seats.sit();
    await seats.lock({ aiFill: true });
  }
}
```

**4. 更新素材清单并预览。**

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

## API

### `createRoomSeats(options)`

| 选项 | 默认 | 说明 |
|---|---|---|
| `sdk` | 必填 | 沙箱 SDK（需 `protocol >= 2` 且 `capabilities().rooms === true`）。 |
| `count` | `6` | 未指定 `seatIds` 时的座位数。 |
| `seatIds` | `seat_1..N` | 自定义座位代号数组。 |
| `hiddenInfo` | `false` | 默认启用 `hideOffline: true` 并将房间在线状态限制为主控端可见。 |
| `hideOffline` | `hiddenInfo` | 不让其他玩家的 `snapshot()` 看出谁断线或正在代打。 |
| `aiFill` | `true` | `lock()` 时补成代打座位（`kind: 'ai'`）。 |
| `takeoverOnOffline` | `true` | 真人离线超过宽限时间后转为代打。 |
| `handback` | `'next-turn'` | `'next-turn'` 等主控调用 `applyReturns()` 才交还；`'immediate'` 回来即交还。 |
| `autoSeat` | `true` | 大厅未锁定时自动为新成员入座。 |
| `keyPrefix` | `'seats'` | 房间数据键前缀（`DEFAULT_KEY_PREFIX`）。 |

### 常用方法

| 方法 | 权限 | 说明 |
|---|---|---|
| `snapshot()` | 任何人 | 玩家安全视角（`seats[]`、`spectators[]`、`locked`、`selfSeat`、`selfTakeover`、`selfPendingReturn`、`selfNotice`、`nextRoundQueue`、`rematch`）。 |
| `leadState()` | 仅主控 | 主控端真实状态（非主控返回 `null`）。 |
| `subscribe(fn)` | 任何人 | 订阅状态变化，返回取消订阅函数。 |
| `sit(seatId?)` / `stand()` | 任何人 | 在未锁定大厅入座或离席。 |
| `lock({ aiFill? })` / `unlock()` | 房主／主控 | 锁定座位开局或在大厅解锁。 |
| `applyReturns()` | 仅主控 | 在安全回合边界交还回归玩家控制权。 |
| `queueForNextRound(want)` | 旁观者 | 预约或取消下一局入座排队。 |
| `wantRematch(want)` / `startRematch()` / `followRematch()` | 成员／房主 | 收集再来一局意愿、由房主开下一间房并带领成员跟进。 |
| `destroy()` | 任何人 | 移除监听与计时器。 |

## 错误处理

| 错误码 | 原因与处理 |
|---|---|
| `NOT_IN_ROOM` | 尚未进房或房间已结束，调用前先检查 `sdk.room.info()`。 |
| `NOT_ALLOWED` | 非主控调用 `applyReturns()`／`setTakeover()`，或非房主尝试开下一间房。 |
| `SEAT_TAKEN` / `SEAT_LOCKED` | 座位已被占用或已锁定，以最新 `snapshot()` 刷新画面即可。 |
| `CONFLICT` | 房间数据并发写入冲突，主控端会自动重试。 |

## 限制与常见问题

**开启 `hideOffline: true` 后，本人还看得到自己的座位已转为代打吗？**
看得到。`selfTakeover`、`selfPendingReturn` 与 `selfNotice` 仅写入本人的私人键，只对本人显示，不影响他人视角。

**中途主控断线换人接手，座位状态会丢吗？**
不会。新主控会自动从 `<keyPrefix>.lead` 接手原本的座位与代打状态，已锁定座位与代打状态保持不变。

**旁观者想参加下一局怎么处理？**
旁观者调用 `queueForNextRound(true)` 后，房主通过 `startRematch()` 开下一间房时，会按排队顺序优先安排入座。
