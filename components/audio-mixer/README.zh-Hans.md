# 音频混音器

在 Web Audio 上混合实录配乐、多组环境循环与短音效。内置手机首次点击解锁、平滑切场淡换（快速切换不重叠）、重点音效自动压低背景音、切走标签页立即静音，以及离场完整释放资源。

组件只管理混音、解码缓冲与音频生命周期；游戏状态、素材清单与切场规则留在你的卡片或引擎里。加载可直接接入 `game-core` 的 `assets.audioBytes` 复用下载与释放，也可以不装 `game-core` 单独使用，并支持传入引擎已有的 `AudioContext` 和输出节点。

**什么时候用**：作品使用实录音频文件（MP3、OGG、WAV），需要在不同场景间淡换配乐、叠加多条环境音或让重点音效压低背景时。无需音频文件的程序音效请用 `community/sfx-synth`。

![音频混音器总线路由、淡换、压低背景与生命周期示意图](media/cover.webp)

*`community/audio-mixer` — 总线混音、切场淡换、重点音效压低背景与切页静音。*

## 安装

```sh
hearthroom component add community/audio-mixer --dir my-game
hearthroom media manifest my-game
```

`assets/components/community/audio-mixer@1.0.0/` → `use('audio-mixer')`

建议通过 `use('audio-mixer')` 或素材清单短键加载入口，之后升级版本不必改路径；增删音频文件后记得重跑 `hearthroom media manifest my-game`。

## 最小示例

### 搭配 `game-core` 与引擎已有的 `AudioContext`

```js
const { createAudioMixer } = await use('audio-mixer');

const mixer = createAudioMixer({
  assets: game.assets,                     // 直接接入 game-core 的 audioBytes 与 releaseAudio
  audioContext: threeCtx.listener.context, // 可选：复用引擎已有的 AudioContext
  destination: threeCtx.listener.gain,     // 可选：连接到引擎输出节点
  volumes: { music: 0.7, loops: 0.6, effects: 0.9 },
});

const ac = new AbortController();
mixer.attachUnlock(stageEl, ac.signal);
mixer.attachLifecycle({ sdk, signal: ac.signal });

mixer.setScene({
  music: 'harbor-theme',
  loops: ['sea-wind', 'rain'],
  preload: ['bell', 'coin'],
});

// 重点音效播放时自动压低配乐与环境音，播完平滑恢复
mixer.play('bell', { priority: true });

// 离场时清理全部发声节点与监听；传入的外部 AudioContext 不会被关闭
sdk.on('dispose', () => {
  ac.abort();
  mixer.dispose();
});
```

### 不装 `game-core` 单独使用

```js
const { createAudioMixer } = await use('audio-mixer');

const mixer = createAudioMixer({
  fetchBuffer: (key) => fetch(url(`audio/${key}`)).then((r) => r.arrayBuffer()),
});
const ac = new AbortController();
mixer.attachUnlock(document, ac.signal);
mixer.attachLifecycle({ signal: ac.signal });
mixer.setScene({ music: 'tavern', loops: ['hearth'] });
```

## API

### `createAudioMixer(options)`

| 选项 | 默认值 | 说明 |
|---|---|---|
| `assets` | `null` | `game-core` 素材接口（优先走 `audioBytes` 并在解码后调用 `releaseAudio`，旧版回退 `url`）。 |
| `fetchBuffer` / `load` | `null` | 单独使用的加载函数 `(key) => Promise<ArrayBuffer \| TypedArray \| AudioBuffer>`。 |
| `buffers` | `null` | 预先解码好的 `AudioBuffer` 映射（`Map` 或对象）。 |
| `tracks` | `null` | 单轨设置：`{ gain?, loopStart?, loopEnd?, offset?, duration? }`。 |
| `audioContext`, `destination` | 首次解锁时创建 | 传入已有的 `AudioContext` 与输出节点；所有权归调用方，`dispose()` 绝不关闭它。 |
| `volumes` | `{ master: 1, music: 0.8, effects: 1, muted: false }` | 各总线音量（`0..1`）；未指定 `loops` 时环境音跟随 `effects`。 |
| `fadeSeconds` | `0.25` | 切场淡入淡出秒数。 |
| `duckLevel`, `duckAttack`, `duckRelease` | `0.45`, `0.015`, `0.08` | `priority: true` 播放时的背景压低倍率与压低／回升时间。 |
| `maxEffects`, `maxCachedBuffers` | `16`, `64` | 同时短音效上限与解码缓存上限（不淘汰当前场景在播曲目）。 |
| `boost` | `1` | 所有声音一起放大（`1..16`，1 为不变）。适合录得偏小声、手机上听不清楚的音频。 |
| `retryBaseMs`, `retryMaxMs` | `1500`, `30000` | 场景音频下载失败时的指数退避重试上下限（毫秒），网络恢复自动接回且断线不狂刷。 |
| `onError` | `null` | 可选错误回调 `(error, { key, stage })`，覆盖 `load`、`decode`、`unlock`。 |

### 实例方法与属性

| 成员 | 说明 |
|---|---|
| `await unlock()` | 创建或唤醒 `AudioContext`，解锁成功后自动开始已设置的场景；返回布尔值。 |
| `attachUnlock(target?, signal?)` | 监听 `pointerdown`、`pointerup`、`touchend`、`keydown` 直到 `detach()`／`abort`／`dispose()`，首击解锁及接完电话变 `interrupted` 后再点都能救回；返回 `detach()`。 |
| `attachLifecycle({ document?, window?, sdk?, signal? })` | 切页隐藏、`pagehide` 与舞台关闭时立即静音（监听 `sdk.stage.el()` 属性，不抢占平台返回条，重开舞台自动恢复）、`online` 自动补载，在 `sdk` `dispose` 自动回收；返回 `detach()`。 |
| `setScene({ music?, loops?, preload?, fadeSeconds? })` | 新配乐解码完成后再与旧曲同步淡换（避免慢网空拍；新曲下载不到时，旧曲继续播放并自动重试；`music: null` 立即淡出）、比对环境循环保留续播不中断，并预载 `preload` 音频。 |
| `await preload(keys)` | 预先加载并解码指定音频。 |
| `play(key, { volume?, priority?, delay?, rate?, detune?, offset?, duration? })` | 播放短音效，返回 `{ stop() }`；未解锁、静音或尚未解码完成时返回 `null`，不堆积过时音效。 |
| `setVolumes({ master?, music?, loops?, effects?, muted? })`, `setMuted(bool)` | 平滑更新音量与静音状态。静音时，自建的 `AudioContext` 会一并休眠省电，取消静音后音乐从原处接着播放；外部传入的不受影响。 |
| `pause()`, `resume()`, `stop({ fadeSeconds? })` | 暂停／恢复输出，或停止所有声音并清空当前场景。 |
| `setBuffer(key, audioBuffer)`, `evict(key)` | 直接注册或移出解码缓冲。 |
| `dispose()` | 停止所有声音、释放未完成 `assets.releaseAudio`、移除全部监听、断开总线，仅关闭自建的 `AudioContext`。 |
| `unlocked`, `muted`, `paused`, `disposed`, `volumes`, `scene`, `activeVoices`, `cachedKeys`, `context` | 只读状态与诊断信息。 |

## 常见问题

**手机还没点之前、或接完电话回来没声音怎么办？**
手机浏览器要求在首次手势后才能开启音频，iOS Safari 接完电话也会把 `AudioContext` 切到 `interrupted`。`attachUnlock(root, signal)` 会持续待命直到 `dispose()` 或 `signal` 中止，首击与后续中断都能靠下一次点击救回。

**玩家按返回离开舞台、再点“回到游戏”时会一直静音吗？**
不会。`attachLifecycle({ sdk, signal })` 直接监听 `sdk.stage.el()` 的 `data-stage` 属性（不订阅 `stage:close`，不影响平台自身的返回游戏条），离开舞台立即静音、重开舞台自动恢复，作者不必记住调用 `resume()`。

**传入 Three.js 或 Phaser 的 `AudioContext` 后，调用 `dispose()` 会把它关掉吗？**
不会。外部传入的 `AudioContext` 与 `destination` 所有权仍归引擎，`dispose()` 只会停止混音器自身的发声并断开内部节点。

**MP3 循环接缝有一点空白怎么处理？**
MP3 编码头尾常带少量填充采样，可在 `tracks` 中指定精确循环点（例如 `{ rain: { loopStart: 0.03, loopEnd: 7.96 } }`），或改用 OGG／WAV。

**快速连续切场三次，还没下载完的旧配乐会不会突然叠出来？**
不会。每次 `setScene()` 都会推进场景世代号，已被替代的下载或解码完成时会直接忽略，确保同一时间不会有两首配乐重叠。

**很多声音同时响起会破音吗？**
不会。输出设有上限，再多声音也不会超过满音量。短音效有自己的限制器，大声的音效几乎不会把音乐压下去。音乐与环境音在满音量的 89% 以下、短音效在 70% 以下、合计在 85% 以下时，声音保持原样；比这更大声的音效会稍微变小。限制器会让所有声音晚 6 毫秒，并在混音器启动 0.25 秒后开始生效。

**静音期间触发的音效，取消静音后会补播吗？**
不会。静音时 `play()` 返回 `null`；使用自建的 `AudioContext` 时，静音当下还没播完的音效也会直接结束。
