# AI 角色与子对话生成器

这个组件（`community/context-kit`）让你用一行代码生成游戏卡的子对话文件（`contexts/<id>.json` 与 `contexts/<id>.preset.json`）。子对话是指主对话之外独立运行的 AI 角色，例如桌游里的 AI 座位、一对一 NPC、裁判、旁白或纯 JSON 结算器。组件内置五种标准模板，自动对接平台的 `voice` 文风（由服务器在缓存稳定的静态前缀补上说话风格，组件不含平台私有原文），并在推卡前先做静态防呆检查。

组件本体为纯 ES2022 零依赖模块，不依赖浏览器 DOM，也不会发起网络连接，Node 构建脚本和浏览器都能直接使用。

**什么时候用**：只要你的游戏卡在 `contexts/` 下声明了子对话，就建议用这个组件——例如多席桌游 AI 座位（搭配 `official/multi-context-table`）、有记忆的一对一 NPC、AI 裁判（搭配 `community/ai-judge`）、即时旁白（搭配 `community/ai-narrator`），或后台纯 JSON 运算。如果整张卡只用默认主对话 `main`、没有任何 `contexts/`，就不需要装。

![community/context-kit 内置的五种标准子对话模板总览：seat-speaker、npc-chat、judge、narrator 与 compute](media/cover.webp)

*`community/context-kit` 内置的五种标准子对话模板总览：`seat-speaker`、`npc-chat`、`judge`、`narrator` 与 `compute`*

## 安装

```sh
hearthroom component add community/context-kit --dir my-game
```

这个组件没有其他组件依赖。文件会放在 `assets/components/community/context-kit@<版本>/`，安装路径记录在 `hearthroom.lock.json`。在 Node 构建脚本中导入 `dist/index.mjs`，就能生成并检查卡片的 `contexts/` 文件。

## 最小示例

```js
import { mkdirSync, writeFileSync } from 'node:fs';
import {
  createContext,
  assertContextSafe,
} from './assets/components/community/context-kit@1.0.0/dist/index.mjs';

const npc = createContext({
  template: 'npc-chat',
  id: 'tavern_keeper',
  name: '酒馆老板娘',
  persona: '嘴硬心软的深夜酒馆老板娘，爱吐槽常客但总会多倒半杯热茶。',
});

// 构建或 CI 时只要有 error 或任何 warning 直接挡下
assertContextSafe(npc, { failOnWarn: true });

mkdirSync('contexts', { recursive: true });
for (const [filePath, content] of Object.entries(npc.files)) {
  writeFileSync(filePath, content, 'utf8');
}
```

接着在卡片前端调用 `sdk.context.run('tavern_keeper', { message: '老板娘，来杯热的。' })` 即可开始多轮对话，平台会自动在静态前缀注入对应语言的 `dialogue` 台词文风。

## API

### `createContext(options)`

生成一份子对话声明、服务器端 preset、可直接写文件的字符串映射表，以及静态防呆检查结果。

| 参数 | 必填 | 说明 |
|---|---|---|
| `template` | 是 | `'seat-speaker'`、`'npc-chat'`、`'judge'`、`'narrator'` 或 `'compute'` |
| `id` | 是 | 子对话 ID，须符合 `^[A-Za-z0-9_-]{1,64}$`（`'main'` 为保留字） |
| `name` | 是 | 显示名称（1–100 字符、单行） |
| `rules` | 否 | 游戏规则、获胜条件或仅放服务器端的隐藏真相，写入静态前缀 |
| `persona` | 否 | 角色人设、说话口癖或背景设定 |
| `tools` | 否 | 允许这个子对话调用的工具 ID 列表（最多 32 个不重复 ID） |
| `voice` | 否 | 覆盖模板默认的 `'dialogue'`、`'narrative'` 或 `'none'` 文风 |
| `history` | 否 | `'none'`、`'append'` 或 `'window'`；设为 `'append'` 时默认 `contextBudget` 自动保底 `16000` |
| `thinking` | 否 | `'off'`（五种模板默认均关闭）或 `'default'` |
| `maxOutputTokens` | 否 | 输出 token 上限，未填时按模板默认值 |
| `contextBudget` | 否 | 上下文 token 预算（`1`–`2000000`） |
| `stream`、`visible` | 否 | 覆盖是否流式输出及是否对玩家可见 |
| `playerPersona`、`playerLore` | 否 | 玩家人设（`'include'`／`'omit'`）与玩家世界书权限（`'deny'`／`'allow'`） |
| `voiceSlot` | 否 | 传入 `true`（等同 `'after-persona'`）或 `'before-rules'`／`'after-rules'`／`'after-persona'`／`'end'`，在指定位置插入 `{{voiceSlot}}` |
| `input`、`include`、`worldbooks`、`model`、`maxChargePerCall` | 否 | 可选声明字段，生成时会按服务器规范校验 |
| `outputConstraints`、`locale`、`preset` | 否 | 额外输出限制、骨架语言（`'zh'`／`'en'`），或传入自定义 preset 对象 |

### 返回对象的成员

| 成员 | 说明 |
|---|---|
| `id`、`template` | 校验后的子对话 ID 与模板 ID |
| `declarationPath`、`presetPath` | 相对文件路径（`contexts/<id>.json` 与 `contexts/<id>.preset.json`） |
| `declaration`、`preset` | 生成后的纯 JSON 对象 |
| `files` | `{ [相对路径]: JSON 字符串 }` 映射表，可直接交给 `writeFileSync` |
| `warnings` | `lintContext` 返回的静态检查结果数组 |

### 五种标准模板

| 模板 ID | 适用场景 | `voice` | `history` | `thinking` | `stream` | `playerPersona` | 默认 `maxOutputTokens` |
|---|---|---|---|---|---|---|---|
| `seat-speaker` | 狼人杀席位、轮盘嘴炮、多人桌游 AI 发言 | `'dialogue'` | `'none'` | `'off'` | `false` | `'omit'` | `240`（建议 `160–320`） |
| `npc-chat` | 商店老板、队友、审讯对象等有记忆 1v1 NPC | `'dialogue'` | `'append'` | `'off'` | `true` | `'include'` | `360`（建议 `240–512`） |
| `judge` | AI 裁判评语、毒舌点评、海龟汤主持（`community/ai-judge`） | `'dialogue'` | `'none'` | `'off'` | `false` | `'omit'` | `320`（建议 `240–400`） |
| `narrator` | ADV 旁白、TRPG 场景描写、即时赛评（`community/ai-narrator`） | `'narrative'` | `'none'` | `'off'` | `true` | `'include'` | `900`（建议 `600–1500`） |
| `compute` | 纯 JSON 结算、数值判定、状态机、工具路由 | `'none'` | `'none'` | `'off'` | `false` | `'omit'` | `256`（建议 `128–512`） |

### 批量生成与查询函数

| 函数 | 说明 |
|---|---|
| `createContexts(items)` | 一次生成 1–32 个子对话，会挡下重复 ID 与重复文件路径；返回 `{ contexts, files, warnings }` |
| `formatContextBundle(result)` | 整理出 `{ files, summary }`，方便构建脚本打印摘要 |
| `getTemplateSpec(templateId)` | 获取单一模板的只读默认规格 |
| `listTemplates()` | 按顺序返回全部五种模板规格 |

### `lintContext(target)` 与 `assertContextSafe(target, options?)`

`lintContext` 接受 `createContext` 的返回值或手写的 `{ declaration, preset }` 对象，返回 `{ code, severity, field, message }` 数组。`assertContextSafe(target, { failOnWarn = false })` 遇到 `error` 直接抛错，加上 `failOnWarn: true` 时连 `warn` 也会抛错。

| 检查代码 | 等级 | 检测的问题 |
|---|---|---|
| `thinking-budget-risk` | `warn` | `maxOutputTokens <= 300` 且 `thinking !== 'off'`，思考可能吃光输出上限导致空回或工具 JSON 截断 |
| `hardcoded-seat-address` | `warn` | 规则或 preset 中硬写死 `Seat 1`、`Player A` 等英文代号，容易让非英文台词漏出英文标签 |
| `writing-style-slot-conflict` | `warn` | 子对话 preset 误放 `{{writingStyleSlot}}`，会跳过子对话 `voice` 注入 |
| `unknown-preset-macro` | `error` | 服务器 preset 编译器不支持或放错位置的 `{{...}}` 宏 |
| `append-budget-low` | `warn` | `history: 'append'` 却把 `contextBudget` 设得低于 `8000` |
| `voice-slot-with-none` | `warn` | `voice` 设为 `'none'` 却在 preset 放了 `{{voiceSlot}}` |
| `cooling-analysis-phrase` | `warn` | `voice: 'dialogue'` 下出现「客观冷静分析」等与口语文风打架的指令 |
| `dynamic-state-in-static-prompt` | `warn` | 静态前缀里误拼 `${var}` 动态表达式，破坏前缀缓存 |

## 常见问题

**preset 里需要自己加 `{{voiceSlot}}` 或 `{{writingStyleSlot}}` 吗？**
不需要。默认骨架两者都不放，让平台统一把 `voice` 注入在静态前缀之后、对话记录之前，缓存命中率最好。只有你想把平台文风精准放进 `main` 特定段落时才传 `voiceSlot`；子对话里绝不要放 `{{writingStyleSlot}}`。

**什么时候该开 `history: 'append'`，什么时候维持 `'none'`？**
需要角色记住多轮私人互动（例如 1v1 NPC 或各自独立记忆的狼人杀座位）时开 `history: 'append'`，组件会自动把 `contextBudget` 保底设为 `16000`。如果 AI 只需要最近几轮公开记录，维持 `history: 'none'` 并在 `input` 传精简 `recent` 数组，成本更低也更稳。

**玩家看得到 `contexts/<id>.preset.json` 里的隐藏汤底或真相吗？**
看不到。`contexts/` 底下的文件只留在服务器端，不会下发到浏览器或写进 `game.state`。隐藏真相请写在 preset 的 `rules`，不要放在前端代码里。

**这个组件会把平台私有文风原文包进卡片吗？**
不会。自然口语、去翻译腔、称呼本地化与不写坏工具 JSON 都由平台在服务器端注入；作者骨架只需写游戏规则、获胜条件、角色人设与工具限制。

**怎么搭配 `official/multi-context-table`、`community/ai-judge` 和 `community/ai-narrator`？**
桌游多席用 `seat-speaker` 加上 `history: 'append'`（或用 `multi-context-table` 导出的 `buildSeatContextOptions`）；裁判用 `judge`（或 `ai-judge` 的 `buildJudgeContextOptions`）；旁白用 `narrator` 且不绑 `tools` 搭配 `ai-narrator`。
