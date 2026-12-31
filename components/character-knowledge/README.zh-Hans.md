# 角色知情与传话

记录每位角色知道什么、从谁听来、记得哪个版本与信不信，只把角色听过的事交给 AI。

`community/character-knowledge` 是零依赖的纯 JSON 数据库。它把“说过的话”和“每个人各自的笔记”分开存，支持听错、刻意说谎、二手变形传话、第二来源印证与可拦截的定时送达；游戏规则、客观真相、界面与存档交由作品自行掌控。

**什么时候用**：角色对同一件事有不同版本、立场或知情范围时使用（推理审问、宫廷秘辛、商团情报、城镇传闻、私下放风声）。如果同频道内每个人看到的客观文字完全一致，单用 `community/multi-context-table` 就够了。

![庄园示例中三位角色对同一晚持有各自隔离的记忆与立场。](media/cover.webp)

*庄园示例中三位角色对同一晚持有各自隔离的记忆与立场。*

## 安装

```sh
hearthroom component add community/character-knowledge --dir my-game
hearthroom media manifest my-game
```

`assets/components/community/character-knowledge@1.0.0/dist/index.mjs`

在素材清单加载器中将安装路径映射为短键，交给 `url(...)` 读取；日后升级只需改一处映射。

## 最小示例

最简单的游戏只需要三个名字：`createKnowledge`、`record`、`knownBy`。

```js
const { createKnowledge } = await use('character-knowledge');

const know = createKnowledge();
know.record({ by: 'lin', to: 'chen', text: '北门桥今天重新开放了。' });

know.knownBy('chen'); // [{ id: 1, text: '北门桥今天重新开放了。', from: 'lin', origin: 'lin', stance: 'heard', ... }]
know.knownBy('zhou'); // []（周没听过，所以是空的）
```

## API

| 方法 | 用途 |
|---|---|
| `createKnowledge(options?)` | 创建全新纯 JSON 状态，或接上存档中的 `state`（选填 `limits`、`onReceive`、`onRehear`）。 |
| `record(input)` | 记下一条新宣称（`by`、`to`、`text`，选填 `tags`、`byStance`、`derivedFrom`、`ref`、`due`、`perceived`、`revealAudience`）。 |
| `share(claimId, to, opts?)` | 把既有宣称立刻转告更多人（可接 `onRehear` 处理第二来源印证），或加 `due` 排程之后送达。 |
| `deliver(now, opts?)` | 按确定顺序派发到期排程、遗忘过期非固定笔记，并回收无引用的旧宣称。 |
| `cancelPending(filter?)` | 按 `seq`、`claimId`、`to`、`via`、`from` 拦截取消尚未到期的排程项目。 |
| `updateNote(actor, claimId, patch)` | 更新单一角色的 `stance`、`origin`、`read`、`pinned`、`perceived`（传 `null` 还原原文）、`perceivedTags`、`perceivedMeta`、`with`；没听过则返回 `false`。 |
| `forget(actor, claimId?)` | 移除单笔笔记（含 `pinned`），或清空退场角色全部笔记与待送排程，并回收无引用旧宣称。 |
| `knownBy(actor, query?)` | **喂给 AI 的唯一读取入口。** 只返回 `actor` 听过的事，可筛 `tags`（任一命中）、`allTags`（全部命中）、`stances`、`excludeStances`、`unreadOnly`、`sort`（`'recent'` 或 `'unread-first'`）与 `limit`。 |
| `whoKnows(claimId, filter?)` | **游戏规则专用。** 查目前有哪些角色持有这条笔记与各自立场，切勿直接塞给 AI。 |
| `trace(claimId)` | **游戏规则专用。** 沿 `derivedFrom` 回溯转述改写链，切勿直接塞给 AI。 |

## 常见问题

**为什么不收客观真假 `truth`？** 真相留在游戏自己的状态（或服务端 `context-kit` 裁判 preset）。组件里没有真相，`knownBy` 就不会带出真相。

**`stance` 有会自动隐藏条目的特殊关键字吗？** 没有。除了默认 `'know'`（发言者）与 `'heard'`（听闻者），`stance` 只是普通字符串，没有任何魔术字；写成 `'refuted'`、`'fabricated'` 或 `'doubt'` 都不会自动隐藏，需要过滤时由查询端传 `excludeStances`。

**听错或转述时少填了选填字段会不会漏数据？** 默认采用保守原则——少填只会让 AI 知道得更少，不会更多。有 `perceived` 却没填 `perceivedTags` 时标签为空数组，也不会带出原宣称的 `meta`；凡转述（带 `derivedFrom` 或由非原发言者 `share`）未明说 `origin` 时一律为 `null`；同场见证人 `with` 默认不记，除非明确开启 `revealAudience: true` 或传 `with`。

**怎么把存档控制在 64 KiB 内？** 设 `limits: { maxNotes, maxAge }` 让过期闲聊自动淘汰、退场角色调用 `forget(actor)` 释放空间、关键线索挂 `pinned: true`；全场人人都知道的世界大事留在一般游戏状态，不要复制成每人一份笔记。

**用了这个组件，AI 还会说漏吗？** 会。组件只管你从 `knownBy()` 拿到的内容。写在角色设定、世界书、共用提示词或同一段对话记录里的事，角色一样看得到，AI 也可能自己猜中。秘密不要写在那些地方，绝对不能曝光的事由游戏规则把关。
