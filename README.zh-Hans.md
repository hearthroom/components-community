[English](README.md) · [繁體中文](README.zh-Hant.md) · [简体中文](README.zh-Hans.md) · [日本語](README.ja.md) · [한국어](README.ko.md)

# Hearthroom 社区组件

在 [Hearthroom](https://sukisuki.ai) 上写卡，很多东西不用自己从头写：从聊天里的掷骰和角色面板、一句一句的对话框、立绘和转场、音效、存档，到 2D 和 3D 游戏引擎，这里都有现成的。不管是聊天卡还是游戏卡，都能找到用得上的。每一样叫一个**组件**：一个文件夹，里面有代码、说明、版本号和开放许可，装进卡片就能用。

这些组件由社区和作者自己维护，收什么、怎么做也由社区决定。Hearthroom 提供的是发布组件的平台。

这里的游戏核心和引擎只是第一版。你可以改进它、接手维护，也可以另做一套完全不同的。要改它们，问题和修改都提到这个仓库；[官方源](https://github.com/hearthroom/components)只从这里同步稳定版本，所以这里的版本可能比官方新。已经用了某个组件的卡片，在作者自己更新之前，都会保持当初安装的版本。

## 使用组件

1. 到[组件目录](https://sukisuki.ai/zh-Hans/components)挑一个，每一页都写了它做什么、怎么用。
2. 安装 [Hearthroom CLI](https://github.com/hearthroom/cli#install)（命令行工具）。
3. 把组件加进你的卡片文件夹：

   ```sh
   hearthroom component add community/sfx-synth --dir my-card
   ```

4. 按那个组件 README 里的“最小示例”接上。如果是 AI 助手帮你写卡，让它运行 `hearthroom component guide community/sfx-synth`，会打印专门写给 AI 的说明。

想让游戏里的角色自己拿主意？把[决策指南](docs/decisions.zh-Hans.md)交给写卡助手，或用[六个示例](docs/examples/decision-model/README.zh-Hans.md)在自己的电脑上训练搭档。

## 这个仓库怎么看

想看懂一个组件，先读它的 README，再读 `AGENTS.md`，最后看 `src/`。第一个建议看 [sfx-synth](components/sfx-synth/README.zh-Hans.md)，它不需要其他组件。

| 位置 | 内容 |
|---|---|
| `components/` | 一个组件一个文件夹：说明、代码、测试、图片 |
| `cards/` | 卡片源码，其中 [wolf6](cards/wolf6/README.md) 是完整的狼人杀 |
| `contracts/` | `component.json` 等数据文件的格式定义 |
| `scripts/` | 跑测试、发布版本、制作狼人杀人物包的脚本 |
| `templates/` | 一份最简单的 README 大纲 |
| `test/` | 卡片和发布脚本的测试；组件的测试放在各自的文件夹 |
| `tools/` | 准备地图数据用的辅助代码 |
| `hearthroom-source.json` | 这个仓库有哪些组件，手动登记 |
| `hearthroom-index.json` | 发布用的索引，由 CLI 生成，不要手改 |

## 一个改动怎么上架

1. **先说一声**：想法到 Discussions 聊；bug，或已经谈好要做的事，提 issue。小修正可以跳过这步。
2. **开分支**：在你自己的 fork 里修改。
3. **跑检查**：先在自己电脑上跑，提交 pull request 后会自动再跑一次。
4. **取得同意**：改现有的组件，要它的负责人同意；新组件由社区维护者确认许可、安全，以及是不是真的像 README 写的那样能用。
5. **合并**：由社区维护者批准并合并。合并就是发布，每个新版本都会自动打上标签并列入目录。发布过的版本不能再改，之后要修就得换新的版本号。

## 参与方式

从小到大：

- 回答别人的问题，或在[现有的 issue](https://github.com/hearthroom/components-community/issues) 里补充你知道的线索。
- [反馈问题](https://github.com/hearthroom/components-community/issues/new/choose)。
- 修正说明，或改进翻译。
- 修一个 bug，并附上测试。
- 提议一个新组件，再把它做出来。

步骤都在 [CONTRIBUTING.md](CONTRIBUTING.md)（英文）。另外各有一份示例：[issue 怎么写](docs/examples/issue.md)、[pull request 怎么写](docs/examples/pull-request.md)。AI 助手请读 [AGENTS.md](AGENTS.md)。谁决定什么、怎么成为维护者，写在 [GOVERNANCE.md](GOVERNANCE.md)。每个组件由谁负责、哪些正在找人接手，看 [OWNERS.md](OWNERS.md)。

## 到哪里聊

用中文写就行。

- **有问题**：[Q&A](https://github.com/hearthroom/components-community/discussions/categories/q-a)
- **有想法**：[Ideas](https://github.com/hearthroom/components-community/discussions/categories/ideas)
- **做好了想给大家看**：[Show and tell](https://github.com/hearthroom/components-community/discussions/categories/show-and-tell)
- **即时聊天**：[Discord 频道](https://discord.com/channels/1547534113601224764/1585587095039377498)

参与时请遵守[行为准则](CODE_OF_CONDUCT.md)。代码采用 [MIT 许可](LICENSE)，附带的第三方文件列在 [NOTICE](NOTICE)。
