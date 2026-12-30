# 狼人杀完整示例

一整张 6～12 人狼人杀游戏卡的源代码：支持一个人与 5～11 位 AI 同桌，也能开房间传链接和朋友一起玩、空位由 AI 补满，从发牌、夜晚行动、发言、投票到终局公开身份。它是整张卡，不是能加进别的卡的零件。

完整源代码在 [`cards/wolf6`](https://github.com/hearthroom/components-community/tree/main/cards/wolf6)，点这一页的“仓库”也会到那里。

**什么时候用**：想做单人或多人联机、多位玩家与 AI 同桌且各有秘密的游戏，想看完整作品怎么组成（包含房间座位与个人军师），或想改出自己的狼人杀规则。只需要让几位 AI 各记各的，用 `community/multi-context-table` 就好；只需要多人房间零件，可参考 `community/multiplayer-seats`、`community/multiplayer-turns` 与 `community/multiplayer-lobby`。

![多人等候室。朋友加入后，房主就能开始。](promo/lobby.webp)

*多人等候室。朋友加入后，房主就能开始。*

想先玩玩看，按组件库这一页的“试玩示范卡”。

## 安装

下载整个仓库：

```sh
git clone https://github.com/hearthroom/components-community
cd components-community
npm ci
```

狼人杀在 `cards/wolf6` 文件夹。下载不需要登录，也不花积分。

`hearthroom component add community/wolf6` 不适用于整张卡，只会在你的卡片里放一份许可证文件。

## 最小示例

先从规则看起，不用打开游戏。需要 Node.js 22 以上。在 `components-community` 文件夹里新建 `boards.mjs`，粘贴：

```js
import { SIZES, levelsFor, boardOf, nightSteps } from './cards/wolf6/rules.mjs';

for (const seats of SIZES) {
  for (const level of levelsFor(seats)) {
    console.log(seats, level, boardOf(seats, level), nightSteps(seats, level).join(' > '));
  }
}
```

运行：

```sh
node boards.mjs
```

会列出 6～12 人局每种难度有哪些身份，以及夜晚的行动顺序。例如 6 人标准局有两狼、预言家、女巫、猎人和一位平民，夜晚依次是狼人、女巫、预言家。

想改配置，就改 `cards/wolf6/rules.mjs` 里的 `BOARDS`，保存后再运行一次。改完用现成的测试检查：

```sh
node --test test/wolf6-night.test.mjs test/wolf6-talk.test.mjs
```

这两组很快就跑完。其他测试也在 `test/` 里，文件名以 `wolf6` 开头，其中 `wolf6-long` 开头的要跑几分钟。

## API

### 每个文件做什么

| 文件 | 内容 |
|---|---|
| [`rules.mjs`](https://github.com/hearthroom/components-community/blob/main/cards/wolf6/rules.mjs) | 规则：身份、夜晚顺序、投票、胜负，以及每一席看得到什么。不碰画面。 |
| [`room.mjs`](https://github.com/hearthroom/components-community/blob/main/cards/wolf6/room.mjs)、[`party.mjs`](https://github.com/hearthroom/components-community/blob/main/cards/wolf6/party.mjs)、[`advisor-room.mjs`](https://github.com/hearthroom/components-community/blob/main/cards/wolf6/advisor-room.mjs) | 多人房间：房间状态同步、按席位隔离的私人视角、房间 AI 席位与离线代打、大厅衔接，以及提问人专属的个人军师。 |
| [`contexts`](https://github.com/hearthroom/components-community/blob/main/cards/wolf6/contexts) | 每一席 AI 和军师的提示词与设置。 |
| [`app.mjs`](https://github.com/hearthroom/components-community/blob/main/cards/wolf6/app.mjs)、[`model.mjs`](https://github.com/hearthroom/components-community/blob/main/cards/wolf6/model.mjs)、[`facts.mjs`](https://github.com/hearthroom/components-community/blob/main/cards/wolf6/facts.mjs)、[`pages.mjs`](https://github.com/hearthroom/components-community/blob/main/cards/wolf6/pages.mjs) | 游戏进行：读取规则的状态、记住玩家看到哪里、处理点击、让 AI 行动。 |
| [`view.mjs`](https://github.com/hearthroom/components-community/blob/main/cards/wolf6/view.mjs)、[`view-parts.mjs`](https://github.com/hearthroom/components-community/blob/main/cards/wolf6/view-parts.mjs)、[`style.mjs`](https://github.com/hearthroom/components-community/blob/main/cards/wolf6/style.mjs) | 画面和样式。布局按可用空间调整，不看设备。 |
| [`text.mjs`](https://github.com/hearthroom/components-community/blob/main/cards/wolf6/text.mjs)、[`copy.mjs`](https://github.com/hearthroom/components-community/blob/main/cards/wolf6/copy.mjs) | 五种语言的全部文字。 |
| [`night.mjs`](https://github.com/hearthroom/components-community/blob/main/cards/wolf6/night.mjs)、[`talk.mjs`](https://github.com/hearthroom/components-community/blob/main/cards/wolf6/talk.mjs)、[`status.mjs`](https://github.com/hearthroom/components-community/blob/main/cards/wolf6/status.mjs) | 夜晚的等待节奏、从发言中找出席位和身份、出错时的说明。 |
| [`packs.mjs`](https://github.com/hearthroom/components-community/blob/main/cards/wolf6/packs.mjs)、[`own-cast.mjs`](https://github.com/hearthroom/components-community/blob/main/cards/wolf6/own-cast.mjs) | 换一桌人物的功能。 |
| [`card.json`](https://github.com/hearthroom/components-community/blob/main/cards/wolf6/card.json)、[`definition.md`](https://github.com/hearthroom/components-community/blob/main/cards/wolf6/definition.md)、[`welcome.md`](https://github.com/hearthroom/components-community/blob/main/cards/wolf6/welcome.md) | 卡片设置、AI 工具和开场。 |
| [`launch.mjs`](https://github.com/hearthroom/components-community/blob/main/cards/wolf6/launch.mjs)、[`build.json`](https://github.com/hearthroom/components-community/blob/main/cards/wolf6/build.json) | 启动程序，以及用到哪些组件。 |
| [`docs/strategy-guide.md`](https://github.com/hearthroom/components-community/blob/main/cards/wolf6/docs/strategy-guide.md) | 给 AI 席位看的打法手册。 |
| [`art`](https://github.com/hearthroom/components-community/blob/main/cards/wolf6/art)、[`promo`](https://github.com/hearthroom/components-community/blob/main/cards/wolf6/promo) | 立绘、背景和实机截图。 |

### `rules.mjs` 常用的导出

| 名称 | 说明 |
|---|---|
| `makeWolf(options)` | 生成游戏定义，交给 `game-core` 的 `createGame`。 |
| `BOARDS`、`boardOf(seats, level)` | 各人数与难度的身份配置。 |
| `levelsFor(seats)` | 这个人数有哪些难度。 |
| `nightSteps(seats, level)` | 夜晚的行动顺序。 |
| `PERSONAS` | 内置人物的说话方式。 |

## 错误处理

| 情况 | 原因与处理 |
|---|---|
| `ERR_MODULE_NOT_FOUND` | `boards.mjs` 没有放在 `components-community` 文件夹，或在别的文件夹运行。 |
| 改了 `BOARDS`，结果没变 | 难度名称写错时不会报错，`boardOf` 会改用标准局。名称只有 `easy`、`standard`、`advanced`。 |
| 改规则后测试失败 | 测试是按现在的规则写的。确认是有意改的，再把测试一起改掉。 |

## 限制与常见问题

**可以改成自己的游戏发布吗？**
可以，代码采用 MIT 许可证，请保留许可证文件。图片由 AI 生成，也包含在内。

**怎么变成可以预览、推送的卡片？**
在刚才下载的 `components-community` 中运行以下命令。需要 Node.js 22 以上和 [Hearthroom CLI](https://cli.hearthroom.club)。请保留完整的 Git 历史和标签，构建时会用它们锁定组件版本。

```sh
cd ..
git clone https://github.com/hearthroom/components
cd components
npm ci
node scripts/build-demo-card.mjs --card ../components-community/cards/wolf6 --engine dom --hosting library --out ../my-werewolf
cd ../my-werewolf
hearthroom card check
hearthroom game preview --serve --open
```

最后一行会打开单人预览。AI 回复是模拟的，无需登录或花积分。要试多人模式，先按 Ctrl+C 停止预览。

- 改过的文件要先在 `components-community` 提交（commit）再构建，脚本不接受还没提交的文件。
- 在 `cards/wolf6/card.json` 换上自己的名称和简介。
- 游戏主程序会成为一个有公开网址的文件，任何人都能读到。

**怎么试多人房间？**
想在本地浏览器直接体验模拟多人房（不用登录、不花积分），在 `my-werewolf` 里运行：

```sh
hearthroom game preview --players 2 --open
```

先打开 P1，点击“和朋友玩”。等候室出现“邀请朋友”后，再打开 P2。P2 入座后，房主点击“开始”。每局发牌时，真人和 AI 一起随机排座。看身份牌确认自己的号码，重新连接也不会换号。也可以在 `components-community` 中运行离线测试。

```sh
node --test test/wolf6-multi-human.test.mjs test/wolf6-multiplayer-ending.test.mjs
```

要在站上试玩，先在构建好的卡片文件夹中运行 `hearthroom card push`。打开自己的卡片，点击“和朋友玩”，再点“邀请朋友”，把链接发给能打开这张卡的朋友。朋友可以入座或旁观。启用 AI 补位时，空位由 AI 补满。分出胜负后，玩家和旁观者都能看到身份和复盘。

**包含其他作品的人物吗？**
不包含。同人角色包另外制作，不在这份源代码里。要做自己的一桌人物，看[角色包说明](https://github.com/hearthroom/components-community/blob/main/cards/wolf6/docs/character-packs.md)（英文）。

**和正在玩的卡片是同一份吗？**
0.2.0 包含单人局、多人房间与随机排座。示例和线上卡片分别发布。

**玩一局要花积分吗？**
线上使用 AI 可能会花积分，请看游戏里的提示。看源代码、跑测试和本地预览都免费。
