# 同名角色分辨

一張卡裡有兩位角色同名時，讓 AI 拿到對的那一位的設定。

世界書靠關鍵字載入條目。兩位艾拉的關鍵字都是「艾拉」，玩家一叫，兩條就一起載入，AI 可能把兩個人的外表和經歷混在一起。這個組件先替同名的條目各加一個記號，玩家送出訊息前，再判斷他說的是哪一位，只附上那一位的記號。沒有同名的條目完全不動。

**什麼時候用**：卡裡有好幾部作品、好幾個世界，或同一個名字前後指不同的人。每個名字都只有一位的話，不需要它。

![玩家提到小皮的媽媽艾拉，只有霜庭那位的條目會載入](media/cover.webp)

*玩家提到小皮的媽媽艾拉，只有霜庭那位的條目會載入*

## 安裝

```sh
hearthroom component add community/same-name-characters --dir my-game
hearthroom media manifest my-game
```

還沒有 `hearthroom` 指令的話，見[安裝說明](https://cli.hearthroom.club/zh-Hant/)。這個組件不需要其他組件，也不呼叫 AI。

## 最小範例

**1. 在卡片資料夾新增 `cast-setup.mjs`**，把中間那段換成你的角色，然後執行 `node cast-setup.mjs`。它會改寫 `lorebook.json`，並產生 `assets/game/cast.mjs`。先備份 `lorebook.json`。之後改了條目，再執行一次就好。

```js
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
const dir = './assets/components/community/';
const version = readdirSync(dir).filter((name) => name.startsWith('same-name-characters@')).at(-1);
const { bind, peopleOf, plainName } = await import(`${dir}${version}/dist/index.mjs`);

// 只有這一段要改
const home = '星港';                                                  // 故事發生的世界
const worlds = [{ name: '星港' }, { name: '霜庭', aka: ['雪原'] }];      // aka：玩家可能用的別的叫法
const worldOf = { '艾拉船長': '星港', '艾拉女王': '霜庭' };              // 條目名稱 → 哪個世界
const rels = [{ world: '霜庭', a: '艾拉', rel: '媽媽', b: '小皮' }];     // 艾拉是小皮的媽媽

const book = JSON.parse(readFileSync('lorebook.json', 'utf8')), owner = {};
book.entries.forEach((entry, i) => { const world = worldOf[plainName(entry)]; if (world) owner[i] = world; });
const { lorebook, done, bad, long } = bind(book, owner);
const people = peopleOf(book, owner).people.map(({ name, world, aka }) => ({ name, world, aka }));
writeFileSync('lorebook.json', JSON.stringify(lorebook, null, 2));
writeFileSync('assets/game/cast.mjs', `export default ${JSON.stringify({ home, worlds, people, rels }, null, 2)};\n`);
console.log(`改了 ${done.length} 條。沒動、要自己看：`, [...bad, ...long].map((i) => book.entries[i].name));
```

**2. 由你的程式送出玩家的話。** 用 `attach` 接上附註再送。下面是 `assets/game/main.mjs` 的完整內容；啟動它要用到的 `rules.json` 和 `welcome.md`，寫法見[回合階段與冷卻](../game-fsm/README.zh-Hant.md)的最小範例。

```js
export async function start({ sdk, url, use }) {
  const { create, attach } = await use('same-name-characters');
  const { default: cast } = await import(url('game/cast.mjs'));
  const net = create({ ...cast, lang: 'zh-Hant' });
  const here = [];      // 場上的人。別的世界來的，寫成「艾拉（霜庭）」
  const history = [];   // 玩家前幾句

  sdk.stage.open('full');
  const root = sdk.stage.el();
  root.innerHTML = '<p><input aria-label="你想說的話" style="min-height:44px;width:60%"> <button style="min-height:44px">送出</button></p><pre style="white-space:pre-wrap"></pre>';
  const [input, button, shown] = root.querySelectorAll('input, button, pre');

  button.onclick = async () => {
    const said = input.value.trim();
    if (!said) return;
    button.disabled = true;
    const text = attach(net, { said, here, history: history.slice(-6) });
    try {
      await sdk.message.send(text);
      history.push(said);
      input.value = '';
      shown.textContent = text;   // 只是示範，正式的卡不用顯示
    } catch (error) {
      shown.textContent = `沒有送出：${error.message}`;
    } finally {
      button.disabled = false;
    }
  };
}
```

**3. 更新素材清單，打開預覽。** 本機預覽不花積分；正式送出跟平常的訊息一樣計費，附註會多幾十到一百多個字。

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

**會看到什麼**：打「艾拉在哪裡？」，附註寫的是星港的艾拉。打「霜庭的艾拉呢？」，換成霜庭那位。接著打「艾拉，過來」，仍然是霜庭那位，因為玩家剛才講的是她。附註會順帶寫出她和小皮的關係，所以小皮的條目也會一起載入。

聊天畫面會顯示玩家訊息的卡，在 `rules.json` 的 `rules` 加這一條，玩家就看不到附註，AI 仍然讀得到：

```json
{"name":"Hide character notes","find":"/\\n?（介面·關係網：(?:\\n- [^\\n]*)+）(?=\\n|$)/g","replace":"","enabled":true}
```

## 怎麼判斷是哪一位

1. 這句話講了世界，例如「霜庭的艾拉」
2. 這句話提到的別人跟哪一位有關係，例如「小皮的媽媽艾拉」
3. 問場上的人自己的親友，例如小皮在場時說「你媽媽呢」
4. 場上正好站著其中一位
5. 玩家前幾句說的是哪一位（有給 `history` 才看）
6. 故事發生的世界裡的那一位
7. 都看不出來：誰都不附，請 AI 先讓場上的人問清楚

## API

| 函式 | 說明 |
|---|---|
| `create({ home, worlds, people, rels, lang })` | 建立一次，重複使用。`lang` 是附註的語言：`zh-Hant`（預設）、`zh-Hans`、`en`。 |
| `attach(net, { said, here, history })` | 回傳玩家的話加上附註。提到或在場的人登記過關係，就算沒有同名，也會附上關係那一行；沒有同名也沒有關係，就原樣回傳。`here` 是場上的人，`history` 是玩家前幾句，舊的在前。 |
| `note(net, 同上)` | 只要附註的文字。 |
| `strip(text)` | 拿掉附註，還原玩家打的字。 |
| `bind(lorebook, owner, { lang })` | 回傳改好的世界書，不改原本的。`owner` 是「條目序號 → 世界」。`done`、`bad`、`long` 列出改了哪些、哪些沒加。 |
| `groups(lorebook)` | 列出哪些關鍵字有兩條以上在共用。 |
| `peopleOf(lorebook, owner)` | 從條目整理出 `create` 要的 `people`。 |
| `fired(lorebook, messages)` | 照關鍵字規則算出哪幾條會載入，測試用。 |
| `plainName(entry)` | `bind` 改過的條目，還原成原本的名稱。 |
| `parseRel(text)` | 把「艾拉是小皮的媽媽」讀成一筆關係。只讀中文。 |
| `addRel(net, rel)`／`addRel(net, text, world)` | 1.1.0。遊戲進行中加一筆新關係，下一句就生效。`rel` 跟 `rels` 的一筆同形，窗（`from`／`to`／`prog`，由你的 `active` 看）照帶。也吃 `parseRel` 讀得懂的一句話，這時第三個參數給世界名。重複宣告同一筆不會加第二次、只補漏掉的 `call`；缺 `a`、`b`、`rel` 不加，回 `null`。新名字自動進詞典。 |

## 實測

10 對自編的同名角色，每種做法各寫 90 段劇情，數有幾段混進另一位的武器、舊職業或長相：

| 做法 | 混進另一位的段落 |
|---|---|
| 原本的世界書，兩條都載入 | 32%（90 段裡 29 段） |
| 用這個組件，只載入對的那條 | 0%（0 段） |
| 用這個組件，但另一條也在場 | 1%（1 段） |

兩種用法都比原本少，p = 0.008。這是在電腦上用 `qwen/qwen3-14b` 跑的，只有繁體中文，一次寫一段；平台用的是別的模型，長對話也沒有測。平台上另外用 4 則訊息看過載入情形：第一次叫名字時，只載入對的那條；agent 模式下 AI 自己查名字，兩條都讀了。

題目、每一段原文、算法，以及給 AI 查證用的提示詞都在 [evidence](evidence/RESULTS.md)。

## FAQ

**玩家直接用平台的輸入框，也有效嗎？** 沒有附註，兩位的條目都不會載入，不會載入錯的人，但 AI 也拿不到設定。所以要由你的程式送出訊息。

**另一位的條目之前就載入了，怎麼辦？** 平台會把載入過的條目留在對話裡，這個組件拿不掉。它會在條目第一行寫明是哪一位，附註也會說這次講的是誰。agent 模式下 AI 自己查名字，兩條都可能讀到，情況一樣。

**我的條目本來就設了次要關鍵字？** 不會蓋掉。`bind` 會跳過它，列在 `bad` 裡，要自己決定怎麼改。

**哪些語言可以用？** 名字可以用任何語言。「小皮的媽媽」這種說法看得懂中文、英文、日文、韓文；英文名字要整個字對上，Al 不會對到 Also。

**要存檔嗎？** 不用。它不記任何東西，每次都從你給的 `here` 和 `history` 重新判斷，所以玩家倒回也不會出錯。
