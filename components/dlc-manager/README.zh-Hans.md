# 游戏内 DLC 管理

`community/dlc-manager` 在游戏里列出你为这张卡发布的 DLC，显示哪些已启用，玩家不用离开游戏就能开关。页面刷新前，它会先保存游戏；刷新后带玩家回到原来的画面，并说明改了什么。

列表只包含卡片作者自己的 DLC，不列出玩家制作的扩展包。你可以直接用现成的列表，也可以只取状态和开关，自己画界面。

**什么时候用**：游戏有人物包、地图、剧情这类 DLC，想让玩家在游玩时就能找到。如果只是要切换某个 DLC 里的世界书分包，请用 `sdk.workshop.packs`。

![community/dlc-manager 在游戏设置页画出的 DLC 列表](media/preview.webp)

*`community/dlc-manager` 在游戏设置页画出的 DLC 列表*

## 安装

```sh
hearthroom component add community/dlc-manager --dir my-game
hearthroom media manifest my-game
```

文件会放在 `assets/components/community/dlc-manager@<版本>/`。建议在素材清单里给 `dist/index.mjs` 起一个短键名，比如 `dlc-manager`，以后升级就不用改代码。

## 最小示例

```js
const { createDlcManager } = await import(url('dlc-manager'));

const dlc = createDlcManager({
  sdk,
  beforeReload: () => (playing ? game.save.checkpoint() : true),  // 保存游戏；保存失败就不会切换
  screen: () => currentScreen,                                    // 小型 JSON 值，刷新后原样交还
  onResume: (screen) => openScreen(screen),                       // 刚因为切换 DLC 而刷新
});

await restoreGame();                                              // 你自己的代码：先读回存档
await dlc.load();

// 在设置页：
const remove = dlc.render(document.querySelector('#dlc'));
```

## API

### `createDlcManager(options)`

| 参数 | 必填 | 说明 |
|---|---|---|
| `sdk` | 是 | 沙盒页的 `sdk`；普通页传 `window.stage` |
| `beforeReload({ id, on })` | 是 | 保存游戏。抛出错误、返回 `false` 或 `{ ok: false }` 时不会切换。平台最多等 5 秒。还没开局时 `game.save.checkpoint()` 没有东西可存、会报告失败，这时请返回 `true` |
| `screen()` | 否 | 返回刷新后要回到的画面，格式是小型 JSON 值 |
| `onResume(screen)` | 否 | 刷新后的页面读到列表时调用一次，带回 `screen()` 当时的值 |
| `words(item)` | 否 | 已发布的名称或简介太长时，返回自己的 `{ name, summary }`。`summary: ''` 会不显示简介 |
| `locale`、`copy` | 否 | 指定语言，或换成自己的文字。`copy: { title: '船队补给' }` 会改标题 |
| `store` | 否 | 跨刷新保存记录的 `{ get, set, remove }`，要直接返回结果，不能用 Promise。默认用当前标签页的 `sessionStorage` |

### 方法

| 方法 | 说明 |
|---|---|
| `render(container, { heading? })` | 画出列表，返回移除用的函数。`heading: false` 不显示标题 |
| `load()` | 读取列表。页面开始时调用一次；`render()` 也会调用 |
| `set(id, on)` | 开关一个 DLC。请直接在点击处理函数里调用 |
| `getState()`、`subscribe(listener)` | 当前状态和变动通知；`subscribe` 返回取消订阅的函数 |
| `dismiss()`、`dispose()` | 清掉结果消息；停止全部运行 |

一页创建一个管理对象就好，`render()` 可以调用多次。

### 状态

| 字段 | 说明 |
|---|---|
| `phase` | `loading`、`ready`、`error`；平台没有提供这项功能时是 `unsupported` |
| `scope` | `chat`：只改这段对话。`new`：还没有对话，会用在之后的新对话 |
| `canChange` | 玩家没有登录时是 `false` |
| `items` | `{ id, name, summary, coverUrl, rating, kinds, on, state, costs, reloads, confirm, locked }` |
| `busy` | 切换进行中是 `{ id, on, reloading }` |
| `notice` | 最近一次的结果：`{ kind: 'changed', … }` 或 `{ kind: 'failed', key, … }` |

`createDlcCore` 的用法相同，但没有 `render()`、`locale` 和 `text`。`DLC_TEXT` 是五种语言的文字。

## 常见问题

**为什么点了没有切换？**
有画面内容的 DLC 需要刷新页面，`beforeReload` 失败时平台会保留原来的设置。请确认保存能在 5 秒内完成。

**为什么有些 DLC 没有开关？**
你设成默认添加的 DLC，要等对话开始后才能停用。在那之前，列表会写明原因，不放开关。

**切换会影响正在进行的游戏吗？**
页面会刷新，所以要从存档恢复游戏。如果 DLC 提供人物这类数据，请在开局时把这一局要用的内容复制到游戏状态里。

**怎么配合卡片的外观？**
列表使用卡片的 `--chat-*` 颜色。组件样式放在 CSS layer 里，你在卡片里给 `.hr-dlc-row` 等 `.hr-dlc-*` 写的普通样式会优先。

**有个 DLC 没有名称和封面，是坏了吗？**
不是。玩家确认年龄之前，平台不会提供这两项。列表会标明限 18 岁以上，玩家启用时由平台打开年龄确认。
