[English](README.md) · [繁體中文](README.zh-Hant.md) · [简体中文](README.zh-Hans.md) · [日本語](README.ja.md) · [한국어](README.ko.md)

# 用六个示例教搭档先救谁

同一批求救者，换一组示例，搭档就会改选另一个人。这是一个有两个特征的线性模型，离线训练和运行都不消耗平台积分。适合已经能列出候选人、想从例子中学习取舍的场景。如果永远只看距离，直接写规则更简单。

## 在自己的电脑上试两次

复制这个目录，进入目录后用 Node.js 22 或更高版本运行。不用安装依赖。下面的命令通过标准输入和输出读写文件。训练结果要写入新文件，别覆盖原始数据。

```sh
node train.mjs near.json > near-weights.json
node check.mjs < near-weights.json
# model near

node train.mjs urgent.json > urgent-weights.json
node check.mjs < urgent-weights.json
# model urgent

echo '{}' | node check.mjs
# rules near
```

[check.mjs](check.mjs) 每次都给出相同的三位求救者。第一位离你两格，危险度 0.1。第二位离你八格，危险度 0.9。第三位虽然最近也最危险，但路已封死。模型只能给前两位排序。最后一次读到坏文件，改选最近的合法目标。

## 换成自己的示例

复制 [near.json](near.json)。每行依次填距离（0 到 10 格）、危险度（0 到 1）、你会不会优先救他（1 或 0）。例如 `[2, 0.9, 1]`。两类都要有。试着固定距离，只改危险度，参照 [urgent.json](urgent.json)。用新文件名再跑一遍训练和检查命令。

[train.mjs](train.mjs) 先把距离除以 10，算出两类的平均位置。对每个候选人，算出他到“不优先救”中心的平方距离，减去到“优先救”中心的平方距离。差值最高的人先获救。展开后得到线性公式 `w[0] × 距离 / 10 + w[1] × 危险度 + bias`。两个中心重合时训练会报错。这个模型学不会“两个条件里恰好满足一个才选”这样的非线性偏好。拿没参加训练的局面跟原规则比较。

## 接入自己的游戏

只把 [policy.mjs](policy.mjs) 和选定的权重 JSON 放进卡片素材，训练数据和 Node 脚本留在自己的电脑上。可下载的权重按公开数据处理。新增或替换素材后，在卡片目录外运行 `hearthroom media manifest my-game`，把 my-game 换成卡片路径。按自己的素材清单核对键名。

下面是回合开始时的接法。传入同步解析素材网址的函数 `url(key)`，用了 game-core 的话可以传 `key => game.assets.url(key)`。`policyKey` 和 `weightsKey` 分别是模块和权重的清单键。`signal` 可选，离开时能用 AbortController 取消下载。

```js
export async function prepare(url, policyKey, weightsKey, signal) {
  const { loadPolicy } = await import(url(policyKey))
  return loadPolicy(() => url(weightsKey), { signal })
}
```

```js
const policy = await prepare(url, policyKey, weightsKey, signal)
const next = policy.choose([
  { id: 'near',   legal: true, distance: 2, danger: 0.1 },
  { id: 'urgent', legal: true, distance: 8, danger: 0.9 }
])
```

- 每回合只加载一次。`policy.source` 是 `model` 或 `rules`。游戏为每个候选人提供稳定、唯一的非空字符串 id，并按规则设置 legal。只有 legal 严格等于 true 且特征在范围内才参与排序。同分取第一位，无人可选返回 null。离开或换局后丢弃结果，执行前再检查是否合法。
- 加载时检查版本、特征顺序、数值和维度，并用三个已知输入对照训练时直接算出的平方距离差。这样能发现格式或计分错误，无法证明来源可信，也不能判断游戏好不好玩。
- 本例限制权重文件不超过 4 KiB，默认下载超时为 1 秒。缺少权重、下载失败、取消、超时或验算不符都退回就近规则。程序模块本身必须能加载。改动特征或单位时，训练、加载、验算三处一起改并更新版本号。
