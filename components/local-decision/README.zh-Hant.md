# 角色行動選擇

為隊友、對手或事件列出可行動作與分數，讓角色依命令選擇下一步，離線也能重播。

**什麼時候用**　隊友要救人還是守點，或事件有好幾種走向時適用。固定順序用清單就夠了。遊戲負責存回狀態，執行前再檢查是否合法。

![搶據點範例的八名機動隊員收到限定命令。](media/cover.webp)

*搶據點範例的八名機動隊員收到限定命令。*

## 安裝

```sh
hearthroom component add community/local-decision --dir my-game
hearthroom media manifest my-game
```

`assets/components/community/local-decision@1.0.0/dist/index.mjs`

在素材清單載入器把安裝路徑對應到短鍵，交給 url 讀取。換版只需改對應。

## 最小範例

偏好只加分。硬命令用 allow 限制可選動作。

```js
export async function start({ manifest, url }) {
  const key = Object.keys(manifest.assets).find(k =>
    k.includes('/local-decision@') && k.endsWith('/dist/index.mjs'))
  const { pick } = await import(url(key))
  const actions = [
    { id: 'guard', legal: true, score: 5 },
    { id: 'aid', legal: true, score: 2 }
  ]
  const soft = pick(actions, { order: { prefer: { aid: 1 } } })
  const hard = pick(actions, { order: { allow: ['aid'] } })
  console.log(soft.id, hard.id) // guard aid
}
```

## API

| JS | 角色行動選擇 |
|---|---|
| `pick(actions, options)` | 選合法動作 ID 或回傳 null。開 debug 可看 trace。 |
| `step(state, {tick, actors}, options)` | 按模擬步輪流決策，存回 state。受攻擊或命令改變時標記 wake。 |
| `resolvePlan(previous, request, reply, now)` | 完整結算且未過期的策略須同時在兩份清單內。否則沿用仍合法的前項，再退回預設或 null。 |

```js
const { step } = await use('local-decision')
const actions = [{id:'aid', legal:true, score:4, estimate:{score:5, expiresAt:12}}]
const actors = [{id:'ally', actions, wake:true}]
const {state, choices} = step(null, {tick:10, actors}, {seed:'team', interval:4, batchSize:2})
```

## FAQ

**命令互相衝突時怎麼辦？** 只選 allow 內的合法動作。空清單代表待命。

**怎麼調難度？** 調大 interval 會延後反應。mistake 設為 {chance:0.1, top:3, gap:1} 讓角色偶爾選近分選項。margin 減少反覆換目標。重播要用相同種子、輸入順序和步數。

**能接小模型嗎？** scoreFn 必須同步。先在 Worker 或 GPU 算好，將 estimate 放進對應動作。觀測改變就丟棄舊值，到 expiresAt 回用原分。本機選擇不呼叫模型服務。選配的將軍沿用平台 context，可能扣點。
