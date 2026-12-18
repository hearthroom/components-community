# 对话与规则状态同步

这个组件（`community/chat-state-sync`）负责把聊天流里的变量和卡片的程序规则账本保持同步，玩家回溯、开分支、重生回复或切换对话时，数值不会错位或打架。组件会自动读取 `variables.json`（卡片的聊天变量区，兼容普通对象与 MVU 格式）、`[status]` 区块（AI 回复里的结构化状态文本）与 `sdk.state` 中的模型字段，同时把血量、道具、任务进度这类确定性数值牢牢锁在程序端。锁定 `revision` 的历史分页读取、单钥匙 64 KiB 存档预算控制与换局写入排空，都由这个组件代管。

每个声明的字段只有一位所有者：标成 `'code'` 的字段只能通过程序（`applyOps` 或 `applyCodePatch`）改写，标成 `'model'` 的字段则跟随聊天流更新。AI 回复如果试图偷改 `'code'` 字段，这笔改写会被直接拦截并上报，程序账本不受影响。

**什么时候用**：适合以聊天为主的文字冒险、跑团或混合卡片——需要 AI 演戏，又要让程序规则（例如搭配 `community/rpg-sheet-kit`）在回溯、重生、开分支时同步还原。要做全页指令驱动的游戏，改用 `official/game-core`；要做视觉小说页面书签，改用 `community/adv-kit`；如果卡片只需要读聊天文字与 `variables.json`、没有确定性规则账本，就不需要这个组件。

![使用 community/chat-state-sync 运行的双轨状态同步示例画面](media/demo-preview.webp)

*使用 `community/chat-state-sync` 运行的双轨状态同步示例画面*

## 安装

```sh
hearthroom component add community/chat-state-sync --dir my-game
hearthroom media manifest my-game
```

文件会放在 `assets/components/community/chat-state-sync@<版本>/`。素材清单默认用路径当键名，建议给 `dist/index.mjs` 起个短键名（例如 `chat-state-sync`），以后升级组件就不必改代码。

## 最小示例

```js
const { createChatStateSync } = await import(url('chat-state-sync'));

const sync = createChatStateSync({
  sdk: window.sdk,
  schema: {
    hp: { owner: 'code', initial: 20, min: 0, max: 20, aliases: ['体力'] },
    clues: { owner: 'code', initial: () => [] },
    mood: { owner: 'model', initial: '平静', aliases: ['心情'] },
    location: { owner: 'model', initial: '古董店大厅', aliases: ['地点'] },
  },
  onViolation(v) {
    console.warn('拦截越权改写：', v.key, v.reason);
  },
});

sync.onChange((state, meta) => {
  renderHud(state, meta);
});

await sync.start();

// 用原子操作改程序字段，加上 idempotencyKey 防止重挂载重复扣血或重复拿道具：
sync.applyOps([
  { op: 'add', path: 'hp', delta: -4 },
  { op: 'push', path: 'clues', value: '铜钥匙', unique: true },
], { idempotencyKey: 'turn-drawer-trap' });
```

`url(key)` 从卡片的素材清单获取网址。

### 搭配 `community/rpg-sheet-kit`

```js
const { createRpgSheet, parseSheetOpsBlock } = await import(url('rpg-sheet-kit'));
const { createChatStateSync, createRpgSheetAdapter } = await import(url('chat-state-sync'));

const sheet = createRpgSheet(initialSheetData);
const sync = createChatStateSync({
  sdk: window.sdk,
  adapter: createRpgSheetAdapter(sheet, { field: 'sheet' }),
  schema: {
    sheet: { owner: 'code', initial: () => sheet.getSnapshot() },
    mood: { owner: 'model', initial: '平静', aliases: ['心情'] },
  },
});

await sync.start();

const parsed = parseSheetOpsBlock(aiReplyText);
sync.applyOps([
  ...parsed.ops,
  { op: 'item.consume', id: 'tonic', qty: 1 },
  { op: 'stat.adjust', id: 'san', delta: 6 },
  { op: 'quest.advanceStep', id: 'cellar' },
], { idempotencyKey: 'use-tonic-3' });

// 只含公开字段与角色表防剧透摘要（自动略过 private: true 字段）
const publicSlice = sync.getPublicState();
```

## API

### `createChatStateSync(options)`

创建绑定平台 SDK 与字段所有权表的时间轴状态同步器。

| 参数 | 必填 | 说明 |
|---|---|---|
| `sdk` | 是 | 游戏环境提供的 SDK 对象（`sdk.history`、`sdk.save`，可选 `sdk.state`） |
| `schema` | 是 | 字段所有权表，每个字段声明 `{ owner: 'code' \| 'model', initial, aliases?, min?, max?, private?, syncToState?, validate? }` |
| `adapter` | 否 | 通过 `createRpgSheetAdapter(sheet, opts?)` 创建的角色表桥接器 |
| `saveKey` | 否 | 存档桶使用的 `sdk.save` 键名，默认 `DEFAULT_SAVE_KEY`（`'chat_state_sync'`） |
| `maxBytes` | 否 | 存档桶字节上限，默认 `DEFAULT_MAX_BYTES`（`58000`） |
| `debounceMs` | 否 | 写入快照的防抖毫秒数 |
| `statusBlock` | 否 | 自定义 `[status]` 区块解析配置，填 `false` 则停用回复区块解析 |
| `onViolation` | 否 | 拦截到越权改写（例如 AI 回复试图改写 `'code'` 字段）时的回调 |

### 返回对象的成员

| 方法 | 说明 |
|---|---|
| `start()` | 先订阅 `sdk.history.onChange` 与 SDK 生命周期事件，再执行首次同步 |
| `syncNow()` | 锁定 `revision` 读取历史快照，重新对齐程序状态与模型状态 |
| `getState()` | 获取合并后的程序字段与模型字段副本 |
| `getCodeState()`、`getModelState()` | 分别只取 `'code'` 或 `'model'` 字段 |
| `getPublicState()` | 获取防剧透公开投影（略过 `private: true` 字段，有桥接角色表时调用 `sheet.getPublicSummary()`） |
| `getMeta()` | 获取同步元信息（`status`、`transition`、`revision`、`anchorOrder`、`bucketBytes`、`violationsCount` 等） |
| `applyOps(ops, opts?)` | 原子执行结构化操作（`set`、`add`／`delta`、`push`、`remove`、`merge`、`delete`、自定义 `opHandlers` 与 `rpg-sheet-kit` 操作），支持 `idempotencyKey` 与 `opOptions` |
| `applyCodePatch(patch, opts?)` | 直接修补 `'code'` 字段；拒绝 `'model'` 与未声明键名 |
| `ingestModelState(input)` | 手动导入普通／MVU 对象或含 `[status]` 区块的回复文本 |
| `checkpoint()`、`flush()` | 立即写入当前检查点，或排空在途的 `sdk.save` 写入 |
| `onChange(fn)` | 订阅状态或时间轴转换事件，返回取消订阅函数 |
| `dispose()` | 解除监听并安全排空当前所有权标记 |

### 独立工具函数

| 导出 | 说明 |
|---|---|
| `defineOwnership(schema)` | 校验单一所有者声明、别名与上下限，并拒绝私有卡片键名（`FORBIDDEN_PRIVATE_KEYS`） |
| `createRpgSheetAdapter(sheet, { field?, opOptions? })` | `community/rpg-sheet-kit` 零依赖桥接器；整批委派 `sheet.applyOps()` 并提供原子回滚与回溯／分支／重生自动还原 |
| `applyStateOps(state, ownership, ops, opts?)` | 纯函数原子操作求值器 |
| `readHistorySnapshot(history, opts?)` | 锁定 `revision` 的 `sdk.history.list` 分页读取器，含提交边界复核与 `HISTORY_STALE`／`HISTORY_LIMIT` 重试 |
| `createSnapshotStore(opts?)` | 单钥匙、64 KiB 预算内滚动淘汰的快照桶，含序列写入与换局排空 |
| `parseStatusBlock(text, opts?)`、`extractVariablesData(raw, opts?)` | `[status]` 区块与 `variables.json`（`plain`／`mvu`）解析器 |

## 常见问题

**AI 可以通过 `[status]` 区块或 `variables.json` 偷改 `'code'` 字段吗？**
不行。所有模型导入路径都会过白名单检查，越权字段会被直接丢弃并通知 `onViolation`，不会动到程序账本。

**玩家用 `archive.fork()` 开分支时，账本怎么继承母线进度？**
快照同时以哈希后的 `(conversation, message, contentVersion)` 与内容前缀 `chainHash` 索引。刚开出来的新分支还没有自己的快照时，会自动沿前缀继承母线检查点；而只共享开场白的全新开局不会误承旧局进度。

**玩家回溯或重生最新一轮 AI 回复时会发生什么？**
回溯会把程序账本还原到目标消息的快照并清掉过期的未来检查点；重生则会先退回上一轮快照，干净撤销作废回复所触发的操作，再吃进新回复的模型字段。

**这个组件会占用多少 `sdk.save` 钥匙和容量？**
只占 10 把 `sdk.save` 钥匙里的 1 把（默认 `chat_state_sync`），并把整个快照桶压在 `58000` 字节以内（64 KiB 平台上限内）。超预算时优先淘汰最久没玩的旧局，绝不淘汰当前活着的最新节点。

**它会读取卡片的私有设定，或把原始对话 ID 写进存档吗？**
不会。私有键名（`definition`、`lorebook`、`worldbook`、`regex`、`systemPrompt`、`secretTruth` 等）一律拒绝；所有对话与消息标识符写入前都会哈希化，且全程零 AI 调用。

**为什么脚本要通过素材清单加载？**
从素材清单加载，同一张游戏卡不管放在站内素材库还是 GitHub 托管都能正常跑。
