# AI 角色设定生成器

给卡片里独立的 AI 角色生成配置文件，例如 NPC、裁判、旁白或只做计算的 AI。选一个模板，填上名字和人设，就得到平台需要的两个 JSON 文件，并检查常见的错误。

它在你的电脑上运行，用来生成文件；它不会调用 AI，也不需要放进卡片里运行。

**什么时候用**：卡片需要主对话以外的 AI，又不想从头写配置文件。只用主对话聊天的卡片不需要它。

![context-kit 的五种模板：座位发言、NPC 对话、裁判、旁白与计算](media/cover.webp)

*context-kit 的五种模板：座位发言、NPC 对话、裁判、旁白与计算*

## 安装

要加进现有的卡片，先安装组件，它需要的其他组件会一起装好。

```sh
hearthroom component add community/context-kit --dir my-game
hearthroom media manifest my-game
```

## 最小示例

照下面三步，从空文件夹生成一位 NPC 的配置文件。需要 Node.js 24 以上，过程不花积分。

**1. 建一张新卡，并安装组件。**

```sh
hearthroom game init my-game --engine dom --language zh-Hans
hearthroom component add community/context-kit --dir my-game
```

**2. 新建 `my-game/make-contexts.mjs`，粘贴这段代码。**

```js
import { mkdir, readFile, writeFile } from 'node:fs/promises';

const here = (path) => new URL(path, import.meta.url);
const { components } = JSON.parse(await readFile(here('./hearthroom.lock.json'), 'utf8'));
const kit = components.find(({ id }) => id === 'community/context-kit');
const { createContext, assertContextSafe } = await import(here(`./${kit.dir}/dist/index.mjs`));

const keeper = createContext({
  template: 'npc-chat',
  id: 'tavern_keeper',
  name: '酒馆老板娘',
  persona: '嘴硬心软的深夜酒馆老板娘，说话简短。',
  locale: 'zh-Hans',
});
assertContextSafe(keeper, { failOnWarn: true });

await mkdir(here('./contexts/'), { recursive: true });
for (const [path, text] of Object.entries(keeper.files)) {
  await writeFile(here(`./${path}`), text);
  console.log(path);
}
```

`hearthroom.lock.json` 是安装组件时生成的，代码从里面找到组件的位置，所以更新组件时不必改。

**3. 运行，再检查卡片。**

```sh
node my-game/make-contexts.mjs
hearthroom media manifest my-game
hearthroom game check my-game
```

**会看到什么**：终端列出 `contexts/tavern_keeper.json` 和 `contexts/tavern_keeper.preset.json`，检查结果是 `Game checks passed.`。之后在卡片代码里用 `sdk.context.run('tavern_keeper', { message: '你好' })` 跟她说话，这一步会花积分。

## API

### `createContext(options)`

| 选项 | 默认 | 说明 |
|---|---|---|
| `template` | 必填 | 模板，见下表。 |
| `id` | 必填 | 代号，用英文字母、数字、`_` 或 `-`，最多 64 个字符，不能叫 `main`。 |
| `name` | 必填 | 玩家看到的名字，最多 100 个字。 |
| `persona`、`rules` | 模板内置 | 人设与规则。 |
| `outputConstraints` | 无 | 额外的输出要求。 |
| `locale` | `'auto'` | 内置文字的语言：`'zh-Hant'`、`'zh-Hans'`、`'en'`。自动判断不会选简体，简体卡片请指定 `'zh-Hans'`。 |
| `history` | 由模板决定 | `'none'` 每次独立、`'append'` 记得前文、`'window'` 只记最近。 |
| `voice` | 由模板决定 | 平台要加上哪种文风：`'dialogue'`、`'narrative'`、`'none'`。 |
| `voiceSlot` | `false` | 指定文风文字放在哪里：`'before-rules'`、`'after-rules'`、`'after-persona'`、`'end'`。 |
| `thinking` | `'off'` | 要不要让模型先思考，`'default'` 是照模型默认。 |
| `playerPersona`、`playerLore` | 由模板决定、`'deny'` | 能不能看到玩家的人设与世界书。 |
| `stream`、`visible` | 由模板决定 | 要不要边生成边显示、玩家看不看得到这段对话。 |
| `contextBudget`、`maxOutputTokens`、`maxChargePerCall` | 由模板决定 | 长度与单次花费的上限。 |
| `tools`、`worldbooks`、`include`、`model`、`input` | 无 | 可用的工具与世界书、读取其他对话、指定模型、输入格式。 |
| `preset` | 自动生成 | 换成自己写的提示词。给了之后，`rules` 和 `persona` 就不会写进去。 |

| 模板 | 用途 | 记得前文 | 玩家看得到 | 回复长度上限 |
|---|---|---|---|---|
| `seat-speaker` | 桌游座位上的 AI，每次说一两句 | 否 | 否 | 240 |
| `npc-chat` | 会记得前面说过什么的 NPC | 是 | 是 | 360 |
| `judge` | 裁判与评分 | 否 | 否 | 320 |
| `narrator` | 旁白与战报 | 否 | 是 | 900 |
| `compute` | 只返回数据，不演出 | 否 | 否 | 256 |

返回 `files`（路径对应文件内容）、`declaration`、`preset`、`warnings` 等数据。

### 其他函数

| 函数 | 说明 |
|---|---|
| `createContexts([options, …])` | 一次生成最多 32 个，返回 `{ contexts, files, warnings }`。 |
| `assertContextSafe(context, { failOnWarn })` | 检查不通过就抛出错误，适合放在生成文件之前。 |
| `lintContext(context)` | 同样的检查，只返回问题列表。 |
| `formatContextBundle(result)` | 整理成文件加摘要。 |
| `getTemplateSpec(id)`、`listTemplates()` | 查看模板的默认值。 |

另外导出 `TEMPLATE_IDS`、`WARNING_CODES`、`KNOWN_PRESET_MACROS` 等常量。

## 错误处理

选项不对时抛出 `TypeError`，消息以 `context-kit:` 开头：

| 消息 | 原因与处理 |
|---|---|
| `unknown template "…"` | 模板名称写错。 |
| `id must match …`、`id cannot be "main"` | 代号不合规定。 |
| `name must be 1..100 characters` | 名字空白或太长。 |
| `maxOutputTokens (…) cannot exceed contextBudget (…)` | 回复长度比总长度还大。 |
| `duplicate context id "…"` | 一次生成多个时代号重复。 |

`assertContextSafe` 抛出 `unsafe context configuration`，后面会列出代码：

| 代码 | 意思 |
|---|---|
| `unknown-preset-macro` | 提示词里有平台无法识别的 `{{…}}`。 |
| `thinking-budget-risk` | 回复长度很短却开着思考，可能没写完就停。 |
| `hardcoded-seat-address` | 写了“Player 2”这种座位编号，AI 可能照念出来。 |
| `voice-slot-with-none`、`writing-style-slot-conflict` | 文风设置互相矛盾。 |
| `append-budget-low` | 要记得前文，长度却不够。 |
| `cooling-analysis-phrase` | 给对话角色的提示词里有“客观冷静”这类字，语气会变得像报告。 |
| `dynamic-state-in-static-prompt` | 提示词里有没换掉的 `${…}`。 |

写错的选项名称不会报错，会直接被忽略。

## 限制与常见问题

**`createContext` 发现问题会停下来吗？**
不会，只放进 `warnings`。要拦下来，请调用 `assertContextSafe(context, { failOnWarn: true })`；不加这个选项，只会拦下 `unknown-preset-macro`。

**一次生成很多个，怎么检查？**
要逐个检查：`result.contexts.forEach((item) => assertContextSafe(item, { failOnWarn: true }))`。把整个传进去不会检查到内容。

**生成之后可以直接改对象吗？**
改了不会反映到 `files`，也不会重新检查。请改选项后重新生成。

**秘密可以写在 `rules` 里吗？**
`rules` 会写进提示词，AI 看得到，也就有可能说出来。AI 不需要知道的事，不要写进去。
