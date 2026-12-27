# 角色行动选择

为队友、对手或事件列出可行动作与分数，让角色按指令选择下一步，离线也能回放。

**什么时候用**　队友要救人还是守点，或事件有多种走向时适用。固定顺序用列表即可。游戏负责保存状态，执行前再次检查动作是否合法。

![抢占据点的示例中，八名机动队员收到限定指令。](media/cover.webp)

*抢占据点的示例中，八名机动队员收到限定指令。*

## 安装

```sh
hearthroom component add community/local-decision --dir my-game
hearthroom media manifest my-game
```

`assets/components/community/local-decision@1.0.0/dist/index.mjs`

在资源清单加载器中给安装路径分配短键，交给 url 读取。升级时只需更新映射。

## 最小示例

偏好只加分。硬指令用 allow 限制可选动作。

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

| JS | 角色行动选择 |
|---|---|
| `pick(actions, options)` | 选择合法动作 ID 或返回 null。开启 debug 可查看 trace。 |
| `step(state, {tick, actors}, options)` | 按模拟步轮流决策，保存 state。受到攻击或指令改变时标记 wake。 |
| `resolvePlan(previous, request, reply, now)` | 只有结算完成且未过期的策略同时在两份列表中才采用。否则沿用仍合法的上一项，再用默认值或 null。 |

```js
const { step } = await use('local-decision')
const actions = [{id:'aid', legal:true, score:4, estimate:{score:5, expiresAt:12}}]
const actors = [{id:'ally', actions, wake:true}]
const {state, choices} = step(null, {tick:10, actors}, {seed:'team', interval:4, batchSize:2})
```

## FAQ

**指令冲突怎么办？** 只能选择 allow 内的合法动作。空列表代表待命。

**怎么调难度？** 调大 interval 会延迟反应。mistake 设为 {chance:0.1, top:3, gap:1} 让角色偶尔选择分数接近的动作。margin 减少反复切换。回放须使用相同种子、输入顺序和步数。

**可以接小模型吗？** scoreFn 必须同步。先用 Worker 或 GPU 计算，把 estimate 放进对应动作。观测变化就丢弃旧值，到 expiresAt 改用原分。本地选择不调用模型服务。可选的将军沿用平台 context，可能扣点。
