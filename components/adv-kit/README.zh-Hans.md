# 视觉小说套件

做视觉小说要用的功能：换场景时的淡入与黑幕、会眨眼说话的立绘、配乐切换、图鉴解锁，以及存档与回溯。每一项都能单独使用。

它负责决定何时换哪张图，画面由你的卡片呈现。背景图、对话框、存档画面、图片和音乐要自己准备。

**什么时候用**：有场景、立绘或图鉴的剧情卡。要把 AI 回复变成一句一句的对话框，搭配 `community/beat-pager`。只想在普通聊天里放一张图时，不需要它。

![用 adv-kit 切换场景的视觉小说画面，有背景、立绘与对话](media/cover.webp)

*用 adv-kit 切换场景的视觉小说画面，有背景、立绘与对话*

## 安装

要加进现有的卡片，先安装组件，它需要的其他组件会一起装好。

```sh
hearthroom component add community/adv-kit --dir my-game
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
hearthroom component add community/adv-kit --dir my-game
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
  const { createSceneTable, createSceneDirector } = await use('adv-kit');

  sdk.stage.open('full');
  const root = document.createElement('div');
  root.style.cssText = 'position:relative;height:100dvh;color:#fff;transition:background-color .6s';
  sdk.stage.el().append(root);
  root.innerHTML = '<p id="line" style="padding:24px;font-size:20px"></p>'
    + '<strong id="caption" style="position:absolute;left:24px;bottom:96px;z-index:2;font-size:28px"></strong>'
    + '<div id="black" style="position:absolute;inset:0;background:#000;opacity:0;pointer-events:none"></div>'
    + '<button id="next" style="position:absolute;left:24px;bottom:24px;z-index:3;min-height:44px">下一幕</button>';
  const [line, caption, black, next] = ['line', 'caption', 'black', 'next'].map((id) => root.querySelector('#' + id));

  const director = createSceneDirector({
    table: createSceneTable({
      places: ['cafe', 'park'],
      backgrounds: { 'cafe@day': '#b5793c', 'cafe@night': '#3b2a55', park: '#2f6b40' },
    }),
    paint: (color) => { root.style.backgroundColor = color; },
    veil: (on, ms) => { black.style.transition = `opacity ${ms}ms`; black.style.opacity = on ? 1 : 0; },
    card: (text) => { caption.textContent = text || ''; },
    later: (fn, ms) => setTimeout(fn, ms),
    cancelLater: (id) => clearTimeout(id),
  });

  const pages = [
    { key: 'cafe', place: '咖啡馆', time: '14:00', text: '午后的咖啡馆，客人不多。' },
    { key: 'cafe', place: '咖啡馆', time: '20:00', text: '同一家店，天已经黑了。' },
    { key: 'park', place: '公园', time: '21:00', text: '你们走到公园。' },
  ];
  let i = 0;
  const show = () => {
    const page = pages[i++ % pages.length];
    director.step(
      { pre: [{ t: 'head', head: { day: 1, place: page.place, time: page.time } }, { t: 'scene', key: page.key }] },
      () => { line.textContent = page.text; },
    );
  };
  next.onclick = show;
  show();
}
```

`sdk` 是平台提供给每张卡片的接口。`use('代号')` 按素材清单加载已安装的组件，不用写版本号，所以更新组件时代码不必改。`paint`、`veil`、`card` 是你要提供的三个函数：换背景、盖上黑幕、显示地点名称。这里用颜色代替背景图，换成图片时，把 `backgrounds` 的值改成图片文件的网址，再在 `paint` 里设置背景图。

**4. 更新素材清单，打开预览。**

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

打开终端里显示的网址就能看到画面，按 Ctrl-C 结束预览。

**会看到什么**：棕色背景和第一句话。按“下一幕”，同一家店的背景淡成紫色；再按一次，画面先全黑并显示“公园”，再亮成绿色。

## API

### 场景

| 函数 | 说明 |
|---|---|
| `createSceneTable({ places, backgrounds, … })` | 登记有哪些地点和背景。`backgrounds` 的名称写成 `地点` 或 `地点@时段`，时段是 `dawn`、`day`、`dusk`、`night`。`places` 用小写英文。 |
| `createSceneDirector({ table, paint, veil, card, later, cancelLater, … })` | 决定怎么换场景。前六项必填。 |

`createSceneTable` 选填：`specials`（特殊场景）、`timeWords`（能识别“傍晚”这类中文时段，例如 `[['dusk', /傍晚/]]`）、`skipOf`（判断哪一句代表时间跳过）。

`createSceneDirector` 选填：`load(file)` 预先加载图片、`cardText(plan)` 决定标题卡写什么、`reduced()` 和 `fast()` 返回 `true` 时缩短转场、`fallbackFile` 是第一张背景就找不到时的替代图。

`createSceneDirector` 返回对象的方法：`step({ pre, b }, body)` 换到下一句，`body` 在适合显示文字时调用；`snap()` 立刻完成转场；`reset()`、`state()`、`detail()`、`dispose()`。

| 换了什么 | 转场 |
|---|---|
| 同一地点，时段或背景不同 | 直接淡入，0.6 秒 |
| 换地点 | 变黑再亮，约 1.3 秒，并显示地点名称 |
| 换到更晚的日期，或时间跳过 | 变黑再亮，约 2.6 秒 |

### 遮罩转场

| 函数 | 说明 |
|---|---|
| `createCoverTransition({ root, label, … })` | 用整片遮罩盖住画面，盖满时换内容。`label` 是函数，返回“跳过”按钮的文字。用 `run(kind, commitAction)` 播放。`kind` 是 `'fade'` 或 `'none'` 时不播动画。 |
| `transitionCss(config?)` | 返回遮罩的 CSS 文字，要自己放进 `<style>`。 |

### 立绘、配乐与图鉴

| 函数 | 说明 |
|---|---|
| `createSpriteDiff({ layers })` | 在立绘上叠眨眼与张嘴的图。`bind(el, img, key)` 绑定，`talk(el, true)` 开始说话、`talk(el, false)` 停止。 |
| `createMusicBinding({ scenes, fallback, … })` | 场景代号对应到配乐。`connect(load)` 接上你的播放器，播放器要有 `unlock()` 和 `music(scene, mix)`。 |
| `createGallery(store, allowedEntries, { key })` | 记录解锁了哪些图。`store` 可以直接用 `sdk.save`，`allowedEntries` 是 `[{ id, actor }]`。 |
| `createSwitch({ has, load, commit, clear })` | 换立绘或服装。连续切换时以最后选的为准。 |

### 存档与回溯

| 函数 | 说明 |
|---|---|
| `createRewindHost({ on, isAllowed, archive })` | 记住当前是哪段对话、哪一句，供图鉴与存档使用。 |
| `createViewSync({ read, producer, getContext })` | 把当前画面交给 `createRewindHost`。 |
| `startIdentitySeed({ archive, producer, host })` | 打开页面时补上当前对话的编号。 |
| `createArchiveSession(host, { isActive })` | 平台存档的操作：`list()`、`prepare(动作, 对象)`、`confirm(ticket)`。 |
| `createHistoryReader({ history, reduce })` | 读完整段对话记录，算出当前进度。 |
| `createSlotMeta(store, { key })` | 存档格的说明文字：日期、地点、最后一句。 |
| `createShardStore({ save, prefix, hash, runOf, turnOf })` | 把每回合的状态分散存进 `sdk.save`。 |
| `createReadPosition({ store, hash })` | 记住读到第几句。 |
| `logRows(list, parse, { decodeUser })`、`latestOf(list, parse)` | 生成回顾列表、找出最后一句。 |
| `onLeave(document, window, fn)` | 玩家离开页面时调用 `fn`，可能连续调用两次。 |

另外导出 `clockHour(text)`（读出 `20:00` 的小时）与 `DURATIONS`（默认的转场时间）。

### 让图鉴记录玩家看过的图

图片要照这个顺序登记，才会记录：

1. `createRewindHost` 创建 `host` 和 `producer`，再调用 `startIdentitySeed`。
2. `host.on('performed', (event) => gallery.recordPerformed(event, host.getContext()))`。
3. 显示一句时调用 `createViewSync` 的 `await captureBeat()`，拿到 `beat`。
4. 先调用 `producer.watch(beat, { image, actor, itemId, isVisible })`，再设置图片的 `src`。顺序反过来就不会记录。

## 错误处理

必填的项目没给时，创建函数会抛出 `TypeError`：

| 消息 | 原因与处理 |
|---|---|
| `scene table` | `createSceneTable` 少了 `places` 或 `backgrounds`。 |
| `scene director ports` | `createSceneDirector` 六个必填项目少了一个。 |
| `transition ports`、`transition:kind`、`transition:commit` | 遮罩转场少了 `root`、`label`，或 `run()` 的参数不对。 |
| `gallery permission entry` | 图鉴代号要用小写英文开头，只能有小写英文、数字和连字符。 |
| `rewind host ports`、`view sync ports`、`archive session ports` 等 | 那个函数的必填项目没给齐。 |

存档操作不抛错，会返回 `{ status, code }`：

| `code` | 处理 |
|---|---|
| `LIMIT_REACHED` | 平台存档格满了，请玩家删掉一格。 |
| `BUSY` | 回复还在生成，或上一个动作还没完成。等一下再按。 |
| `RATE_LIMITED` | 操作太频繁，稍后再试。 |
| `INVALID_TARGET` | 打开、改名、删除之前要先调用 `list()`。 |

## 限制与常见问题

**换地点后画面一直是黑的？**
`cancelLater` 要写成 `(id) => clearTimeout(id)`，不能直接传 `clearTimeout`，浏览器会拒绝执行。

**同一地点有白天和晚上的图，为什么一直显示同一张？**
有不带时段的背景（例如 `cafe`）时，会优先用它。改成只登记 `cafe@day` 和 `cafe@night`。

**找不到背景图会怎样？**
维持当前的背景。只有第一张就找不到时，才会用 `fallbackFile`。

**玩家开了“减少动态”，转场会变短吗？**
要自己传 `reduced: () => matchMedia('(prefers-reduced-motion: reduce)').matches`。遮罩转场 `createCoverTransition` 会自动处理。

**`createShardStore` 用了几个存档键？**
默认 6 个。每张卡最多 10 个，其他组件也要用，请先算好。

**离开时要做什么？**
有 `dispose()` 的对象，离开时都要调用它。`createShardStore` 和 `createReadPosition` 在离开前先调用 `flush()`。
