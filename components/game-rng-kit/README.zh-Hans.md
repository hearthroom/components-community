# 可重现随机、骰子公式、牌堆与每日种子

这个组件（`community/game-rng-kit`）为游戏卡与剧情卡提供可重现的随机工具：加权抽取、渐进概率与必中计数（随未命中次数提高概率，达到指定次数必定命中的软硬保底机制）、RPG 骰子公式、自动重洗的纯 JSON 牌堆，以及全球一致的 UTC 每日挑战种子。同一个种子每次回放都会算出完全一致的序列，刷新网页也不会改变玩家的手牌或掉落结果。

函数库零外部依赖、不碰 DOM，并采用与 `official/game-core` 相同的 FNV-1a 与 mulberry32 算法，可以在命令里直接传入 `ctx.rng` 共用随机流。

**什么时候用**：适合需要可重现加权掉落、必中计数（`pityRoll`）、骰子公式（`2d6+3`、`2d20kh1`、`4d6dl1`）、抽牌弃牌管理，或同日同关每日种子的卡片。如果需要在聊天冒险里显示带动画的检定掷骰卡与隐藏难度防火墙，改装 `community/chat-check-roll`（它已内含本组件）。

![community/game-rng-kit 提供的可重现骰子公式、加权抽取、保底计数与牌堆工具](media/cover.webp)

*`community/game-rng-kit` 提供的可重现骰子公式、加权抽取、保底计数与牌堆工具*

## 安装

```sh
hearthroom component add community/game-rng-kit --dir my-game
hearthroom media manifest my-game
```

这个组件不依赖 `official/game-core`。跑完第二行后，在素材清单里给 `dist/index.mjs` 起个短键名（例如 `game-rng-kit`）。

## 最小示例

```js
const { weightedPick, rollDice, pityRoll, createDeck, drawCards, dailySeed } =
  await import(url('game-rng-kit'));

// 在 game-core 的 command.apply(draft, args, { rng }) 里直接传入 ctx.rng：
const check = rollDice(rng, '2d6+3');
const drop = weightedPick(rng, [
  { item: '药水', weight: 70 },
  { item: '遗物', weight: 30 },
]);
const pity = pityRoll(rng, { baseRate: 0.05, streak: draft.streak, softPityAt: 7, hardPityAt: 10 });
draft.streak = pity.nextStreak;

const deck = createDeck(['斩击', '格挡', '火花', '专注'], rng);
const { drawn, reshuffled } = drawCards(deck, 3, rng);
const todaySeed = dailySeed('2026-12-18'); // 'daily:2026-12-18'
```

## API

### 种子与随机抽取

| 函数 | 返回值 | 说明 |
|---|---|---|
| `createSeededRng(seed)` | `{ next(), int(maxExclusive) }` | 创建与 `official/game-core` 同算法的独立确定性随机数流 |
| `forkSeed(baseSeed, salt)` | `string` | 哈希派生无碰撞的子种子，供独立子系统分流，且不暴露原始种子字符串 |
| `dailySeed(utcDateStr?)` | `string` | 返回 UTC 日期种子 `'daily:YYYY-MM-DD'`（传入日期字符串时会校验真实日历日期） |
| `weightedPick(rng, items)` | `T` | 按 `[{ item, weight }]` 加权抽取一项，自动跳过权重为 `0` 的项目（总权重 `<= 0` 时报错） |
| `shuffle(rng, list)` | `T[]` | 以 Fisher-Yates 算法返回洗牌后的新数组，不修改原数组 |
| `sample(rng, list, count)` | `T[]` | 不放回抽取 `count` 个不重复元素，不修改原数组 |

### 骰子公式与必中计数

| 函数 | 返回值 | 说明 |
|---|---|---|
| `parseDiceExpr(expr)` | `{ expr, terms, modifier }` | 解析并校验骰子公式语法，不消耗 `rng` 随机数 |
| `rollDice(rng, expr)` | `{ total, rolls, kept, dropped, modifier, expr }` | 计算 RPG 骰子公式，支持 `d20`、`2d6+3`、`2d20kh1`、`2d20kl1`、`4d6dl1`、`4d6dh1` 与多项加减 `1d8+1d4-1` |
| `pityRoll(rng, options)` | `{ hit, nextStreak, rate }` | 按 `baseRate` 判定，从 `softPityAt` 起线性提高概率，达 `hardPityAt` 必定命中并将 `nextStreak` 归零 |

### 纯 JSON 牌堆管理

| 函数 | 返回值 | 说明 |
|---|---|---|
| `createDeck(cards, rng?)` | `{ draw, hand, discard, exhaust }` | 创建可 JSON 序列化的牌堆状态（传入 `rng` 时会先洗匀抽牌堆） |
| `drawCards(deck, count, rng)` | `{ drawn, reshuffled }` | 原地抽出最多 `count` 张牌进 `hand`；`draw` 抽空时自动将 `discard` 洗回 `draw` |
| `discardCard(deck, index, exhaust?)` | `T \| null` | 将 `deck.hand[index]` 移入弃牌堆 `discard`；`exhaust` 为 `true` 时移入不再洗回的消耗堆 `exhaust` |

## 常见问题

**在 `official/game-core` 的命令里，要自己调用 `createSeededRng` 还是传入 `ctx.rng`？**
请直接把 `ctx.rng` 传给 `rollDice`、`weightedPick`、`pityRoll` 与 `drawCards`。在命令里每次新建随机流会重置序列，共用 `ctx.rng` 才能确保操作记录回放结果一致。

**特效粒子或音效的随机微调，可以共用同一个 `rng` 吗？**
不要共用。画面和音效属于表现层，请另外创建独立的 `createSeededRng('fx')`；如果在画面帧循环里消耗 `ctx.rng`，掉帧或重新加载存档时就会改变游戏规则的随机序列。

**`createDeck` 生成的牌堆可以直接放进 `game.state` 存档吗？**
可以，只要你放进牌堆的每张牌（字符串、ID 或纯数据对象）都能序列化成 JSON 即可。`draw`、`hand`、`discard` 与 `exhaust` 都是纯数组，不含类原型或闭包。

**每日挑战要怎么确保隔天回放旧记录时种子不会变？**
开局时把当天的 UTC 日期字符串（例如 `'2026-12-18'`）记进开局种子或命令参数，再传入 `dailySeed(dateStr)`。不带参数调用 `dailySeed()` 会读取当前 UTC 时间，隔天回放就会拿到不同日期。
