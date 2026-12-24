# 随机、骰子与牌堆

这是一组计算随机结果的函数：抽奖、掷骰、洗牌、抽牌和每日种子。同一个种子永远算出同样的结果，所以刷新或重播都不会变。

它只负责算，不画画面，也不替你存档；结果怎么显示、存在哪里，由你的卡片决定。

**什么时候用**：掉落、抽卡、牌组、骰子公式，或每天同一题的挑战。如果要在聊天里显示掷骰画面，改用 `community/chat-check-roll`，它已经包含这组函数。

![用 game-rng-kit 掷骰、抽奖、洗牌的示范画面](media/cover.webp)

*用 game-rng-kit 掷骰、抽奖、洗牌的示范画面*

## 安装

要加进现有的卡片，先安装组件，它需要的其他组件会一起装好。

```sh
hearthroom component add community/game-rng-kit --dir my-game
hearthroom media manifest my-game
```

接着设置三个文件。每张卡片只要做一次，之后再装别的组件不用重做。

1. `rules.json`：没有这个文件，就用最小示例里的整份内容；已经有的话，把 `game-launch` 那条加进 `rules`，并把 `pageMode` 设为 `sandbox`。原来是 `classic` 的话，改完要再看一遍原有的样式。
2. `welcome.md`：加一行 `⟦hearthroom-game-launch⟧`，玩家看不到它。有备选开场白时，每一条都要加。
3. `assets/game/main.mjs`：放你的代码，写法照最小示例。示例里还有 `contexts/` 的文件或 `card.json` 的工具时，也要一起放进来。

三个文件放好后，更新素材清单再打开预览。之后 `assets/` 里的文件有增减或修改，也要重做这一步：

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

出现 `Cannot read properties of undefined (reading 'url')`，就是素材清单还没更新。开场白露出 `⟦hearthroom-game-launch⟧` 时，先看 `rules.json` 有没有 `game-launch` 那条，再更新素材清单。检查现有的卡片用 `hearthroom card check`；`game check` 只适用于 `game init` 建的卡。

还没有 `hearthroom` 命令的话，见[安装说明](https://cli.hearthroom.club/zh-Hans/)。

## 最小示例

照下面四步，从空文件夹做到在本机预览里跑起来，过程不花积分。

**1. 新建一张卡，并安装组件。**

```sh
hearthroom game init my-game --engine dom --language zh-Hans
hearthroom component add community/game-rng-kit --dir my-game
```

**2. 把 `my-game/rules.json` 整份换成下面的内容。** 这条规则负责启动你的程序，只要设置一次。

```json
{
  "pageMode": "sandbox",
  "cardFormat": "tavern",
  "mountLayer": "over",
  "rules": [
    {
      "id": "game-launch",
      "name": "Launch game",
      "find": "⟦hearthroom-game-launch⟧",
      "enabled": true,
      "replace": "<script type=\"module\">\nconst manifest = /*hr:manifest*/{\"version\":1,\"assets\":{}}/*/hr:manifest*/;\nconst url = (key) => new URL(manifest.assets[key].url, location.origin).href;\nconst use = (name, file = 'dist/index.mjs') => import(url(Object.keys(manifest.assets).find((k) => k.includes('/' + name + '@') && k.endsWith('/' + file))));\nconst { start } = await import(url('game/main.mjs'));\nawait start({ sdk: window.sdk, manifest, url, use });\n</script>"
    }
  ]
}
```

**3. 新建 `my-game/assets/game/main.mjs`，粘贴这段代码。**

```js
export async function start({ sdk, use }) {
  const { createSeededRng, rollDice, weightedPick, createDeck, drawCards } = await use('game-rng-kit');
  const rng = createSeededRng('demo-1');
  const deck = createDeck(['斩击', '格挡', '火花', '专注'], rng);

  sdk.stage.open('full');
  const show = (text) => {
    const line = document.createElement('p');
    line.textContent = text;
    sdk.stage.el().append(line);
  };

  show('2d6+3 → ' + rollDice(rng, '2d6+3').total);
  show('掉落 → ' + weightedPick(rng, [{ item: '药水', weight: 70 }, { item: '遗物', weight: 30 }]));
  show('抽三张 → ' + drawCards(deck, 3, rng).drawn.join('、'));
}
```

`sdk` 是平台提供给每张卡片的接口。`use('代号')` 按素材清单加载已安装的组件，不用写版本号，所以更新组件时代码不必改。

**4. 更新素材清单，打开预览。**

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

打开终端里显示的网址就能看到画面，按 Ctrl-C 结束预览。

**会看到什么**：三行文字：`2d6+3 → 12`、`掉落 → 遗物`、`抽三张 → 格挡、斩击、火花`。刷新后结果一模一样；把 `demo-1` 换成别的字，结果才会变。

## API

### 种子

| 函数 | 返回 | 说明 |
|---|---|---|
| `createSeededRng(seed)` | `{ next(), int(maxExclusive) }` | 用字符串种子创建随机来源。`next()` 返回 0 到 1（不含 1）的小数，`int(n)` 返回 0 到 n−1 的整数。 |
| `forkSeed(baseSeed, salt)` | `string` | 从一个种子分出另一个种子，让不同系统互不影响。 |
| `dailySeed(date?)` | `string` | 返回 `daily:YYYY-MM-DD`。不填日期就用现在的 UTC 日期。 |

### 抽取

| 函数 | 返回 | 说明 |
|---|---|---|
| `weightedPick(rng, items)` | 抽中的 `item` | `items` 是 `[{ item, weight }]`，权重越大越容易抽中，权重 0 不会被抽中。 |
| `shuffle(rng, list)` | 新数组 | 返回洗好的新数组，不改原来的数组。 |
| `sample(rng, list, count)` | 新数组 | 抽出 `count` 个不同位置的元素，不改原来的数组。 |
| `pityRoll(rng, { baseRate, streak, softPityAt?, hardPityAt })` | `{ hit, nextStreak, rate }` | 有保底的抽奖。`streak` 是在这次之前连续没中的次数。第 `softPityAt` 抽起概率逐步提高，第 `hardPityAt` 抽必中；不填 `softPityAt` 就只有必中。把 `nextStreak` 存起来给下一次用。 |

### 骰子

| 函数 | 返回 | 说明 |
|---|---|---|
| `rollDice(rng, expr)` | `{ total, rolls, kept, dropped, modifier, expr }` | 支持 `d20`、`2d6+3`、`1d8+1d4-1`，以及取高取低：`2d20kh1` 取最高一颗、`2d20kl1` 取最低一颗、`4d6dl1` 去掉最低一颗、`4d6dh1` 去掉最高一颗。 |
| `parseDiceExpr(expr)` | `{ expr, terms, modifier }` | 只检查公式写得对不对，不掷骰。 |

### 牌堆

| 函数 | 返回 | 说明 |
|---|---|---|
| `createDeck(cards, rng?)` | `{ draw, hand, discard, exhaust }` | 创建牌堆。给了 `rng` 会先洗牌，不给就按原顺序。 |
| `drawCards(deck, count, rng)` | `{ drawn, reshuffled }` | 抽牌到 `hand`，直接修改 `deck`。抽牌堆空了，会把 `discard` 洗回去再抽；两边都空了，就只给抽得到的张数。 |
| `discardCard(deck, index, exhaust?)` | 移走的牌，或 `null` | 把手上第 `index` 张（从 0 算）移到 `discard`；第三个参数填 `true` 就移到 `exhaust`，不会再洗回来。 |

`rng` 都是必填。在 `game-core` 的指令里，直接传指令收到的 `rng`；其他地方用 `createSeededRng` 创建。

## 错误处理

参数不对时会立刻抛出 `TypeError` 或 `RangeError`，信息以 `game-rng-kit:` 开头。常见的有：

| 信息 | 原因与处理 |
|---|---|
| `expected an RngLike object` | `rng` 没传，或传错东西。第一个参数要是 `createSeededRng` 的结果，或 `game-core` 给的 `rng`。`drawCards` 的 `rng` 在第三个。 |
| `seed must be a string` | 种子要是字符串，数字请先转成字符串。 |
| `total weight must be … greater than 0` | 每个选项的权重都是 0。至少要有一个大于 0。 |
| `sample count must be an integer between 0 and …` | 要抽的数量比列表还多。先用 `Math.min(count, list.length)`。 |
| `invalid dice term`、`malformed dice expression` | 骰子公式写错。让玩家自己输入公式时，先用 `parseDiceExpr` 试一次，并捕获错误。 |
| `softPityAt must be … between 1 and hardPityAt` | 开始提高概率的次数不能晚于必中的次数。 |
| `dailySeed expects strict YYYY-MM-DD format` | 日期要写成 `2026-12-18`，而且要真的存在。 |

`discardCard` 找不到那张牌时不会抛错，只返回 `null`。

## 限制与常见问题

**用了 `game-core`，还要自己创建随机来源吗？**
不用，把指令收到的 `rng` 传进来。在指令里另外创建，每次都会从头开始，结果就会一直重复。

**动画和音效的随机也能共用同一个 `rng` 吗？**
不要。画面每多取一次，游戏后面的结果就跟着变。请另外创建一个，例如 `createSeededRng('fx')`。

**牌堆可以存档吗？**
可以。牌堆是普通对象，只要牌本身能转成 JSON。

**每日挑战隔天重播会不会变？**
开局时把日期存下来，再传给 `dailySeed(日期)`。不填日期的话，隔天算出来就是另一个种子。

**骰子有上限吗？**
每一项最多 1,000 颗、每颗最多 1,000,000 面，一个公式最多 16 项。
