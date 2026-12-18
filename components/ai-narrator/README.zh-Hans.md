# AI 实时旁白与解说

这个组件（`community/ai-narrator`）监听 `official/game-core` 的事件流，只挑精彩瞬间（例如暴击、残血反杀、连胜或结算战报）流式播报有性格的实时旁白或毒舌解说。内置重要度门槛、冷却时间、回合间隔和每局次数上限，避免连发消耗点数。它走纯叙事子上下文（只输出文字、不挂载卡片工具的独立 AI 频道），不绑定工具即可兼容轻量模型，也绝不会修改 `game.state` 或消耗 `ctx.rng`。

组件同时附带可选的轻量字幕条（`mountNarratorBar`），内置播报中状态、关闭旁白按钮和五语文案，配色自动跟随聊天页主题变量。

**什么时候用**：适合给游戏加上实时解说、精彩瞬间吐槽或结算战报，只做气氛播报、不改动游戏规则。如果要显示系统层「AI 思考中」或等待冷却状态条，请用 `community/game-turn-ux`；如果需要 AI 返回裁决或分数来改写游戏状态，请改用 `community/ai-judge` 或 `official/game-core` 步骤。

![使用 community/ai-narrator 在《怪咖星港海关》示例中实时播报毒舌解说并显示节流计数](media/live-commentary.webp)

*使用 `community/ai-narrator` 在《怪咖星港海关》示例中实时播报毒舌解说并显示节流计数*

## 安装

```sh
hearthroom component add community/ai-narrator --dir my-game
hearthroom media manifest my-game
```

安装时会一并带上 `official/game-core`。执行第二行后，建议在素材清单里给 `dist/index.mjs` 起一个短键名（例如 `ai-narrator`），以后升级组件就不必改代码。

## 最小示例

```js
const { createAiNarrator, mountNarratorBar } = await import(url('ai-narrator'));

const narrator = createAiNarrator({
  game,
  context: 'arena_caster', // 纯叙事上下文，不绑定卡片工具
  project: (state) => ({ hp: state.hp, bossHp: state.bossHp, combo: state.combo }),
  scoreEvent: (ev) => (ev.type === 'boss:crit' ? 90 : ev.type === 'match:end' ? 100 : 10),
  threshold: 60,
  cooldownMs: 12000,
  cooldownTurns: 2,
  maxCallsPerMatch: 12,
  localFallback: (ev) => (ev.type === 'boss:crit' ? '漂亮的一击！' : null),
  onLine: (line) => bar.setLine(line),
});

const bar = mountNarratorBar({ container: subtitleEl, narrator, speaker: '解说', locale: 'zh-Hans' });

// 结算时手动触发战报：
// await narrator.trigger('match_end', { winner: 'player' });

// 离开页面时清理监听和字幕条：
// narrator.destroy();
// bar.destroy();
```

在 `contexts/arena_caster.json` 声明旁白子上下文时，设 `"voice": "narrative"` 且不填 `"tools"`：

```json
{
  "id": "arena_caster",
  "name": "竞技场解说",
  "preset": "contexts/arena_caster.preset.json",
  "history": "none",
  "assembly": "platform",
  "playerLore": "deny",
  "playerPersona": "omit",
  "voice": "narrative",
  "stream": true
}
```

`url(key)` 从卡片的素材清单获取地址，`game` 是 `official/game-core` 的 `createGame` 创建的实例。

## API

### `createAiNarrator(options)`

把带重要度筛选和节流保护的 AI 旁白接到 `official/game-core` 实例上。

| 参数 | 必填 | 说明 |
|---|---|---|
| `game` | 是 | `official/game-core` 创建的游戏实例（需提供 `on()` 和 `ai.narrate()`） |
| `context` | 是 | 在 `contexts/` 声明的旁白子上下文 ID |
| `project(state, events)` | 是 | 白名单投影函数，只返回要送给模型的公开战况；会拦截私密或敏感键名 |
| `scoreEvent(event, state)` | 是 | 给每个动作事件评重要度分数（`0`–`100`）；低于 `threshold` 直接略过 |
| `threshold` | 否 | 触发播报的最低重要度门槛（默认 `60`） |
| `cooldownMs` | 否 | 两次自动播报之间的最短间隔毫秒数（默认 `12000`） |
| `cooldownTurns` | 否 | 两次自动播报之间的最少回合数，即时制则按动作次数计算（默认 `2`） |
| `maxCallsPerMatch` | 否 | 每局 AI 旁白次数上限，用完改走 `localFallback`（默认 `12`） |
| `overlapPolicy` | 否 | `'drop'`（默认）播报中略过新亮点；`'abortPrevious'` 中止前一段改播最新亮点 |
| `localFallback(event, state, reason)` | 否 | 静音、额度用完、忙碌或上游错误时返回的本地短句 |
| `onLine(line)` | 否 | 流式片段、完成或本地备援时收到 `{ text, streaming, source, reason, eventType }` |
| `enabled` | 否 | 初始是否开启 AI 旁白（默认 `true`） |
| `maxLineChars` | 否 | 单句纯文本上限字数（默认 `360`，范围 `20`–`2000`） |
| `now()` | 否 | 自定义时间函数，返回毫秒时间戳（默认 `Date.now`） |

### 返回对象的成员

| 成员 | 说明 |
|---|---|
| `trigger(reason, extraVars?, triggerOpts?)` | 手动触发旁白（例如结算战报）。默认 `bypassCooldown: true`、`bypassQuota: false`，返回 `{ spoke, source, text, skippedReason? }` |
| `setEnabled(next)` | 开启或关闭 AI 旁白；关闭时会中止正在播报的流 |
| `enabled` | 当前是否开启的布尔值 |
| `resetMatchQuota()` | 新局开始时重置已播次数、冷却计时和略过统计 |
| `abort()` | 只中止本次旁白自己的 `AbortSignal` 并清空待播队列，绝不调用 `game.turn.cancel()` |
| `getStats()` | 返回 `{ callsUsed, maxCallsPerMatch, remainingCalls, enabled, inFlight, lastCallAt, lastCallTurn, droppedCount, localFallbackCount }` |
| `destroy()` | 解除所有事件监听并中止待播或进行中的旁白 |

### `mountNarratorBar(options)`

在 `container` 内挂载只使用 `textContent` 渲染的字幕条，并自动注入去重的样式表（`#hr-comp-ai-narrator-css`）。

| 选项 | 必填 | 说明 |
|---|---|---|
| `container` | 是 | 挂载字幕条的 DOM 容器元素 |
| `narrator` | 否 | 与关闭／开启按钮联动的旁白实例 |
| `speaker` | 否 | 自定义讲者标签文字（默认使用对应语种的内置标签） |
| `locale` | 否 | 界面语言（`'zh-Hant'`、`'zh-Hans'`、`'en'`、`'ja'`、`'ko'`；默认 `'zh-Hant'`） |
| `copy` | 否 | 覆写 `{ speaker, live, mute, unmute, mutedHint }` 文案 |
| `onToggle(enabled)` | 否 | 玩家点击关闭／开启旁白按钮后的回调 |

返回对象包含 `element`、`setLine(line)`、`setEnabled(next)`、`clear()` 和 `destroy()`。

### 辅助函数与常量

`assertNarratorConfigSafe(config)` 检查配置是否具有合法上下文 ID、未绑定 `tool` 且节流上限有效。组件同时导出 `DEFAULT_NARRATOR_OPTIONS`、`DEFAULT_NARRATOR_VOICE`（`'narrative'`）、`FORBIDDEN_NARRATOR_KEYS` 和 `RESERVED_NARRATOR_VAR_KEYS`。

## 常见问题

**旁白流式播报会不会挡住玩家操作，或误杀正在跑的 AI 回合？**
搭配 `official/game-core` `^1.0.6` 时，`game.ai.narrate` 不会挡住 `game.dispatch()` 和 `game.turn.run()`。`narrator.abort()` 只中止本次旁白自己的 `AbortSignal`，绝不调用 `game.turn.cancel()`，因此按静音或重叠覆盖不会影响玩家回合。（旧版 `1.0.4`/`1.0.5` 走独占锁且不吃 `signal`，请升级至 `1.0.6`。）

**播报到一半重开新局、读档或切换对话会怎样？**
收到 `route:invalidate`、`dispose` 或 `state:change`（`reason: 'restore'`）时，组件会同步清空待播队列、计时器并中止流。取消和切换对话错误会静默丢弃，不会把旧局的 `localFallback` 吐到新局画面上。

**怎么避免快速连点或长局一直消耗点数？**
每次自动触发都会依次检查 `scoreEvent >= threshold`、`cooldownMs`、`cooldownTurns` 和 `maxCallsPerMatch`，同一 tick 内连续发出的动作也会合并成重要度最高的一笔。玩家也能随时通过 `setEnabled(false)` 关闭旁白。

**旁白会不会改动游戏状态、影响回放，或泄露卡片未公开设定？**
不会。组件从不调用 `game.dispatch()`、不改动 `game.state`，也不碰 `ctx.rng`。`project` 和 `extraVars` 都会检查并拦掉世界书、预设、正则、谜底等敏感键名，内置字幕条也只用 `textContent` 显示。

**为什么不填 `"tools"` 还要设 `"voice": "narrative"`？点数怎么算？**
旁白只需要输出纯文本，不挂载工具能让轻量模型稳定播报。所有调用均经由 `official/game-core`（`game.ai.narrate`）并遵循卡片默认模型序列，由平台按实际用量结算，实际花费显示在宿主记录面板。
