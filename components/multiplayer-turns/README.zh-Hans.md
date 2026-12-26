# 多人联机回合与倒计时

管理多人房间里的轮流行动与同时选择，提供全房对齐的倒计时（`sdk.room.now()`）、超时自动默认动作、更换主控时不重新计时、不重复结算、离线期间个人回顾（`myMissedSteps`），以及无真人操作自动暂停保护。

这个组件只管回合节奏与结算，不画任何画面；需要倒计时条与离线摘要画面可搭配 `community/multiplayer-lobby`，或直接按 `snapshot()` 自行绘制。

**什么时候用**：有计时发言、同时投票、秘密选择，或有代打座位需要在无人操作时自动暂停的联机卡片。没有回合与倒计时的纯群聊房间不需要，直接用 `community/multiplayer-chat` 即可。

![多人联机夜晚回合在不同身份视角下的倒计时提示，显示轮到你行动与时间到自动处理前的剩余秒数](media/cover.webp)

*多人联机夜晚回合在不同身份视角下的倒计时提示，显示轮到你行动与时间到自动处理前的剩余秒数*

## 安装

```sh
hearthroom component add community/multiplayer-turns --dir my-game
hearthroom media manifest my-game
```

每张卡配置一次 `rules.json`（`pageMode: "sandbox"` 与 `game-launch` 规则）、`welcome.md`（加一行 `⟦hearthroom-game-launch⟧`）与 `assets/game/main.mjs`，改完更新素材清单并预览：

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

第一次使用 `hearthroom` 命令？请参考[安装指南](https://cli.hearthroom.club/guides/install/)。

## 最小示例

**1. 创建卡片并安装组件。**

```sh
hearthroom game init my-game --engine dom --language zh-Hans
hearthroom component add community/multiplayer-turns --dir my-game
```

**2. 创建 `my-game/assets/game/main.mjs`（配合标准 `game-launch` 规则）。**

```js
export async function start({ sdk, use }) {
  const { createRoomTurns } = await use('multiplayer-turns');

  const turns = createRoomTurns({
    sdk,
    secretPicks: true,
    defaultAction: () => ({ choice: 'pass' }),
    onStepComplete: (res) => console.log('本步结算：', res),
  });

  sdk.stage.open('full');
  const root = sdk.stage.el();
  turns.subscribe((snap) => {
    const sec = Math.ceil((snap.remainingMs?.() ?? 0) / 1000);
    root.textContent = `第 ${snap.stepId ?? '-'} 步 · ${snap.status} · 剩余 ${sec} 秒 · 错过 ${snap.myMissedSteps.length} 步`;
  });

  if (sdk.capabilities?.().rooms && sdk.room.info() && sdk.room.lead.get()?.self) {
    const self = sdk.room.info().self;
    await turns.startStep({
      mode: 'simultaneous',
      actors: [{ id: 'p1', memberId: self }, { id: 'p2', memberId: null }],
      durationMs: 30_000,
    });
  }
}
```

## API

### `createRoomTurns(options)`

| 选项 | 默认 | 说明 |
|---|---|---|
| `sdk` | 必填 | 沙箱 SDK（需 `protocol >= 2` 且 `capabilities().rooms === true`）。 |
| `hiddenInfo` | `false` | 默认开启 `hideOffline: true`，不让其他玩家看出谁超时或代打。 |
| `secretPicks` | `false` | 结算前隐藏已提交选择（同时默认 `hideSubmitted: true`）。 |
| `defaultAction` | `() => null` | 超时时由主控应用的默认动作。 |
| `idleRoundsBeforePause` | `1` | 连续几轮无真人操作后提示并暂停（`null`/`0` 关闭）。 |
| `idlePromptMs` | `15000` | 无人操作提示倒计时毫秒数。 |
| `onStepComplete` | — | 每步结算完成回调。 |
| `keyPrefix` | `'turns'` | 房间数据键前缀（`DEFAULT_KEY_PREFIX`）。 |

### 常用方法

| 方法 | 权限 | 说明 |
|---|---|---|
| `snapshot()` | 任何人 | 玩家安全视角（`stepId`、`status`、`deadlineAt`、`remainingMs(at?)`、`canSubmit`、`myMissedSteps`、`idleStatus`、`paused`、`canResume`）。 |
| `leadState()` | 仅主控 | 主控端真实状态（非主控返回 `null`）。 |
| `startStep(spec)` | 仅主控 | 启动 `'sequential'` 或 `'simultaneous'` 步骤；暂停中抛 `ROOM_PAUSED`。 |
| `submit(action, opts?)` | 行动玩家 | 经 `to: 'lead'` 提交本人选择。 |
| `submitForAi(actorId, action, opts?)` | 仅主控 | 替代打座位提交选择；暂停中抛 `ROOM_PAUSED`。 |
| `updateActorOwner()` / `completeRound()` | 仅主控 | 步骤中途换手与回合边界闲置评估。 |
| `resume()` | 房内任何人 | 解除闲置提示或暂停，不显示是谁点的。 |
| `clearRecap()` / `reset()` / `tick()` / `subscribe(fn)` / `destroy()` | 依功能 | 清理回顾、重置、推进、订阅与销毁。 |

## 错误处理

| 错误码 | 原因与处理 |
|---|---|
| `NOT_IN_ROOM` | 尚未进房或房间已结束，调用前检查 `sdk.room.info()`。 |
| `NOT_ALLOWED` | 非主控调用 `startStep()`、`submitForAi()` 或 `completeRound()`。 |
| `ROOM_PAUSED` | 暂停中调用 `startStep()` 或 `submitForAi()`；等待 `resume()`。 |

## 限制与常见问题

**主控在倒计时结束前断线，会重算时间或结算两次吗？**
不会。新主控沿用共享房间时钟中的同一个 `deadlineAt`，并确保只结算一次，不会重置也不会重复执行。

**玩家按下提交的瞬间断线，连回来时已经过期怎么办？**
主控已按超时或代打结算该步，并把 `{ reason: 'missed-deadline', lateSubmit: true, attemptedAction }` 写进该玩家的私人 `myMissedSteps`，画面可据此提醒他这一步没赶上。

**卡片若直接用 `sdk.room.send` 提交真人操作该怎么设？**
请传入 `idleRoundsBeforePause: null`，避免被误判为无真人操作而暂停。
