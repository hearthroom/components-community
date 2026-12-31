/* 編年史查閱組件測試：node test/chronicle-lookup.test.mjs
 * 核心行為各驗一項；人名、地名、事件全是為測試自編的。 */
import { createChronicle, createWorlds, sceneNote } from "../dist/index.mjs";

const T = [], ok = (n, c) => T.push([n, !!c]);
const R = (y, who, text, x) => Object.assign({ id: text, src: "測試", who, text, when: { y, d: 0, m: 0 } }, x || {});

const Ch = createChronicle();

{ /* 單世界：查得到、照時間濾 */
  const C = Ch.build({});
  Ch.add(C, R(1, ["林雨柔"], "林雨柔撿到一隻狗"));
  Ch.add(C, R(5, ["林雨柔"], "林雨柔的狗走丟了"));
  ok("點到詞就查得到", Ch.query(C, "林雨柔的狗哪來的", { now: { y: 6, d: 0, m: 0 } }).hits.length === 2);
  const q = Ch.query(C, "林雨柔的狗哪來的", { now: { y: 2, d: 0, m: 0 } });
  ok("還沒發生的紀錄不給", q.hits.length === 1 && q.hits[0].text.includes("撿到"));
}
{ /* 掩蓋與作者排外 */
  const C = Ch.build({ bans: [{ who: "周大海" }] });
  Ch.add(C, R(1, ["蘇小曼"], "蘇小曼藏起一把鑰匙", { secret: 1 }));
  Ch.add(C, R(1, ["周大海"], "周大海進了城"));
  const q = Ch.query(C, "蘇小曼的鑰匙在哪", { now: { y: 2, d: 0, m: 0 } });
  ok("被掩蓋的點破前整筆不給", q.hits.length === 0 && !q.guards.some(g => g.includes("還沒有人知道")));
  ok("作者排外的人出警告", Ch.query(C, "叫周大海來", { now: { y: 2, d: 0, m: 0 } }).guards.some(g => g.includes("不會出現")));
}
{ /* 還沒演到的事：裝作沒聽過，不要編 */
  const C = Ch.build({});
  Ch.add(C, R(1, ["巨鯨"], "巨鯨衝進港口", { prog: { arc: "主線", act: 3, i: 1 } }));
  C.dict["沉港之夜"] = { type: "event", name: "沉港之夜", arc: "主線", act: 3 };
  const q = Ch.query(C, "沉港之夜是什麼", { now: { y: 2, d: 0, m: 0 }, prog: {} });
  ok("進度沒到 → 出「沒人知道」警告", q.guards.some(g => g.includes("還沒有人知道")));
}
{ /* 審查 #116 第 1 點：紀錄有 prog、這次沒傳 prog → 一律當還沒演到，不爆雷 */
  const M = createWorlds({ home: "北境", open: 1, worlds: [{ name: "北境", now: { y: 9, d: 120 },
    records: [{ id: "1", src: "測試", who: ["阿橋"], text: "阿橋燒了碼頭", prog: { arc: "main", act: 3, i: 1 } }] }] });
  ok("沒傳 prog → 後面的劇情不給", !sceneNote(M, { said: "阿橋做了什麼", here: [] }).includes("燒了碼頭"));
  ok("傳了空 prog → 一樣擋", !sceneNote(M, { said: "阿橋做了什麼", here: [], prog: {} }).includes("燒了碼頭"));
  ok("演到了才給", sceneNote(M, { said: "阿橋做了什麼", here: [], prog: { main: { act: 3, i: 1, st: "res" } } }).includes("燒了碼頭"));
  ok("progAll 全開（出題者用）", Ch.query ? (C => { Ch.add(C, { id: "p1", src: "測試", who: ["阿橋"], text: "阿橋燒了碼頭", prog: { arc: "main", act: 3, i: 1 } }); return Ch.query(C, "阿橋做了什麼", { prog: Ch.progAll(C) }).hits.length === 1; })(Ch.build({})) : false);
}
{ /* 審查 #116 第 3 點：給 AI 的字可選 zh-Hant（預設）、zh-Hans、en */
  const data = { home: "Northreach", worlds: [{ name: "Northreach", now: { y: 9, d: 0, m: 0 },
    records: [R(1, ["Harell"], "Harell rebuilt the dock"), R(2, ["Old Finn"], "Old Finn died at sea", { died: ["Old Finn"] })] }] };
  const en = sceneNote(createWorlds(data, { lang: "en" }), { said: "Call Old Finn here", here: [] });
  ok("en：已死警告是英文", en.includes("is dead"));
  ok("en：開頭行是英文", en.includes("Interface - chronicle"));
  ok("沒給 lang → 照舊繁體", sceneNote(createWorlds(data), { said: "Call Old Finn here", here: [] }).includes("已經死了"));
}
{ /* 多世界：同名各自為政（內嵌的同名判斷副本） */
  const M = createWorlds({ home: "北境", worlds: [
    { name: "北境", now: { y: 9, d: 0, m: 0 }, records: [R(1, ["晴川", "阿橋"], "晴川在雪原救了阿橋")] },
    { name: "南海", now: { y: 500, d: 0, m: 0 }, records: [R(490, ["晴川"], "晴川把漁村託給商會")] }] });
  const s = sceneNote(M, { said: "叫晴川出來", here: [] });
  ok("沒講世界 → 原本世界的那位", s.includes("雪原") && !s.includes("託給商會"));
  ok("點名別的世界 → 那個世界的那位", sceneNote(M, { said: "叫南海的晴川來", here: [] }).includes("託給商會"));
}
{ /* 外部同名判斷組件：作者傳 net 進來就用傳入的（傳壞物件會照傳入的炸＝分支確實存在） */
  let threw = false;
  try { createWorlds({ home: "北境", worlds: [] }, { net: { create() { throw new Error("外部的"); } } }); } catch (e) { threw = /外部的/.test(e.message); }
  ok("有傳 net → 用傳入的", threw);
  const M0 = createWorlds({ home: "北境", worlds: [{ name: "北境", records: [R(1, ["晴川"], "北境事")] }] });
  ok("沒傳 net → 內嵌副本能跑", sceneNote(M0, { said: "晴川做過什麼" }).includes("北境事"));
}
{ /* 實接 same-name-characters 組件（編年史用它的 create、resolve、same、explain、lostOf）：
   * 裝在同一個倉庫就實測接線，還沒裝就跳過——兩個組件各自投稿，誰先上架都不卡 */
  let ext = null;
  try { ext = await import("../../same-name-characters/dist/index.mjs"); } catch (e) { /* 沒裝 */ }
  if (ext) {
    const need = ["create", "resolve", "same", "explain", "lostOf"].filter(k => typeof ext[k] !== "function");
    ok("外部組件五個函式都在", need.length === 0);
    const data = { home: "北境", worlds: [
      { name: "北境", now: { y: 9, d: 0, m: 0 }, records: [R(1, ["晴川", "阿橋"], "晴川在雪原救了阿橋")] },
      { name: "南海", now: { y: 500, d: 0, m: 0 }, records: [R(490, ["晴川"], "晴川把漁村託給商會")] }] };
    const a = sceneNote(createWorlds(data), { said: "叫晴川出來", here: [] });
    const b = sceneNote(createWorlds(data, { net: ext }), { said: "叫晴川出來", here: [] });
    ok("外部組件跟內嵌副本選同一位、給同一份字", a === b);
  } else console.log("↷ 跳過外部組件實接（同倉庫沒裝 same-name-characters）");
}
{ /* 開放世界：沒料回空字串、不印白名單 */
  const MR = createWorlds({ home: "北境", worlds: [{ name: "北境", records: [R(1, ["晴川", "阿橋"], "北境事")] }], rels: [{ world: "北境", a: "晴川", rel: "師父", b: "阿橋", prog: { arc: "主線", act: 3, i: 0 } }] });
  ok("劇情驅動的關係：沒傳 prog 不給", !sceneNote(MR, { said: "晴川跟阿橋", here: [] }).includes("師父"));
  ok("演到拜師才給", sceneNote(MR, { said: "晴川跟阿橋", here: [], prog: { "主線": { act: 3, i: 0, st: "res" } } }).includes("師父"));
  const M = createWorlds({ home: "北境", open: 1, worlds: [{ name: "北境", records: [R(1, ["晴川"], "北境事")] }] });
  ok("開放世界沒料回空", sceneNote(M, { said: "你好" }) === "");
  ok("開放世界不印白名單", !sceneNote(M, { said: "晴川呢" }).includes("只能從這份名單挑"));
}
{ /* 審查二審第 1 點：鎖住的死訊不爆雷、白名單也守保密與進度 */
  const M = createWorlds({ home: "北境", worlds: [{ name: "北境", now: { y: 9, d: 0, m: 0 }, records: [
    R(1, ["阿橋"], "阿橋在碼頭扛貨"),
    R(3, ["沈一刀"], "沈一刀死於碼頭大火", { died: ["沈一刀"], prog: { arc: "主線", act: 3, i: 1 } }),
    R(2, ["白姑"], "白姑其實是臥底", { secret: 1 })] }] });
  let s = sceneNote(M, { said: "沈一刀做了什麼", here: [] });
  ok("鎖住的死訊：沒傳 prog 不爆雷", !s.includes("死於碼頭大火") && !s.includes("沈一刀已經死了"));
  ok("改出「沒人知道」", s.includes("還沒有人知道"));
  s = sceneNote(M, { said: "沈一刀做了什麼", here: [], prog: { "主線": { act: 3, i: 1, st: "res" } } });
  ok("演到了 → 死訊警告恢復", s.includes("沈一刀已經死了"));
  s = sceneNote(M, { said: "找人來幫忙", here: [] });
  ok("只有鎖住紀錄的人不在白名單", !/名單挑：[^\n]*(沈一刀|白姑)/.test(s) && /名單挑：[^\n]*阿橋/.test(s));
  s = sceneNote(M, { said: "白姑是誰", here: [] });
  ok("保密的人：不爆、也不出「沒人知道」", !s.includes("臥底") && !s.includes("還沒有人知道"));
}
{ /* 審查二審第 2 點：prog 也能指定別的世界 */
  const M = createWorlds({ home: "北境", worlds: [
    { name: "北境", now: { y: 9, d: 0, m: 0 }, records: [R(1, ["晴川"], "晴川在船屋過冬")] },
    { name: "南海", now: { y: 500, d: 0, m: 0 }, records: [R(495, ["商會長"], "商會長接下燈塔", { prog: { arc: "外傳", act: 2, i: 0 } })] }] });
  ok("沒傳那個世界的進度 → 不給", !sceneNote(M, { said: "南海的商會長做過什麼", here: [] }).includes("接下燈塔"));
  ok("傳了那個世界的進度 → 查得到", sceneNote(M, { said: "南海的商會長做過什麼", here: [], prog: { "南海": { "外傳": { act: 2, i: 0, st: "res" } } } }).includes("接下燈塔"));
}
{ /* 審查三審：已經揭露的人不能說沒人聽過（審稿人的 Harell 鐵盒＋離城例） */
  const M = createWorlds({ home: "N", open: 1, worlds: [{ name: "N", now: { y: 9, d: 120 }, records: [
    { id: "a1", src: "act2", who: ["Harell"], text: "Harell found the iron box in the boathouse", prog: { arc: "main", act: 2, i: 1 } },
    { id: "b1", src: "act3", who: ["Harell"], text: "Harell left town", prog: { arc: "main", act: 3, i: 1 } }] }] });
  const p2 = { main: { act: 2, i: 3, st: "res" } }, p3 = { main: { act: 3, i: 1, st: "res" } };
  let s = sceneNote(M, { said: "What did Harell do?", here: [], prog: p2 });
  ok("第二幕：有可見紀錄 → 不出「沒人知道」", !s.includes("還沒有人知道"));
  ok("第二幕：提鐵盒", s.includes("iron box"));
  ok("第二幕：不提離城", !s.includes("left town"));
  ok("第三幕：離城也提", sceneNote(M, { said: "What did Harell do?", here: [], prog: p3 }).includes("left town"));
  ok("完全沒演到 → 照出「沒人知道」", sceneNote(M, { said: "What did Harell do?", here: [], prog: {} }).includes("還沒有人知道"));
}
{ /* 審查三審順手修：別的世界有條線剛好叫 act，也認得是世界名 */
  const M = createWorlds({ home: "北境", worlds: [
    { name: "北境", now: { y: 9, d: 0, m: 0 }, records: [R(1, ["晴川"], "晴川在船屋過冬")] },
    { name: "南海", now: { y: 500, d: 0, m: 0 }, records: [R(495, ["商會長"], "商會長接下燈塔", { prog: { arc: "act", act: 2, i: 0 } })] }] });
  ok("線名叫 act 也照世界算", sceneNote(M, { said: "南海的商會長做過什麼", here: [], prog: { "南海": { "act": { act: 2, i: 0, st: "res" } } } }).includes("接下燈塔"));
}
{ /* 1.2.0：證據分級（cred）——心證、旁證講得出來但帶標注，動不了生死與時代 */
  const M = createWorlds({ home: "沉港", worlds: [{ name: "沉港", now: { y: 9, d: 0, m: 0 }, records: [
    R(1, ["阿滿"], "阿滿把走私鹽搬進倉庫"),
    R(2, ["阿滿"], "阿滿早就死在外海了", { died: ["阿滿"], cred: "hearsay", by: "碼頭工人" }),
    R(3, ["阿橋"], "阿橋認定鐵盒是官府的封存物", { cred: "belief", by: "阿橋", things: ["鐵盒"] }),
    R(3, ["周大海"], "周大海死於沉港之夜", { died: ["周大海"] })] }] });
  const s = sceneNote(M, { said: "阿滿去哪了", here: [] });
  ok("傳聞死訊：不出「已經死了」硬警告", !s.includes("阿滿已經死了"));
  ok("傳聞查得到、帶「傳聞，真偽未明」標注", s.includes("死在外海") && s.includes("碼頭工人傳的說法") && s.includes("真偽未明"));
  ok("傳聞死訊：人還在可叫名單", /挑：[^。]*阿滿/.test(sceneNote(M, { said: "找人來幫忙", here: [] })));
  ok("心證帶「認為，未必是事實」標注", (x => x.includes("官府的封存物") && x.includes("阿橋認為") && x.includes("未必是事實"))(sceneNote(M, { said: "鐵盒是什麼來歷", here: [] })));
  ok("事實死訊照舊出硬警告（對照組）", sceneNote(M, { said: "周大海會來嗎", here: [] }).includes("已經死了"));
}
{ /* 1.2.0：出生（born）——出生前連名字都不能有，比「還沒登場」早一道 */
  const M = createWorlds({ home: "沉港", worlds: [{ name: "沉港", now: { y: 5, d: 0, m: 0 }, records: [
    R(6, ["小汐"], "漁家添了個女兒，取名小汐", { born: ["小汐"] }),
    R(1, ["晴川"], "晴川在船屋過冬")] }] });
  const s = sceneNote(M, { said: "小汐在哪", here: [] });
  ok("出生前點名 → 出「還沒出生」", s.includes("還沒出生") && s.includes("父母輩也還不認識"));
  ok("出生前不出「還沒登場」（被出生那道蓋掉）", !s.includes("最早出場"));   /* notYet 警告的字樣；名單固定句尾的「還沒登場」不算 */
}
{ /* 1.2.0：set 時間窗屬性——轉生、性轉、返老還童，AI 拿當下值 */
  const mk = y => createWorlds({ home: "沉港", worlds: [{ name: "沉港", now: { y, d: 0, m: 0 }, records: [
    R(5, ["阿澄"], "祭司阿澄借體重生，成了十六歲少女", { set: { "性別": "女", "年齡": "16" } }),
    R(8, ["阿澄"], "祭司阿澄被古鏡奪走年歲", { set: { "年齡": "70" } })] }] });
  const s6 = sceneNote(mk(6), { said: "阿澄你還好嗎", here: ["阿澄"] }), s9 = sceneNote(mk(9), { said: "阿澄你還好嗎", here: ["阿澄"] });
  ok("set 之後：在場者印當下值", s6.includes("阿澄此刻的設定") && s6.includes("年齡：16") && s6.includes("以這一行為準"));
  ok("後筆蓋前筆、沒蓋的留著", s9.includes("年齡：70") && s9.includes("性別：女") && !/設定：[^\n]*年齡：16/.test(s9));
  ok("沒有 set 的在場者不印狀態行", !sceneNote(mk(9), { said: "晴川呢", here: ["晴川"] }).includes("晴川此刻的設定"));
}
{ /* 1.2.0：作者手填常見的簡寫 */
  const M = createWorlds({ home: "沉港", worlds: [{ name: "沉港", now: { y: 9, d: 0, m: 0 }, records: [{ id: "y1", who: ["晴川"], text: "晴川把銅鈴埋進沙裡", things: ["銅鈴"], when: { y: 7 } }] }] });
  const s = sceneNote(M, { said: "銅鈴是什麼", here: [] });
  ok("when 只有年 → 不印 undefined", s.includes("銅鈴") && !s.includes("undefined"));
}
{ /* 怪輸入不炸 */
  const M = createWorlds({ home: "北境", worlds: [{ name: "北境", records: [R(1, ["晴川"], "北境事")] }] });
  ["", "😀", "（".repeat(300), "晴川".repeat(500)].forEach(x => { let okx = true; try { sceneNote(M, { said: x }); } catch (e) { okx = false; } ok("怪輸入不炸 " + JSON.stringify(x.slice(0, 4)), okx); });
}

T.forEach(([n, c]) => console.log((c ? "✅ " : "❌ ") + n));
const bad = T.filter(x => !x[1]).length;
console.log(bad ? "❌ " + bad + " 項沒過" : "✅ 全過（" + T.length + " 項）");
process.exit(bad ? 1 : 0);
