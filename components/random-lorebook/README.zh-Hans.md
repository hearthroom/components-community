# 随机世界书

给场景挂一个“可能遇到谁”的池子，剧情走到就抽；抽中谁，才把谁的世界书条目叫出来。

世界书靠关键词加载条目。作者想做“逛夜市随机遇到某人”，传统做法是把人名当关键词——但这样得玩家先提到才出现，而且懂技术的玩家把名字逐个打一轮，就能把没遇过的条目全部钓出来看光。这个组件把池子条目的钥匙换成这张卡自己的乱码：谁出现由权重和你卡里的状态决定，抽中那一刻才把码附在消息上。名字不再是钥匙，钓鱼就落空。

**什么时候用**：随机遭遇（夜市会遇到谁）、随机事件（这个房间是宝箱还是怪）、剧情分岔（暴雨夜谁走进书店）。出场固定、不怕玩家先知道的卡，不需要它。

![夜市池子抽中阿满，世界书只加载她那条；玩家打遍名字一条都钓不出来](media/cover.webp)

*夜市池子抽中阿满，世界书只加载她那条；玩家打遍名字一条都钓不出来*

## 安装

```sh
hearthroom component add community/random-lorebook --dir my-game
hearthroom component add community/chat-state-sync --dir my-game
hearthroom media manifest my-game
```

还没有 `hearthroom` 命令的话，见[安装说明](https://cli.hearthroom.club/zh-Hans/)。这个组件本身不需要其他组件，也不调用 AI；第二行的 `chat-state-sync` 是最小示例拿来存档用的，换成你自己的存档机制就不用装。

## 最小示例

**1. 在卡片文件夹新增 `pool-setup.mjs`**，把中间那段换成你的池子，然后执行 `node pool-setup.mjs`。它会改写 `lorebook.json`（把池子条目换成乱码钥匙），并生成 `assets/game/pools.mjs`（含这张卡的盐，之后码才对得上）。先备份 `lorebook.json`。改了池子或条目，再执行一次就好。

```js
import { readFileSync, writeFileSync } from 'node:fs';
const dir = './assets/components/community/';
const { readdirSync } = await import('node:fs');
const version = readdirSync(dir).filter((name) => name.startsWith('random-lorebook@')).at(-1);
const { create, bind } = await import(`${dir}${version}/dist/index.mjs`);

// 只有这一段要改
const salt = '换成一串自己的乱数，之后不要再改';
const pools = [
  { name: '夜市', mode: 'redraw', items: [
    { entry: '阿满', base: 40, mods: [{ when: { stat: '好感.阿满', gte: 50 }, add: 20 }] },
    { entry: '老锚', base: 25, mods: [{ when: { prog: { 主线: { act: 3 } } }, mul: 0 }] },
    { entry: null, base: 35 }] },                                  // entry: null＝什么都没遇到
  { name: '暴雨夜书店', mode: 'lock', line: '主线', items: [
    { entry: '常客', base: 60 }, { entry: '陌生人', base: 30 }, { entry: null, base: 10 }] }];

const P = create({ salt, pools });
const book = JSON.parse(readFileSync('lorebook.json', 'utf8'));
const { lorebook, done, bad, missing } = bind(book, P);
writeFileSync('lorebook.json', JSON.stringify(lorebook, null, 2));
writeFileSync('assets/game/pools.mjs', `export default ${JSON.stringify({ salt, pools }, null, 2)};\n`);
console.log(`改了 ${done.length} 条。常驻藏不住（要自己改）：`, bad, '池子有名字但世界书没条目：', missing);
```

**2. 由你的程序抽签并发出玩家的话。** 进场景时 `draw` 一次，`lock` 池的码用 `attach` 持续带着。下面是 `assets/game/main.mjs` 的完整内容；启动要用的 `rules.json` 和 `welcome.md`，写法见[回合阶段与冷却](../game-fsm/README.zh-Hans.md)的最小示例。

```js
export async function start({ sdk, url, use }) {
  const { create, draw, attach } = await use('random-lorebook');
  const { createChatStateSync } = await use('chat-state-sync');   // 存档用（也可换成你自己的存档机制）
  const { default: def } = await import(url('game/pools.mjs'));
  const P = create(def);
  const sync = createChatStateSync({ sdk, schema: { rl: { owner: 'code', initial: '' } } });
  const prog = { 主线: { act: 1 } };   // 接你自己的剧情进度

  sdk.stage.open('full');
  const root = sdk.stage.el();
  root.innerHTML = '<p><button style="min-height:44px" disabled>逛夜市</button></p><pre style="white-space:pre-wrap"></pre>';
  const [go, shown] = root.querySelectorAll('button, pre');

  go.onclick = async () => {
    go.disabled = true;
    // game 三样都要存：S（抽过什么、保底）、turn（回合数）、run（这一局的随机值；没进种子的话人人同局同遭遇）。
    // 每次点击都从存档重读：玩家刚倒回的话，内存里留着的较新结果才不会被存回去。
    const saved = sync.getState().rl;
    const game = saved ? JSON.parse(saved) : { S: {}, turn: 0, run: Math.random().toString(36).slice(2, 10) };
    game.turn += 1;
    const r = draw(P, game.S, { pool: '夜市', prog, turn: game.turn, seed: `${game.run}:夜市:${game.turn}` });
    game.S = r.S;
    sync.applyCodePatch({ rl: JSON.stringify(game) });   // 跟聊天一起存，倒回时抽的结果跟着回去
    const said = attach(P, game.S, { said: '我在夜市里逛着', prog }) + (r.code ? `\n${r.code}` : '');
    try {
      await sdk.message.send(said);
      shown.textContent = r.hit ? `遇到了：${r.hit}` : '这一趟没遇到谁';
    } catch (error) {
      shown.textContent = `没有发出：${error.message}`;
    } finally {
      go.disabled = false;
    }
  };

  await sync.start();
  go.disabled = false;   // 存档读完才开放按，太早点不会弄丢任何东西
}
```

**3. 更新素材清单，打开预览。** 本地预览不花积分；正式发送跟平常的消息一样计费，附的码只有十几个字。

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

**会看到什么**：按“逛夜市”，大约四成遇到阿满、两成五遇到老锚、三成五空手。抽中谁，AI 就拿到谁的条目演偶遇；空手就是普通的一晚。玩家自己在输入框打“阿满”“老锚”，条目不会加载——钥匙已经不是名字了。

聊天画面会显示玩家消息的卡，在 `rules.json` 的 `rules` 加这一条，玩家就看不到码，AI 读到的内容不受影响：

```json
{"name":"Hide encounter codes","find":"/\\n?〔遇·[a-z0-9]+〕/g","replace":"","enabled":true}
```

## 三种池子

| mode | 用在 | 抽中之后 |
|---|---|---|
| `redraw` | 随机遭遇 | 每次调用 `draw` 重抽；空手会累计保底 |
| `once` | 随机事件 | 抽一次就定了（空房也定），之后 `draw` 永远回同一个结果 |
| `lock` | 剧情分岔 | 锁到 `line` 那条线的 `act` 改变为止；同一章里 `attach` 会一直带着码。不锁的话下一句又抽到别的分支，AI 会前后矛盾 |

## 权重怎么算

每一项的实际权重＝`base` 叠上各条 `mods` 的修正——**按列出的顺序一条一条套**（同一条里先乘后加），最低 0；0 就是这次抽不到。想把人移出池子，把归零那条（`mul: 0`）放在**最后**，不然排在它后面的 `add` 会把人加回来。保底只加在还抽得到的人身上：修正算完是 0 的，叠再多保底也不会回来。修正是数据，不是程序，所以可以检查、可以列表给作者看。

```js
{ entry: '阿满', base: 40, mods: [
  { when: { stat: '好感.阿满', gte: 50 }, add: 20 },   // 相处得好，她开始主动找你
  { when: { turn: { gte: 30 } }, add: 10 },            // 玩得够久
  { when: { prog: { 主线: { act: 3 } } }, mul: 0 }      // 第三章后她离开镇上
]}
```

`when` 看三种东西：`stat`（你卡里的数值，路径用点连，配 `gte`／`lte`／`eq`）、`prog`（剧情进度，写到的线 `act` 达到就算）、`turn`（回合数）。保底另外写在池子上：`pity: { after: 3, add: 100, to: ['稀客'] }`＝连空 3 次之后，每多空一次“稀客”加 100，抽中归零。

## 防拆的原理

`bind` 把池子条目改成：钥匙只剩一个乱码（盐＋名字的哈希，每张卡都不同）、语义召回关掉、扫描深度 1。所以——

- **玩家打名字**：钥匙不是名字，不加载。
- **玩家换句话问**（“夜市卖面的老板娘是谁”）：语义召回已关，不加载。平台实测过：不关的条目真的会被这种问句拉出来。
- **玩家看到码、下次自己打**：只会再加载他已经遇过的那一条。没遇过的条目，他连码都没见过。

## API

| 函数 | 说明 |
|---|---|
| `create({ salt, pools })` | 建立一次，重复使用。`salt` 决定每张卡的码；要存起来，setup 和游戏中要用同一个。 |
| `draw(P, S, { pool, stat, prog, turn, seed })` | 抽一次。回 `{ hit, code, S, held }`：`hit` 抽中谁（`null`＝空手）、`code` 要附的码、`S` 新的状态（存回你的卡）、`held`＝没重抽，是锁住的旧结果。`seed` 给了就同种子同结果。 |
| `attach(P, S, { said, prog })` | 返回玩家的话加上 `lock` 池在本章生效的码。`redraw`／`once` 的码由 `draw` 当场返回，自己附在那一回合。 |
| `strip(text)` | 去掉码，还原玩家打的字。 |
| `bind(lorebook, P)` | 返回改好的世界书，不改原本的。`done` 改了哪些、`bad` 常驻条目藏不住的、`missing` 池子里有名字但世界书没条目的。 |
| `weightOf(item, ctx, pity)` | 算一项的实际权重，测试或做作者端总表用。 |
| `reached(prog, want)` | `when.prog` 用的达到式比法，想自己判断时用。 |

## 实测

平台上用一张最小探针卡验过三件事（条目里埋暗号，AI 引用得出＝条目有送进模型）：

| 验什么 | 做法 | 结果 |
|---|---|---|
| 名字钓不出来 | 一句话打出全部五个名字 | 四条改码条目全挡住；正常关键词的对照组有加载（机制活着） |
| 语义召回关掉有效 | 问“夜市卖面的老板娘是谁”（跟条目内容几乎同句） | 挡住，模型答“上下文里没有这个人” |
| 码送得到、只载抽中那条 | 消息带抽中者的码 | 只有那一条加载，码没有被平台改写 |

对照组顺带证明：没关语义召回的条目，真的会被语义相近的问句拉出来——所以 `bind` 关掉它不是保险，是必要。另外引擎侧 10000 次抽的分布误差在 ±2% 内、保底让 1000 回合里最长连空从 63 次压到 7 次。细节与原始记录在 [evidence](evidence/RESULTS.md)。

## FAQ

**玩家直接用平台的输入框，也有效吗？** 抽签和附码都由你的程序做，所以要从你的界面发出。玩家自己打字不会触发池子条目——这正是防拆的一部分。

**玩家看到码怎么办？** 用上面那条 `rules` 把码藏起来。就算看到，重放只会再加载他已经遇过的条目，没有新情报。

**防拆防到哪里？** 防的是在对话里打名字和换句话问。`pools.mjs` 跟着卡片素材一起发布，里面有盐和全部名字，看得到素材文件的人算得出码——当它是防剧透，不是加密。

**抽的结果要存吗？** 要。`draw` 返回的 `S` 存进你卡片的状态，倒回时跟着回去；组件本身不记任何东西。

**池子里的人在剧情里死了？** 用 `mods` 把他 `mul: 0`（条件写剧情进度），他就从池子里消失。搭配 `community/chronicle-lookup` 的时间线用更顺。

**空手要不要占概率？** 建议要（`entry: null`）。“每次必遇到人”很快就不稀奇了；空手让遇到的那次有意义，保底则保证不会空太久。

**哪些语言可以用？** 名字和池子名可以用任何语言；码是字母数字加「〔遇·〕」框，各语言的平台关键词比对都吃。
