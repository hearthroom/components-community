# 多 AI 独立记忆

这个组件（`community/multi-context-table`）让你把好几位 AI 角色放到同一张桌上轮流发言和行动，而且每个人只知道自己该知道的事。不管是狼人杀的狼队夜聊、拍卖会的底价、谈判桌上的私下条件，还是宫斗剧里的暗线盘算，都不会串戏，也不会漏给其他座位看到；对局结束后，还能逐席摊开每位 AI 当下的记忆和想法做复盘。

在底层，每位 AI 角色各自绑定独立的对话 context（`history: "append"`）和按局次隔开的 `instanceKey`，轮到它时只会收到自己频道白名单内的新事件。整张桌子的状态都是纯 JSON，可直接存进 `community/game-core` 的游戏状态并在命令的 `apply(draft)` 里原地更新，完整支持存档还原与回放。这个组件不含画面，也不会发起外部网络请求。

**什么时候用**：只要卡片里有两位以上 AI 角色需要各自保有秘密、分阵营私聊、轮流决策或局末复盘，就安装这个组件；可搭配 `community/game-core`、`community/game-turn-ux` 与 `community/ai-player-roster` 使用。如果整张卡所有信息都公开、或只有单一共用 AI 对话，就不需要安装。

![使用 community/multi-context-table 让各席 AI 接收公开事件并各自保留独立私密记忆](media/cover.webp)

*使用 `community/multi-context-table` 让各席 AI 接收公开事件并各自保留独立私密记忆*

## 安装

```sh
hearthroom component add community/multi-context-table --dir my-game
hearthroom media manifest my-game
```

安装时会一并带入 `community/game-core`。跑完第二行后，在素材清单里给 `dist/index.mjs` 取个短键名（例如 `table`）。

## 最小示例

```js
const {
  createTableState,
  attachTable,
  defineTableStep,
  deriveRunId,
  validateSeatTarget,
  assertAllStepsIsolated,
} = await import(url('table'));

const def = {
  id: 'werewolf-demo',
  saveVersion: 1,
  requires: ['contexts', 'cardTools', 'saves'],
  initial(seed) {
    const table = createTableState({
      runId: deriveRunId(seed, 1),
      seats: [
        { seatId: 'seat_1', isHuman: true, channels: ['public'], label: '你' },
        { seatId: 'seat_2', isHuman: false, contextId: 'ai_1', channels: ['public', 'private:seat_2'], label: '预言家' },
        { seatId: 'seat_5', isHuman: false, contextId: 'ai_4', channels: ['public', 'wolves', 'private:seat_5'], label: '狼人' },
      ],
    });
    return { round: 1, matchNo: 1, seed, table };
  },
  project(state) {
    return attachTable(state.table).publicView();
  },
  commands: {
    begin_turn: {
      description: 'Bind the acting AI seat before running its step',
      schema: { type: 'object', required: ['actor'], additionalProperties: false, properties: { actor: { type: 'string' } } },
      sources: ['system'],
      apply(draft, args) {
        attachTable(draft.table).beginSeatTurn(args.actor);
        return [{ type: 'turn:bound', actor: args.actor }];
      },
    },
    night_act: {
      description: 'Record the active AI seat night decision',
      schema: { type: 'object', required: ['target'], additionalProperties: false, properties: { target: { type: ['string', 'null'] }, privateNote: { type: 'string' } } },
      sources: ['model'],
      apply(draft, args, ctx) {
        const t = attachTable(draft.table);
        const actor = t.requireActiveSeat();
        const allowed = t.getAliveSeats().map((s) => s.seatId);
        const checked = validateSeatTarget(args.target, allowed, {
          selfSeatId: actor,
          excludeSelf: true,
          rng: ctx.rng,
        });
        if (args.privateNote) {
          t.pushThought(actor, { round: draft.round, phase: 'night', text: args.privateNote, target: checked.target });
        }
        t.endSeatTurn({ advanceCursor: true });
        return [{ type: 'night:acted', seatId: actor }];
      },
    },
    night_fallback: {
      description: 'Fallback on failed AI turn without advancing the cursor',
      schema: { type: 'object', additionalProperties: false, properties: {} },
      sources: ['system'],
      apply(draft, _args, ctx) {
        const t = attachTable(draft.table);
        const actor = t.getActiveSeat();
        if (actor) {
          validateSeatTarget(null, t.getAliveSeats().map((s) => s.seatId), { selfSeatId: actor, excludeSelf: true, rng: ctx.rng });
        }
        t.endSeatTurn({ advanceCursor: false });
        return [{ type: 'night:fallback', seatId: actor }];
      },
    },
  },
  steps: {
    wolf_night: defineTableStep({
      context: 'ai_4',
      tool: 'night_act',
      purpose: 'wolf_night',
      extraVars: (state) => ({ round: state.round }),
      fallback: () => ({ name: 'night_fallback', args: {} }),
    }),
  },
};

assertAllStepsIsolated(def.steps);

// 搭配 community/game-turn-ux 执行回合：
game.dispatch('begin_turn', { actor: 'seat_5' }, { source: 'system' });
const table = attachTable(game.state.table);
await turnUx.execute([table.buildTurnStep('seat_5', { step: 'wolf_night' })]);
```

## 输入方式与提示缓存

- **增量（默认，`input: 'delta'`）**：context 设 `history: "append"`，每次只发这席还没看过的事件，平台保留这席自己的历史。
- **快照（`input: 'snapshot'`）**：context 设 `history: "none"`，每次发这席本局看得到的完整记录。座位要用好几种工具（夜间行动、发言、投票）时建议用这个：平台每次只带当步的工具，增量历史在换工具时就接不上缓存。

- **卡片流（`input: 'channel'`，1.4.0，搭配 `community/game-core` 1.3.0）**：桌子把事件记进这段对话的卡片流，每个 AI 席的记忆都放在平台上：存档里没有整局的副本，桌子不做摘要也不丢弃，读取存档就能让每一席回到那个时间点。见[卡片流](#卡片流)。

快照输入由组件排成 `brief`（整局不变：身份、人设、规则）、`chronicle`（可见事件，只往后加）、`now`（每回合变的：任务、存活席位、`unseen` 新事件数）。平台发送前会把输入的键名排序，这三个顶层键刚好依序排列，作者的键都包在里面，不会挤到前面；同一席下一次请求的开头与上一次相同，支持提示缓存的线路就按缓存价计费。旧事件被淘汰时，记录开头每 24 条才移动一次，`now.olderOmitted` 会标示。作者不需要另外设置。

```js
steps[`speak_${ctx}`] = defineTableStep({
  context: ctx, tool: 'day_speak', purpose: 'An AI seat speaks', input: 'snapshot',
  brief: (s, _input, { seatId }) => ({ role: s.roles[seatId], persona: s.personas[seatId] }),
  now: (s) => ({ task: 'speak', day: s.day }),
});
```

## 卡片流

用 `createTableState({ runId, seats, channel: true })` 创建桌子，并在游戏定义里加上 `channel: tableChannel()`。每次 AI 调用前，`game-core` 会把流里还没有的事件写进去；存档、读取、开新局与删除时，则分别固定、还原、清空或释放这段流。宿主没有卡片流时（`sdk.capabilities().channels` 为 false），该步骤会退回 `withoutChannel`（默认 `'delta'`）。

- 每个 AI 席都要有自己的 `contextId`（一席一份声明，不可是 `public`），并在读取与开新局之间保持同一个 instance。流式桌最多容纳 16 个 AI 席。
- 写入当下所有 AI 席都看得到的事件，audience 是 `["public"]`；其他事件则带上看得到它的 AI 席的 context id。所以每席的声明是 `history: { from: "channel", select: { audience: ["public", "<its id>"] }, render: "{{text}}" }`，搭配 `assembly: "platform"`，不要加 `fold`。
- 每条事件的文字是 `row`（默认 `defaultChronicleRow`）生成的一行 JSON，或 `row` 返回的字符串，并截断在 2,048 字节。
- `table.pushBrief(seatId, brief)` 以一条私有事件把这席本局的身份与人设交给它；brief 不会被淘汰，所以全新的流会再收到一次。
- `resetRun` 开始下一局，流也跟着重新开始。读取存档时，请按示例在定义中加上 `branch`：宿主没有卡片流时，`rotate: !channels` 仍会让各席换上新的 instance。
- 桌子自己的 `events` 仍用来画界面和判规则（`publicView`、`getVotes`），照 `limits` 运作；它们不再是各席的记忆。它们仍会经过桌子发出：在下一次 AI 调用前就被淘汰的事件不会进到流里，文字也会截断在 `maxTextChars`（默认 240）。请设置 `limits`，让两次 AI 调用之间的整回合都放得下，例如玩家发言 500 字时用 `{ maxTextChars: 600, maxStateBytes: 48000 }`。
- 平台不会压缩流历史：某席的历史超出 `contextBudget` 时，会在扣费前被拒绝（`game-core` 会把该行标成 `reason: 'context_full'`）。请按最长的一局设置 `contextBudget`。
```js
const definition = {
  // ...
  initial: (seed) => ({ table: createTableState({ runId: deriveRunId(seed), seats, channel: true }) }),
  channel: tableChannel({ row: (e) => `D${e.round} ${e.phase} ${e.from}: ${e.text}` }),
  branch: (state, { execution, channels }) => {
    attachTable(state.table).branchRun(deriveRunId(execution), { rotate: !channels });
    return state;
  },
  steps: {
    speak_ai_1: defineTableStep({ seatId: 's3', context: 'ai_1', tool: 'day_speak', purpose: 'speak',
      input: 'channel', now: (s) => ({ task: 'speak', day: s.day }) }),
  },
};
```

## API

### 创建与挂载状态

| 函数 | 说明 |
|---|---|
| `createTableState({ runId, seats, limits?, channel? })` | 创建纯 JSON 的 `TableState`，可直接放在 `game-core` 的 `initial(seed)`；`channel: true` 表示记进卡片流 |
| `attachTable(tableState)` | 直接挂载到已有 `TableState` 或命令 `apply(draft)` 的可变草稿上操作 |
| `createMultiContextTable(configOrState)` | 传入配置创建独立实例，或传入已有 `TableState` 直接挂载 |
| `restoreMultiContextTable(snapshot)` | 深拷贝并校验已存档的 `TableSnapshot`（检查座位、游标与私密频道名单），返回新的操作对象 |

### 回合桌方法

| 成员 | 说明 |
|---|---|
| `pushEvent(event)` | 写入事件（`round`、`phase`、`channel`、`speaker`、`text`，选填 `kind`、`target`、`visibleTo`、`action`），并在写入时锁定可见席位 |
| `pushBrief(seatId, brief)` | 流式桌：这席本局的私有 brief（对象或字符串，最多 2,048 字节），不会被淘汰 |
| `channelOutbox(afterSeq, { row?, at? })` | 流式桌：桌上 seq 在 `afterSeq` 之后的事件，转成 `sdk.channel.append` 的事件，并附 `seqs`、`ids`、`through` 与 `tail`；`stale` 表示桌子已不再持有 `at` 所指的那一行（另一局或状态被替换）。`game-core` 通过 `tableChannel()` 调用它 |
| `pushThought(seatId, { round, phase, text, target?, action? })` | 写入只属于 `seatId` 的每夜盘算（锁定 `private:<seatId>`），永不进入其他座位的增量或复盘 |
| `recordVote({ round, phase?, voter, target, text?, privateReason? })` | 写入公开投票（`voter -> target`，弃票为 `null`；目标是否存活请先用 `validateSeatTarget` 校验），并可附带只给投票者本人看的私密理由 |
| `getVotes(round?)` | 获取指定轮次（省略则取全部轮次）的公开投票列表 `[{ seq, round, phase, voter, target, text }]` |
| `getVisibleDelta(seatId)` | 获取 `seatId` 自上次游标后新增的可见事件（已出局座位返回空数组） |
| `recordTurnCursor(seatId, lastSeenSeq, { source })` | 单调推进 `seatId` 的已读游标并限制在可见范围内；`source` 为必填，仅在 `source === 'model'` 时推进 |
| `beginSeatTurn(seatId)`、`getActiveSeat()`、`requireActiveSeat()`、`endSeatTurn({ advanceCursor? })`、`advanceCursor(seatId)` | 在状态中绑定当前行动的 AI 席位，避免模型工具冒用其他座位，仅在模型回合提交时推进游标（回退时传 `advanceCursor: false`）；当前席在回合内淘汰自己或未绑定即进入回退时，`endSeatTurn` 平稳收尾不抛错 |
| `buildVars(seatId, extra?)` | 组装纯 JSON 的 `vars`（含 `seatId`、`runId`、`instanceKey`、`alive`、`aliveSeats`、`cursor`、`lastSeenSeq`、`evictedThroughSeq`、`deltaTruncated`、`delta` 与卡片传入的 `extra`），自动拦截作者私密字段与不安全原型键 |
| `buildSeatInput(seatId, { brief?, now?, row?, chronicleStep? })` | 组装快照输入 `{ brief, chronicle, now }`：`chronicle` 是这席可见的事件（出局席到出局为止，`row` 可自定义每条的字段），`now` 附 `alive`、`aliveSeats`、`unseen`；同样拦截作者私密字段 |
| `buildTurnStep(seatId, { step, input?, actorLabel? })` | 生成符合 `community/game-turn-ux` 与 `game.turn.run` 的 `{ step, input?, instance, actorLabel }`；传入人类席或已出局席会直接报错 |
| `getPrivateTranscript(seatId, opts?)` | 按时间顺序返回 `seatId` 可见的对局记录（出局席保留至出局为止），供局末记忆复盘（`opts`：`privateOnly`、`kinds`、`round`、`phase`） |
| `publicView()` | 返回只含公开事件、公开投票与座位存活状态的只读投影，供界面与 `game-core` 的 `project(state)` 使用，不暴露私密频道或每夜盘算 |
| `eliminateSeat(seatId)` | 将座位标记为出局：停止接收后续增量且不能执行回合，复盘记录保留至出局前 |
| `setSeatChannels(seatId, channels)` | 更新 `seatId` 后续事件的频道白名单（不会回溯放宽已有事件） |
| `resetRun(newRunId, newSeats?)` | 以全新 `runId` 开新局，清空事件与游标并全面替换各 AI 席的 `instanceKey`（流式桌会保留原有的 instance） |
| `branchRun(newRunId, { rotate? })` | 读取存档后用新的 `runId` 接着同一局：保留事件，每个 AI 席位换新的 `instanceKey`、游标归零，让席位重新收到它看得到的事件，不会带到被读取替换掉的那几回合。在 game-core 的 `definition.branch` 里调用。流式桌只采用新的 `runId`（各席跟着流走），除非传 `rotate: true`；从 game-core 的 `branch` 传入 `rotate: !channels` |
| `snapshot()`、`restore(snapshot)` | 导出或还原深拷贝的纯 JSON 快照 |
| `getSeat(seatId)`、`getSeats()`、`getAliveSeats()`、`getInstanceKey(seatId)`、`getCursor(seatId)`、`getRunId()`、`getEvictedThroughSeq()`、`validateSeatTarget(...)` | 只读查询与绑定当前桌存活席位的目标校验 |

### 独立辅助函数

| 导出 | 说明 |
|---|---|
| `tableChannel({ selectTable?, row? })` | 流式桌用的 `game-core` `definition.channel` |
| `defineTableStep(options)` | 创建 `game-core` 的 `StepDef`（`input: 'snapshot'` 时改传 `brief`、`now`，`vars` 由 `buildSeatInput` 生成；`input: 'channel'` 时 `vars` 是 `now` 加上 `seatId`、`alive`、`aliveSeats`，宿主没有卡片流时改用 `withoutChannel`），强制锁定 `channel: 'context'` 与 `replay: 'none'`，并将 `vars` 与 `fallback` 接到 `TableState`（单步省略 `seatId` 时读取 `activeSeat`，多步 `game.turn.plan([stepA, stepB])` 请每步显式传 `seatId`；`fallback` 遇未绑定席位时降级不抛错） |
| `deriveRunId(seed, matchNo?)` | 按 `seed` 与局数生成固定的 `runId`，避免新局重名 |
| `redactTableState(tableState)` | `attachTable(tableState).publicView()` 的独立快捷方式 |
| `validateSeatTarget(target, allowedSeatIds, options?)` | 校验目标是否合法（存活、非自己、在允许列表内），无效或超时时按 `ctx.rng`（或弃票、第一个合法席位）选出固定结果 |
| `seatsFromRoster(rosterState, { runId?, channelsForSeat? })` | 将 `community/ai-player-roster` 的 `getState()` 转为 `TableSeatConfig[]`（跳过空位、不复制 `promptVars`） |
| `assertContextConfig(contextDecl, stepDef?)`、`assertAllStepsIsolated(steps)` | 在测试中校验 context 声明的 `history`（增量步骤要 `'append'`、快照步骤要 `'none'`、流式步骤要选取 `public` 与该席），且 `def.steps` 每个步骤均设 `replay: 'none'` |
| `makeInstanceKey(runId, seatId)`、`channelInstanceKey(contextId)`、`DEFAULT_LIMITS`、`FORBIDDEN_VAR_KEYS`、`TABLE_STATE_VERSION`、`CHANNEL_PUBLIC_TAG`、`CHANNEL_TEXT_MAX_BYTES`、`CHANNEL_APPEND_MAX` | 防碰撞 `instanceKey` 生成器（符合 `^[A-Za-z0-9_-]{1,64}$`）与常量 |

### 状态大小限制

为了让存档稳定落在 `community/game-core` 的 64 KiB 空间内，`TableState` 内置条数与字节数限制（可在 `createTableState` 通过 `limits` 调整）：

| 参数 | 默认值 | 行为 |
|---|---|---|
| `maxEvents` | `120` | 超过时按先进先出移除最旧事件，`seq` 持续单调递增并更新 `evictedThroughSeq` |
| `maxStateBytes` | `32768` | 限制 `TableState` 的 UTF-8 JSON 字节数，超过时按先进先出移除最旧事件并在 `buildVars` 标记 `deltaTruncated` |
| `maxTextChars` | `240` | 超长事件文本截断并补 `…`，不切断 emoji 等代理字符对 |
| `maxThoughtChars` | `160` | 超长私密盘算文本截断并补 `…` |
| `maxMetaBytes` | `512` | 超过字节数的 `action.meta` 直接拒绝写入（`phase`、`kind`、`action.kind` 限 48 字符、`seat.label` 限 64 字符，非空 `target` 必须是已知 `seatId`） |

## 常见问题

**中途扩大某席的频道权限，会看到更早之前的私密消息吗？**
不会。每条事件在 `pushEvent` 写入时就已冻结可见席位名单，事后调用 `setSeatChannels` 只影响之后的新事件。

**局末记忆复盘或回放封包会暴露私密身份、每夜盘算或卡片的世界书（Lorebook）与提示词吗？**
只要把私密内容留在回合桌内就不会：界面与 `project(state)` 只传 `publicView()`，私密目标与盘算不放进公开命令事件或公开状态，且 `def.steps` 全部设为 `replay: 'none'`（可用 `assertAllStepsIsolated` 校验）。`buildVars` 也会主动拒绝作者私密字段（完整列表见 `FORBIDDEN_VAR_KEYS`）。

**开新局或回退存档时怎么避免 AI 残留旧记忆？**
开局用 `deriveRunId(seed, matchNo)` 生成 `runId`，开新局调用 `resetRun(nextRunId)` 即可让所有 AI 席换上防碰撞的新 `instanceKey`。如果卡片支持回退已有存档，`community/game-core` 不会在回退时自动截断 `history: "append"` 的对话历史，请为各 AI 席调用 `sdk.context.truncate`，或通过 `resetRun` 换新 `runId`（单个 context 声明最多 64 个实例）。

**AI 座位用 `history: "append"` 会不会一开局就卡住新手玩家的余额？**
不会。每个座位开局以及历史尚未接近整理记忆门槛前，平台准入只看该次请求本身的花费，不会多留整理记忆的额度，只有注册赠点的新玩家也能正常进行 AI 回合。历史累积到接近整理门槛时，准入才会按该座位声明的 `contextBudget` 与当前历史长度计入相应的整理成本，结算一律按实际用量扣费。短局桌游建议为各座位设置贴合需求的 `contextBudget`（例如 `12000`–`16000`，不必沿用默认 `64000`），能让整理回合的准入门槛更轻。
