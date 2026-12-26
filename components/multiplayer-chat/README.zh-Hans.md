# 多人联机聊天记录

维护多人房间里按序排列的聊天记录，在断线重连或晚加入时自动补齐漏掉的消息、标出断线后第一条未读分隔线（`firstUnreadSeq`）、区分系统与代打消息以免误举报真人，并提供与平台规则一致的安全网址链接工具。

这个组件只管理消息记录与辅助工具，不画任何画面；请直接按 `snapshot().messages` 绘制聊天界面。

**什么时候用**：需要房间群聊、等待室聊天或玩家对话记录的联机卡片，可完全独立使用。单人对话变量同步请用 `community/chat-state-sync`。

![多人联机房间里的群聊画面：按顺序显示角色与各位玩家的发言、私密提示，以及正在输入状态](media/cover.webp)

*多人联机房间里的群聊画面：按顺序显示角色与各位玩家的发言、私密提示，以及正在输入状态*

## 安装

```sh
hearthroom component add community/multiplayer-chat --dir my-game
hearthroom media manifest my-game
```

每张卡配置一次 `rules.json`（`pageMode: "sandbox"` 与 `game-launch` 规则）、`welcome.md`（加一行 `⟦hearthroom-game-launch⟧`）与 `assets/game/main.mjs`，改完更新素材清单并预览：

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

第一次使用 `hearthroom` 命令？请参考[安装指南](https://cli.hearthroom.club/guides/install/)。

## 最小示例

```js
export async function start({ sdk, use }) {
  const { createRoomChat, tokenizePlainTextLinks } = await use('multiplayer-chat');

  const chat = createRoomChat({ sdk, persist: false });

  sdk.stage.open('full');
  const root = sdk.stage.el();
  chat.subscribe((snap) => {
    root.textContent = snap.messages
      .map((m) => `#${m.seq} ${m.speaker}: ${m.text}`)
      .join('\n');
  });

  if (sdk.capabilities?.().rooms && sdk.room.info()) {
    await chat.send('大家晚上好！');
    console.log(tokenizePlainTextLinks('规则见 https://sukisuki.ai/guide', ['sukisuki.ai']));
  }
}
```

## API

### `createRoomChat(options)`

| 选项 | 默认 | 说明 |
|---|---|---|
| `sdk` | 必填 | 沙箱 SDK（需 `protocol >= 2` 且 `capabilities().rooms === true`）。 |
| `namespace` | `'chat'` | 消息命名空间（`DEFAULT_NAMESPACE`）。 |
| `persist` | `true` | 在联机房间中请传入 `false`（进房后的页面不能写入 `sdk.save`，以免房内对话混进或盖掉玩家平常的单人存档）。 |
| `maxMessages` | `500` | 内存保留消息上限。 |
| `isBlocked` / `filter` | — | 选填屏蔽判断与自定义消息过滤。 |

### 常用方法与导出

| 导出／方法 | 说明 |
|---|---|
| `snapshot()` | `{ roomCode, selfId, messages[], lastSeq, readSeq, unreadCount, firstUnreadSeq, roomEnded }`。 |
| `send(text, opts?)` | 真人发言一律经 `sdk.room.send({ text })` 发出，自动走平台审核、举报与拉黑。 |
| `sendAsLead(text, opts?)` | 仅主控可调用的系统或代打消息，由服务器验证 `m.lead === true`；设 `aiTakeover: true` 时 `reportableHuman` 为 `false`。 |
| `catchUp()` / `markRead(seq?)` | 重连后补齐遗漏消息并清除 `firstUnreadSeq`。 |
| `tokenizePlainTextLinks(text, ownHosts?)` / `extractUrlSpans(text, ownHosts?)` | 按平台房间文字规则找出纯文本里的网址，只把安全网址标成可点击链接。 |
| `subscribe(fn)` / `destroy()` | 订阅更新与释放监听器。 |

## 错误处理

| 错误码 | 原因与处理 |
|---|---|
| `NOT_IN_ROOM` | 尚未进房或房间已结束。 |
| `NOT_ALLOWED` | 非主控调用 `sendAsLead()`。 |
| `RATE_LIMITED` / `CONTENT_BLOCKED` | 触发限流或审核拦截；保留输入框草稿供玩家修改或稍后重试。 |

## 限制与常见问题

**发给主控的私密指令（`to: 'lead'`）会混进聊天记录吗？**
不会。即使在主控设备上，`multiplayer-chat` 也只收集聊天消息，不会把 `to === 'lead'` 的游戏操作或其他组件的内部数据（`data.$part`）混进对话串。

**房间里能把聊天记录写入 `sdk.save` 吗？**
不能。页面一旦进房，平台会停用该页的 `sdk.save` 写入，避免房间内容混进或盖掉玩家平常的单人存档；请在联机房间传入 `persist: false`。

**平常在线聊天时为什么 `firstUnreadSeq` 是 `null`？**
它只会在断线重连或晚加入补齐时指向第一条漏看的消息，方便画面画出「断线期间未读」分隔线，调用 `markRead()` 后清除。
