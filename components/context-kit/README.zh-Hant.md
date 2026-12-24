# AI 角色設定產生器

替卡片裡獨立的 AI 角色產生設定檔，例如 NPC、裁判、旁白或只做計算的 AI。選一個範本，填上名字和人設，就得到平台需要的兩個 JSON 檔，並檢查常見的錯誤。

它在你的電腦上執行，用來產生檔案；它不會呼叫 AI，也不需要放進卡片裡執行。

**什麼時候用**：卡片需要主對話以外的 AI，又不想從頭寫設定檔。只用主對話聊天的卡片不需要它。

![context-kit 的五種範本：座位發言、NPC 對話、裁判、旁白與計算](media/cover.webp)

*context-kit 的五種範本：座位發言、NPC 對話、裁判、旁白與計算*

## 安裝

已經有卡片時，直接執行這兩行。它需要的其他組件會一起裝好。

```sh
hearthroom component add community/context-kit --dir my-game
hearthroom media manifest my-game
```

## 最小範例

照下面三步，從空資料夾產生一位 NPC 的設定檔。需要 Node.js 24 以上，過程不花積分。

**1. 建一張新卡，並安裝組件。**

```sh
hearthroom game init my-game --engine dom --language zh-Hant
hearthroom component add community/context-kit --dir my-game
```

**2. 新增 `my-game/make-contexts.mjs`，貼上這段程式。**

```js
import { mkdir, readFile, writeFile } from 'node:fs/promises';

const here = (path) => new URL(path, import.meta.url);
const { components } = JSON.parse(await readFile(here('./hearthroom.lock.json'), 'utf8'));
const kit = components.find(({ id }) => id === 'community/context-kit');
const { createContext, assertContextSafe } = await import(here(`./${kit.dir}/dist/index.mjs`));

const keeper = createContext({
  template: 'npc-chat',
  id: 'tavern_keeper',
  name: '酒館老闆娘',
  persona: '嘴硬心軟的深夜酒館老闆娘，說話簡短。',
  locale: 'zh-Hant',
});
assertContextSafe(keeper, { failOnWarn: true });

await mkdir(here('./contexts/'), { recursive: true });
for (const [path, text] of Object.entries(keeper.files)) {
  await writeFile(here(`./${path}`), text);
  console.log(path);
}
```

`hearthroom.lock.json` 是安裝組件時產生的，程式從裡面找到組件的位置，所以更新組件時不必改。

**3. 執行，再檢查卡片。**

```sh
node my-game/make-contexts.mjs
hearthroom media manifest my-game
hearthroom game check my-game
```

**會看到什麼**：終端機列出 `contexts/tavern_keeper.json` 和 `contexts/tavern_keeper.preset.json`，檢查結果是 `Game checks passed.`。之後在卡片程式裡用 `sdk.context.run('tavern_keeper', { message: '你好' })` 跟她說話，這一步會花積分。

## API

### `createContext(options)`

| 選項 | 預設 | 說明 |
|---|---|---|
| `template` | 必填 | 範本，見下表。 |
| `id` | 必填 | 代號，用英文字母、數字、`_` 或 `-`，最多 64 個字元，不能叫 `main`。 |
| `name` | 必填 | 玩家看到的名字，最多 100 個字。 |
| `persona`、`rules` | 範本內建 | 人設與規則。 |
| `outputConstraints` | 無 | 額外的輸出要求。 |
| `locale` | `'auto'` | 內建文字的語言：`'zh-Hant'`、`'zh-Hans'`、`'en'`。自動判斷不會選簡體，簡體卡片請指定 `'zh-Hans'`。 |
| `history` | 依範本 | `'none'` 每次獨立、`'append'` 記得前文、`'window'` 只記最近。 |
| `voice` | 依範本 | 平台要加上哪種文風：`'dialogue'`、`'narrative'`、`'none'`。 |
| `voiceSlot` | `false` | 指定文風文字放在哪裡：`'before-rules'`、`'after-rules'`、`'after-persona'`、`'end'`。 |
| `thinking` | `'off'` | 要不要讓模型先思考，`'default'` 是照模型預設。 |
| `playerPersona`、`playerLore` | 依範本、`'deny'` | 能不能看到玩家的人設與世界書。 |
| `stream`、`visible` | 依範本 | 要不要邊生成邊顯示、玩家看不看得到這段對話。 |
| `contextBudget`、`maxOutputTokens`、`maxChargePerCall` | 依範本 | 長度與單次花費的上限。 |
| `tools`、`worldbooks`、`include`、`model`、`input` | 無 | 可用的工具與世界書、讀取其他對話、指定模型、輸入格式。 |
| `preset` | 自動產生 | 換成自己寫的提示詞。給了之後，`rules` 和 `persona` 就不會寫進去。 |

| 範本 | 用途 | 記得前文 | 玩家看得到 | 回覆長度上限 |
|---|---|---|---|---|
| `seat-speaker` | 桌遊座位上的 AI，每次講一兩句 | 否 | 否 | 240 |
| `npc-chat` | 會記得前面說過什麼的 NPC | 是 | 是 | 360 |
| `judge` | 裁判與評分 | 否 | 否 | 320 |
| `narrator` | 旁白與戰報 | 否 | 是 | 900 |
| `compute` | 只回資料，不演出 | 否 | 否 | 256 |

回傳 `files`（路徑對應檔案內容）、`declaration`、`preset`、`warnings` 等資料。

### 其他函式

| 函式 | 說明 |
|---|---|
| `createContexts([options, …])` | 一次產生最多 32 個，回傳 `{ contexts, files, warnings }`。 |
| `assertContextSafe(context, { failOnWarn })` | 檢查不通過就丟出錯誤，適合放在產生檔案之前。 |
| `lintContext(context)` | 同樣的檢查，只回傳問題清單。 |
| `formatContextBundle(result)` | 整理成檔案加摘要。 |
| `getTemplateSpec(id)`、`listTemplates()` | 查看範本的預設值。 |

另外匯出 `TEMPLATE_IDS`、`WARNING_CODES`、`KNOWN_PRESET_MACROS` 等常數。

## 錯誤處理

選項不對時丟出 `TypeError`，訊息以 `context-kit:` 開頭：

| 訊息 | 原因與處理 |
|---|---|
| `unknown template "…"` | 範本名稱打錯。 |
| `id must match …`、`id cannot be "main"` | 代號不合規定。 |
| `name must be 1..100 characters` | 名字空白或太長。 |
| `maxOutputTokens (…) cannot exceed contextBudget (…)` | 回覆長度比總長度還大。 |
| `duplicate context id "…"` | 一次產生多個時代號重複。 |

`assertContextSafe` 丟出 `unsafe context configuration`，後面會列出代碼：

| 代碼 | 意思 |
|---|---|
| `unknown-preset-macro` | 提示詞裡有平台不認得的 `{{…}}`。 |
| `thinking-budget-risk` | 回覆長度很短卻開著思考，可能沒寫完就停。 |
| `hardcoded-seat-address` | 寫了「Player 2」這種座位編號，AI 可能照念出來。 |
| `voice-slot-with-none`、`writing-style-slot-conflict` | 文風設定互相矛盾。 |
| `append-budget-low` | 要記得前文，長度卻不夠。 |
| `cooling-analysis-phrase` | 給對話角色的提示詞裡有「客觀冷靜」這類字，語氣會變得像報告。 |
| `dynamic-state-in-static-prompt` | 提示詞裡有沒換掉的 `${…}`。 |

打錯的選項名稱不會報錯，會直接被忽略。

## 限制與常見問題

**`createContext` 發現問題會停下來嗎？**
不會，只放進 `warnings`。要擋下來，請呼叫 `assertContextSafe(context, { failOnWarn: true })`；不加這個選項，只會擋下 `unknown-preset-macro`。

**一次產生很多個，怎麼檢查？**
要逐個檢查：`result.contexts.forEach((item) => assertContextSafe(item, { failOnWarn: true }))`。把整包丟進去不會檢查到內容。

**產生之後可以直接改物件嗎？**
改了不會反映到 `files`，也不會重新檢查。請改選項後重新產生。

**秘密可以寫在 `rules` 裡嗎？**
`rules` 會寫進提示詞，AI 看得到，也就有可能說出來。AI 不需要知道的事，不要寫進去。
