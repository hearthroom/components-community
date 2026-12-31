# 同名角色分辨

一张卡里有两位角色同名时，让 AI 拿到对的那一位的设定。

世界书靠关键词加载条目。两位艾拉的关键词都是“艾拉”，玩家一叫，两条就一起加载，AI 可能把两个人的外表和经历混在一起。这个组件先给同名的条目各加一个记号，玩家发送消息前，再判断说的是哪一位，只附上那一位的记号。没有同名的条目完全不动。

**什么时候用**：卡里有好几部作品、好几个世界，或同一个名字前后指不同的人。每个名字都只有一位的话，不需要它。

![玩家提到小皮的妈妈艾拉，只有霜庭那位的条目会加载](media/cover.webp)

*玩家提到小皮的妈妈艾拉，只有霜庭那位的条目会加载*

## 安装

```sh
hearthroom component add community/same-name-characters --dir my-game
hearthroom media manifest my-game
```

还没有 `hearthroom` 命令的话，见[安装说明](https://cli.hearthroom.club/zh-Hans/)。这个组件不需要其他组件，也不调用 AI。

## 最小示例

**1. 在卡片文件夹新建 `cast-setup.mjs`**，把中间那段换成你的角色，然后运行 `node cast-setup.mjs`。它会改写 `lorebook.json`，并生成 `assets/game/cast.mjs`。先备份 `lorebook.json`。之后改了条目，再运行一次就好。

```js
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
const dir = './assets/components/community/';
const version = readdirSync(dir).filter((name) => name.startsWith('same-name-characters@')).at(-1);
const { bind, peopleOf, plainName } = await import(`${dir}${version}/dist/index.mjs`);

// 只需要改这一段
const home = '星港';                                                  // 故事发生的世界
const worlds = [{ name: '星港' }, { name: '霜庭', aka: ['雪原'] }];      // aka：玩家可能用的别的叫法
const worldOf = { '艾拉船长': '星港', '艾拉女王': '霜庭' };              // 条目名称 → 哪个世界
const rels = [{ world: '霜庭', a: '艾拉', rel: '妈妈', b: '小皮' }];     // 艾拉是小皮的妈妈

const book = JSON.parse(readFileSync('lorebook.json', 'utf8')), owner = {};
book.entries.forEach((entry, i) => { const world = worldOf[plainName(entry)]; if (world) owner[i] = world; });
const { lorebook, done, bad, long } = bind(book, owner, { lang: 'zh-Hans' });
const people = peopleOf(book, owner).people.map(({ name, world, aka }) => ({ name, world, aka }));
writeFileSync('lorebook.json', JSON.stringify(lorebook, null, 2));
writeFileSync('assets/game/cast.mjs', `export default ${JSON.stringify({ home, worlds, people, rels }, null, 2)};\n`);
console.log(`改了 ${done.length} 条。没动、要自己看：`, [...bad, ...long].map((i) => book.entries[i].name));
```

**2. 由你的程序发送玩家的话。** 用 `attach` 接上附注再发送。下面是 `assets/game/main.mjs` 的完整内容；启动它要用到的 `rules.json` 和 `welcome.md`，写法见[回合阶段与冷却](../game-fsm/README.zh-Hans.md)的最小示例。

```js
export async function start({ sdk, url, use }) {
  const { create, attach } = await use('same-name-characters');
  const { default: cast } = await import(url('game/cast.mjs'));
  const net = create({ ...cast, lang: 'zh-Hans' });
  const here = [];      // 场上的人。别的世界来的，写成“艾拉（霜庭）”
  const history = [];   // 玩家前几句

  sdk.stage.open('full');
  const root = sdk.stage.el();
  root.innerHTML = '<p><input aria-label="你想说的话" style="min-height:44px;width:60%"> <button style="min-height:44px">发送</button></p><pre style="white-space:pre-wrap"></pre>';
  const [input, button, shown] = root.querySelectorAll('input, button, pre');

  button.onclick = async () => {
    const said = input.value.trim();
    if (!said) return;
    button.disabled = true;
    const text = attach(net, { said, here, history: history.slice(-6) });
    try {
      await sdk.message.send(text);
      history.push(said);
      input.value = '';
      shown.textContent = text;   // 只是示范，正式的卡不用显示
    } catch (error) {
      shown.textContent = `没有发送：${error.message}`;
    } finally {
      button.disabled = false;
    }
  };
}
```

**3. 更新素材清单，打开预览。** 本地预览不花积分；正式发送和平常的消息一样计费，附注会多几十到一百多个字。

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

**会看到什么**：输入“艾拉在哪里？”，附注写的是星港的艾拉。输入“霜庭的艾拉呢？”，换成霜庭那位。接着输入“艾拉，过来”，仍然是霜庭那位，因为玩家刚才说的是她。附注会顺带写出她和小皮的关系，所以小皮的条目也会一起加载。

聊天画面会显示玩家消息的卡，在 `rules.json` 的 `rules` 加这一条，玩家就看不到附注，AI 仍然读得到：

```json
{"name":"Hide character notes","find":"/\\n?（界面·关系网：(?:\\n- [^\\n]*)+）(?=\\n|$)/g","replace":"","enabled":true}
```

## 怎么判断是哪一位

1. 这句话说了世界，例如“霜庭的艾拉”
2. 这句话提到的别人和哪一位有关系，例如“小皮的妈妈艾拉”
3. 问场上的人自己的亲友，例如小皮在场时说“你妈妈呢”
4. 场上正好站着其中一位
5. 玩家前几句说的是哪一位（给了 `history` 才看）
6. 故事发生的世界里的那一位
7. 都看不出来：谁都不附，请 AI 先让场上的人问清楚

## API

| 函数 | 说明 |
|---|---|
| `create({ home, worlds, people, rels, lang })` | 创建一次，重复使用。`lang` 是附注的语言：`zh-Hant`（默认）、`zh-Hans`、`en`。 |
| `attach(net, { said, here, history })` | 返回玩家的话加上附注。提到或在场的人登记过关系，就算没有同名，也会附上关系那一行；没有同名也没有关系，就原样返回。`here` 是场上的人，`history` 是玩家前几句，旧的在前。 |
| `note(net, 同上)` | 只要附注的文字。 |
| `strip(text)` | 去掉附注，还原玩家输入的字。 |
| `bind(lorebook, owner, { lang })` | 返回改好的世界书，不改原来的。`owner` 是“条目序号 → 世界”。`done`、`bad`、`long` 列出改了哪些、哪些没加。 |
| `groups(lorebook)` | 列出哪些关键词有两条以上在共用。 |
| `peopleOf(lorebook, owner)` | 从条目整理出 `create` 要的 `people`。 |
| `fired(lorebook, messages)` | 按关键词规则算出哪几条会加载，测试用。 |
| `plainName(entry)` | `bind` 改过的条目，还原成原来的名称。 |
| `parseRel(text)` | 把“艾拉是小皮的妈妈”读成一条关系。只读中文。 |
| `addRel(net, rel)`／`addRel(net, text, world)` | 1.1.0。游戏进行中加一条新关系，下一句就生效。`rel` 和 `rels` 的一条同形，窗（`from`／`to`／`prog`，由你的 `active` 看）照带。也吃 `parseRel` 读得懂的一句话，这时第三个参数给世界名。重复声明同一条不会加第二次、只补漏掉的 `call`；缺 `a`、`b`、`rel` 不加，回 `null`。新名字自动进词典。 |

## 实测

10 对自编的同名角色，每种做法各写 90 段剧情，数有几段混进另一位的武器、旧职业或长相：

| 做法 | 混进另一位的段落 |
|---|---|
| 原来的世界书，两条都加载 | 32%（90 段里 29 段） |
| 用这个组件，只加载对的那条 | 0%（0 段） |
| 用这个组件，但另一条也在场 | 1%（1 段） |

两种用法都比原来少，p = 0.008。这是在电脑上用 `qwen/qwen3-14b` 跑的，只有繁体中文，一次写一段；平台用的是别的模型，长对话也没有测。平台上另外用 4 条消息看过加载情况：第一次叫名字时，只加载对的那条；agent 模式下 AI 自己查名字，两条都读了。

题目、每一段原文、算法，以及给 AI 查证用的提示词都在 [evidence](evidence/RESULTS.md)。

## FAQ

**玩家直接用平台的输入框，也有效吗？** 没有附注，两位的条目都不会加载，不会加载错的人，但 AI 也拿不到设定。所以要由你的程序发送消息。

**另一位的条目之前就加载了，怎么办？** 平台会把加载过的条目留在对话里，这个组件去不掉。它会在条目第一行写明是哪一位，附注也会说这次说的是谁。agent 模式下 AI 自己查名字，两条都可能读到，情况一样。

**我的条目本来就设了次要关键词？** 不会覆盖。`bind` 会跳过它，列在 `bad` 里，要自己决定怎么改。

**哪些语言可以用？** 名字可以用任何语言。“小皮的妈妈”这种说法看得懂中文、英文、日文、韩文；英文名字要整个词对上，Al 不会对到 Also。

**要存档吗？** 不用。它不记任何东西，每次都从你给的 `here` 和 `history` 重新判断，所以玩家回退也不会出错。
