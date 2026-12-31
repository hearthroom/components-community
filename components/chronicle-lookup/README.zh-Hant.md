# 編年史查閱（`community/chronicle-lookup`）

守住故事的時間線：送出前先查有日期的紀錄，把查到的附在玩家訊息後面，讓 AI 照紀錄講而不是自己編。還沒發生、還沒演到的人和事，會換成「這個時間點還沒有人知道，不要編」的警告。

拿來防的就是「不同時代的人湊在一起」：

- 玩家選了早期時代，後期才登場的角色被點名 → 警告「這個時間點不會出現」。
- 已經死去的角色 → 警告「已經死了，不要出場」。
- 問到劇情後段才揭曉的事 → 在場的人裝作沒聽過，不洩漏也不瞎編。
- 問到發生過的事 → 把那幾筆紀錄原文附上，AI 照著講。

警告和「可以叫進場的名單」也過同一套 `secret`、`prog` 閘：還沒演到的死訊不會在警告裡爆出原文（這個人沒有別的看得到的紀錄時，只出「沒人知道」），紀錄全被鎖住的人也不會出現在名單上。

![玩家問到還沒演到的事，介面附上「沒人知道」的警告](media/cover.webp)

*玩家問到還沒演到的事，介面附上「沒人知道」的警告*

## 安裝

```sh
hearthroom component add community/chronicle-lookup --dir my-game
hearthroom media manifest my-game
```

## 資料格式

```js
{
  home: "北境",            // 原本的世界（玩家沒點名別的世界時，都以這裡為準）
  open: 1,                 // 開放世界：不印「只能從名單挑」，沒查到東西就不附
  worlds: [{
    name: "北境",
    now: { y: 9, d: 120, m: 540 },     // 這個世界的「現在」：年、第幾天、第幾分鐘
    records: [{
      id: "r1", src: "第一幕",
      who: ["晴川"],                    // 這筆紀錄的人
      text: "晴川在雪原救了阿橋",        // 給 AI 看的原文
      when: { y: 1, d: 91 },            // 什麼時候發生
      secret: 1,                         // 可選：有說法掩蓋著，點破前不給
      prog: { arc: "主線", act: 2, i: 3 } // 可選：劇情進度閘——演到才給
    }],
    bans: [{ who: "周大海", from: { y: 2 }, to: { y: 5 }, hide: 0 }],  // 可選：作者排外
    dict: { "沉港之夜": { type: "event", name: "沉港之夜", arc: "主線", act: 3 } }  // 可選：補詞典
  }],
  rels: [{ world: "北境", a: "晴川", rel: "師父", b: "阿橋", prog: { arc: "主線", act: 2, i: 3 } }]  // 可選：人物關係——演到拜師才給
}
```

`rels` 的每條關係可以寫 `from`／`to`（日曆窗：還沒開始或已經結束就不給），也可以寫 `prog`（跟紀錄的 `prog` 同形）：演到那件事關係才成立，用在拜師、反目、結婚這種劇情驅動的關係。`sceneNote` 沒傳 `prog` 一律當還沒演到。

### 選用欄位：證據等級、出生、屬性變化

```js
{ id: "r2", src: "閒聊", who: ["晴川"], text: "晴川當年把鐵盒丟進海裡", when: { y: 2 },
  cred: "belief", by: "阿橋" },          // 可選：某人的心證；不寫 cred＝事實
{ id: "r3", src: "碼頭", who: ["周大海"], text: "周大海死在沉港", when: { y: 3 }, died: ["周大海"],
  cred: "hearsay", by: "碼頭工人" },     // 可選：傳聞旁證，這筆死訊不算數
{ id: "r4", src: "第二幕", who: ["小汐"], text: "小汐出生", when: { y: 6 },
  born: ["小汐"] },                       // 可選：這筆是誰的出生（名字要同時寫在 who）
{ id: "r5", src: "第三幕", who: ["阿澄"], text: "阿澄轉生了", when: { y: 4 },
  set: { 性別: "女", 年齡: 70 } }         // 可選：從這筆起生效的屬性，後筆蓋前筆
```

- `born`：現在還沒到出生年分就被點名，附註寫「小汐出生於：6 年，現在是：5 年。小汐還沒出生，不要讓這個人出現、被提起或被認識，父母輩也還不認識這個名字。」比「還沒登場」更早一道：出生前連名字都沒有。
- `set`：在場（`here`）的人有 set 值時多印一行「阿澄此刻的設定：性別：女、年齡：70。跟人物條目不一樣時，以這一行為準。」鍵名照你寫的語言，不翻譯。值套用在該筆 `who` 裡的每個人，所以 `who` 只寫真的變了的那位。
- `when` 只寫 `{ y }` 就好；遊戲中 `add` 的紀錄帶 `things`，那些物件名之後也查得到。

## 傳聞與心證

同一件事可能有三種等級：

| 寫法 | 意思 | 查到時 AI 看到 |
|---|---|---|
| 不寫 `cred` | 事實 | 原文 |
| `cred: "belief"`＋`by` | 某人的心證 | 「〔阿橋認為，未必是事實〕」接原文（沒 `by`：「〔有人認為，未必是事實〕」） |
| `cred: "hearsay"`＋`by` | 旁證、傳聞 | 「〔碼頭工人傳的說法，真偽未明〕」接原文（沒 `by`：「〔傳聞，真偽未明〕」） |

**鐵律：只有事實動得了狀態。** 傳聞的死訊（`died` 加 `cred: "hearsay"`）不會觸發「已經死了」的硬警告，人照樣在可叫名單上；傳聞的年分不算他所在的時代。心證與旁證只多一個標注，生死、登場、時代、出生、屬性一律只看事實紀錄。沒寫 `cred` 的舊資料行為完全不變。

## 最小範例

下面是 `assets/game/main.mjs` 的完整內容，整段照抄即可；啟動它要用到的 `rules.json` 和 `welcome.md`，寫法見[回合階段與冷卻](../game-fsm/README.zh-Hant.md)的最小範例。打「晴川做過什麼」，查到的紀錄就會接在你這句話後面。

```js
export async function start({ sdk, use }) {
  const { createWorlds, sceneNote } = await use('chronicle-lookup');

  // 換成你自己的紀錄
  const DATA = {
    home: '北境',
    open: 1,
    worlds: [{
      name: '北境',
      now: { y: 9, d: 120 },
      records: [
        { id: 'r1', src: '第一幕', who: ['晴川'], text: '晴川在船屋找到鐵盒', when: { y: 1, d: 91 } },
      ],
    }],
  };
  const M = createWorlds(DATA);   // 建一次，重複使用；附註預設繁體（lang: 'zh-Hant'）
  // 選用的同名判斷（沒裝就不傳，內嵌副本自動頂上）：
  // createWorlds(DATA, { net: await use('same-name-characters') })

  sdk.stage.open('full');
  const root = sdk.stage.el();
  root.innerHTML = '<p><input aria-label="你說的話" style="min-height:44px;width:60%"> <button style="min-height:44px">送出</button></p><pre style="white-space:pre-wrap"></pre>';
  const [input, button, shown] = root.querySelectorAll('input, button, pre');

  button.onclick = async () => {
    const said = input.value.trim();
    if (!said) return;
    button.disabled = true;
    const note = sceneNote(M, { said, here: [] });   // 每次送出前先算附註
    const text = said + (note ? '\n' + note : '');
    try {
      await sdk.message.send(text);
      input.value = '';
      shown.textContent = text;   // 只是示範，正式的卡不用顯示
    } catch (error) {
      shown.textContent = `沒送出：${error.message}`;
    } finally {
      button.disabled = false;
    }
  };
}
```

`sceneNote` 還可以傳 `loc`（現在的地點）和 `prog`（這一局的劇情進度，例如 `{ main: { act: 2, i: 3, st: 'res' } }`）。回空字串代表這一刻沒料。

## API

- `createWorlds(data, opts?)` → 多世界編年史。`opts.net` 見下節。
- `sceneNote(M, { said, here, loc, prog })` → 送出前要附的字；沒料回 `""`。
- `createChronicle()` → 單世界核心（`build`、`add`、`query`、`at`……），只有一個世界時可直接用。
- `lang`（放在 `opts`）→ 給 AI 的附註文字語言：`zh-Hant`（預設）、`zh-Hans`、`en`。

## 同名判斷（選用）

多個世界有同名角色時（兩個世界都有「晴川」），由同名判斷組件決定玩家叫的是哪一位。
這裡內嵌了一份當預設；要用 `community/same-name-characters` 組件就自己傳進來：

```js
const net = await use('same-name-characters');
const M = createWorlds(DATA, { net });
```

（組件是 ES 模組，不會掛在全域上，所以只能用傳的。）不傳就用內嵌副本，行為相同。

## 常見問題

**它會不會把掩蓋中的秘密反而標出來？** 不會。被掩蓋（`secret: 1`）的紀錄整筆不給，也不出「沒人知道」的提示，免得此地無銀三百兩。

**一題問到一整幕，附註會不會爆字？** 不會。句子命中最多 5 筆、場景關聯最多 3 筆、正文約 650 字封頂，超過時收一句「玩家追問哪一件再查那一件」。

**`set` 用在哪裡？** 轉生、性轉、返老還童這類會變的設定。人物條目寫的是舊樣子，AI 拿到的是當下值，附註裡寫明「以這一行為準」。

**遊戲中新發生的事怎麼進紀錄？** 對原本世界 `Ch.add(C, record)`，馬上查得到。

**紀錄帶 `prog`（劇情進度），查詢時要傳什麼？** 每次 `sceneNote` 也要傳 `prog`。沒傳的那次一律當「還沒演到」，帶 `prog` 的紀錄一筆都不給。這是故意的，漏傳不會爆雷。「沒人知道」的警告只在這個人完全沒有看得到的紀錄時出現；只要有任何一筆演到了，就不出這行，還鎖著的那幾筆單純不給。`rels` 也吃同一套 `prog` 窗。

`prog` 有兩種寫法，可以混用：`{ 線名: { act, i } }` 是原本世界（`home`）的進度，`{ 世界名: { 線名: { act, i } } }` 是指定那個世界的進度。沒給進度的世界一律當「還沒演到」，它帶 `prog` 的紀錄一筆都不給。下面整段照抄即可，註解就是印出的結果：

```js
const { createWorlds, sceneNote } = await use('chronicle-lookup');

const M = createWorlds({
  home: '北境',
  open: 1,
  worlds: [
    { name: '北境', now: { y: 9, d: 120 }, records: [
      { id: 'a1', src: 'act2', who: ['晴川'], text: '晴川找到鐵盒', prog: { arc: '主線', act: 2, i: 3 } },
    ] },
    { name: '南海', now: { y: 500, d: 1 }, records: [
      { id: 'b1', src: 'side2', who: ['沈燈'], text: '沈燈接下燈塔', prog: { arc: '外傳', act: 2, i: 0 } },
    ] },
  ],
});

const said = '晴川跟南海的沈燈做過什麼';
const seen = (prog) => {
  const note = sceneNote(M, { said, here: [], prog });
  console.log(note.includes('晴川找到鐵盒'), note.includes('沈燈接下燈塔'));
};

seen();                                                  // false false  沒給進度
seen({ '主線': { act: 2, i: 3, st: 'res' } });          // true false   只給原本世界
seen({                                                    // true true    兩個世界都給
  '主線': { act: 2, i: 3, st: 'res' },
  '南海': { '外傳': { act: 2, i: 0, st: 'res' } },
});
```

## 測試

```
node test/chronicle-lookup.test.mjs
```

