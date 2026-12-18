# 對話分拍閱讀器

`community/beat-pager` 把 AI 串流回覆自動拆成一拍一拍的對話框與說話者表情，讓玩家點一下補完當拍、再點一下推進，並支援翻回前拍與自動閱讀；回覆還在串流時會持續在尾端追加新拍，不會把玩家拉回第一句。

所有解析文字一律以純文字（`textContent`）渲染，不執行任何 HTML；配色跟隨對話頁深淺主題，內建五種語言（繁、簡、英、日、韓）。

**什麼時候用**：適合視覺小說（ADV）、劇情向文字冒險與雙面混合卡，把長篇 AI 回覆變成好讀的逐拍對話框，並輸出標準事件接給 `community/adv-kit` 換背景與立繪。如果卡片維持一般聊天氣泡、不需要分拍推進，就不必裝這個組件。

![使用 community/beat-pager 呈現的分拍對話框與前文回顧](media/preview.webp)

*使用 `community/beat-pager` 呈現的分拍對話框，顯示前文回顧、說話者名牌與表情標籤*

## 安裝

```sh
hearthroom component add community/beat-pager --dir my-card
hearthroom media manifest my-card
```

跑完第二行後，在素材清單裡幫 `dist/index.mjs` 取一個短鍵名（例如 `beat-pager`）。

## 最小範例

```js
const { createBeatPager, toAdvKitStep } = await import(url('beat-pager'));

const pager = createBeatPager({
  sdk,
  parser: {
    speakers: ['琴里', '十香'],
    expressions: ['normal', 'smile', 'surprised'],
    expressionAliases: { 得意: 'smile', 驚訝: 'surprised' },
    sceneKeys: { 星港茶館: 'teahouse' },
  },
  onBeat: (beat, meta) => {
    // 搭配 community/adv-kit 時，直接交給場景導演換景與立繪：
    // director.step(toAdvKitStep(beat), () => drawSprite(beat.speaker, beat.expr));
  },
  onEnd: () => {
    choicesPanel.hidden = false;
  },
});

const unmount = pager.mount(document.querySelector('#dialogue-slot'));
const unbind = pager.bindSdk(sdk);

// 離開時清理：
// unbind(); unmount(); pager.dispose();
```

## API

### `createBeatPager(options)`

建立對話分拍閱讀器並回傳凍結控制物件。

| 參數 | 必填 | 預設值 | 說明 |
|---|---|---|---|
| `sdk` | 否 | `null` | 用來自動偵測玩家語系 |
| `locale`、`copy` | 否 | 自動偵測 | 指定語系或覆寫 `BEAT_TEXT` 內的任一介面字串 |
| `parser` | 否 | `{}` | 傳給 `parseBeatScript` 的解析設定（`speakers`、`speakerAliases`、`expressions`、`expressionAliases`、`defaultExpression`、`sceneKeys`、`maxLineLength`） |
| `speakerColors` | 否 | `{}` | 說話者名牌的顏色對照表 |
| `backlogLines` | 否 | `2` | 當前拍上方顯示的淡出前文拍數（設 `0` 為純單框模式） |
| `charsPerSecond` | 否 | `36` | 打字機每秒顯示字數（開啟減少動態時會直接顯示全文） |
| `autoPlayDelayMs` | 否 | `1400` | 自動閱讀模式下每拍播完後的停頓毫秒數 |
| `reducedMotion` | 否 | `'auto'` | `'auto'` 跟隨系統 `prefers-reduced-motion`，也可手動指定布林值 |
| `onBeat(beat, meta)` | 否 | — | 切換至新拍時呼叫；歷史回訪或往回翻時 `meta.animate` 為 `false` |
| `onEnd(meta)` | 否 | — | 讀完完整回覆的最後一拍時呼叫 |

### 控制方法與純函式匯出

| 成員 | 說明 |
|---|---|
| `mount(container)` | 在 `container` 內繪製對話框與控制列，並回傳移除函式 |
| `bindSdk(sdk, options?)` | 自動接上 `message:stream`、`message:done` 與 `conversation:switch` 重置 |
| `setPage(key, text, { complete?, startAt?, history? })` | 餵入串流或完整回覆；相同 `key` 只會追加尾拍不重置位置；`history: true` 直接完整顯示不播動畫 |
| `next()`／`advance()` | 打字中先補完當拍；已顯示全文時進下一拍，到尾拍則標記結束 |
| `prev()`／`goTo(index)`／`skipToEnd()` | 退回上一拍、直跳指定拍、或跳到最後一拍（皆不重播動畫） |
| `setAutoPlay(enabled)`／`toggleAutoPlay()` | 開啟或關閉自動閱讀 |
| `finishTyping()`／`reset()`／`dispose()` | 立刻補完當拍、清空狀態、或移除全部計時器 |
| `parseBeatScript`、`stripBody`、`normalizePunct`、`splitSpeechBody`、`splitLongProse`、`parseSceneHeader`、`toAdvKitStep`、`createBeatPagerCore` | 容錯解析器與無介面核心狀態機 |

## 常見問題

**串流更新時會不會一直把閱讀位置重置回第一拍？**
不會。只要傳入相同的訊息 `key`，閱讀器只會把新寫完的拍追加在尾端，並保留玩家目前停住的拍數；正在打字的最後半行也會暫緩到換行或串流完成才出現。

**模型寫出未登錄的龍套角色、全形半形混雜，或在收引號後直接接旁白會壞掉嗎？**
不會。未登錄角色只要帶表情或冒號仍會正常拆出台詞與名牌（`knownSpeaker: false`）；中日文相鄰的半形標點與未知說話人 `???` 會自動統一；收引號後的旁白會自動拆成下一拍，也不會把「她沒有說『名字』」誤判成有人說話。
