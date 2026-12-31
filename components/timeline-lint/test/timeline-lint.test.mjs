/* 時間線矛盾檢查組件測試：node test/timeline-lint.test.mjs
 * 三類檢查各驗「該報」與「不該報」；人名、地名、事件全是為測試自編的。 */
import { lint, report, review } from "../dist/index.mjs";

const T = [], ok = (n, c) => T.push([n, !!c]);
const R = (y, who, text, x) => Object.assign({ id: text, src: "測試", who, text, when: { y, d: 0, m: 0 } }, x || {});
const D = { home: "北境", worlds: [
  { name: "北境", records: [R(1, ["周大海"], "周大海在南岸扛貨"), R(3, ["周大海"], "周大海死於沉港", { died: ["周大海"] }), R(1, ["晴川"], "晴川在船屋找到鐵盒"), R(90, ["阿遠"], "阿遠重建碼頭")] },
  { name: "南洲", records: [R(5, ["晴川"], "南洲的晴川出海")] }] };
const kinds = r => r.problems.map(p => p.kind);
const one = (name, text, world) => lint([{ name, text, world }], D);

{ /* dead-alive */
  const r = one("周大海", "碼頭工頭，每天在南岸扛貨。", "北境");
  ok("死人詞條沒標 → 報 dead-alive（帶死亡年分）", r.problems.length === 1 && r.problems[0].kind === "dead-alive" && r.problems[0].year === 3);
  ok("內文寫已故 → 不報", one("周大海", "已故的碼頭工頭。", "北境").problems.length === 0);
  ok("「死黨」不算已故標記 → 照報", kinds(one("周大海", "工頭，大家的死黨。", "北境")).includes("dead-alive"));
  const back = { records: D.worlds[0].records.concat(R(4, ["周大海"], "周大海生還", { raised: ["周大海"] })) };
  ok("死後又有復活紀錄 → 不報", lint([{ name: "周大海", text: "工頭。" }], back).problems.length === 0);
}
{ /* era-clash */
  const r = one("晴川", "船家女，小時候聽過阿遠的故事。", "北境");
  ok("差一個時代 → 報 era-clash（帶兩邊年分）", r.problems.length === 1 && r.problems[0].who === "阿遠" && r.problems[0].a[0] === 1 && r.problems[0].b[0] === 90);
  ok("同代人 → 不報", !kinds(one("晴川", "船家女，常幫周大海跑腿。", "北境")).includes("era-clash"));
  const near = y => lint([{ name: "甲甲", text: "聽過乙乙。" }], { records: [R(1, ["甲甲"], "a"), R(y, ["乙乙"], "b")] });
  ok("差 79 年不報、差 80 年才報", near(80).problems.length === 0 && near(81).problems.length === 1);
}
{ /* ambiguous */
  const r = lint([{ name: "晴川", text: "船家女。" }], D);
  ok("兩個世界都有、沒標 world → 報 ambiguous", r.problems.length === 1 && r.problems[0].worlds.join() === "北境,南洲");
  ok("標了 world → 不報", one("晴川", "船家女。", "南洲").problems.length === 0);
  ok("只有一個世界有這個人 → 不報", !kinds(lint([{ name: "阿遠", text: "匠人。" }], D)).includes("ambiguous"));
}
{ /* 查無此人、單世界簡寫、計數 */
  ok("時間線查無此人 → 不報", lint([{ name: "沒紀錄的人", text: "路人。" }], D).problems.length === 0);
  const r = lint([{ name: "周大海", text: "工頭。" }], { records: D.worlds[0].records });
  ok("單世界簡寫 { records } 也收", kinds(r).join() === "dead-alive" && !report(r).includes("〈"));
  ok("多條一起查，checked 是詞條數", lint([{ name: "周大海", text: "工頭。", world: "北境" }, { name: "晴川", text: "聽過阿遠。", world: "北境" }], D).checked === 2);
}
{ /* report 三語 */
  const r = one("周大海", "工頭。", "北境");
  ok("report 預設繁體", report(r).includes("死訊") && report(r).includes("詞條"));
  ok("report 簡體", report(r, "zh-Hans").includes("死讯") && report(r, "zh-Hans").includes("词条"));
  ok("report 英文", /death in year\s+3\b/.test(report(r, "en")));
  ok("不認得的 lang → 回繁體", report(r, "ja") === report(r, "zh-Hant"));
  ok("沒問題時是綠勾", report(lint([], D)).startsWith("✅"));
}
{ /* 審查第 1 點：英文死亡詞要整個詞（skilled 不是 killed、studied 不是 died） */
  ok("skilled 不算 killed → 照報", kinds(one("周大海", "A skilled pilot.", "北境")).includes("dead-alive"));
  ok("studied 不算 died → 照報", kinds(one("周大海", "He studied the sea.", "北境")).includes("dead-alive"));
  ok("整個詞 killed → 不報", one("周大海", "He was killed at the docks.", "北境").problems.length === 0);
  ok("詞條標 dead: true（結構化欄位）→ 不報，不用看字", lint([{ name: "周大海", text: "工頭。", world: "北境", dead: true }], D).problems.length === 0);
}
{ /* 審查第 2 點：英文人名要整個詞（Ann 不是 Anna） */
  const DE = { records: [R(1, ["Bob"], "Bob sailed south"), R(1, ["Anna"], "Anna sang at the pier"), R(90, ["Ann"], "Ann rebuilt the dock")] };
  ok("提到 Anna 不算提到 Ann → 不報 era-clash", !lint([{ name: "Bob", text: "I met Anna." }], DE).problems.some(p => p.kind === "era-clash"));
  ok("真的提到 Ann → 照報 era-clash", lint([{ name: "Bob", text: "I met Ann." }], DE).problems.some(p => p.kind === "era-clash" && p.who === "Ann"));
}
{ /* 審查第 3 點：單世界簡寫照查；世界名對不上要提醒 */
  ok("單世界簡寫＋詞條帶 world → 照查出死訊", lint([{ name: "周大海", text: "工頭。", world: "北境" }], { records: D.worlds[0].records }).problems.some(p => p.kind === "dead-alive"));
  const r = one("周大海", "工頭。", "西陲");
  ok("world 在時間線裡找不到 → 報 unknown-world", r.problems.some(p => p.kind === "unknown-world" && p.world === "西陲"));
  ok("unknown-world 報告有人話", report(r).includes("找不到") && report(r, "en").includes("not in the timeline"));
}
{ /* 1.1.0：死亡年交叉驗（deadY） */
  ok("deadY 跟時間線一致 → 不報", lint([{ name: "周大海", text: "工頭。", world: "北境", dead: true, deadY: 3 }], D).problems.length === 0);
  const r = lint([{ name: "周大海", text: "工頭。", world: "北境", dead: true, deadY: 7 }], D);
  ok("deadY 對不上 → 報 dead-year", r.problems.length === 1 && r.problems[0].kind === "dead-year" && r.problems[0].entryYear === 7 && r.problems[0].year === 3);
  ok("dead-year 三語報告", report(r).includes("寫錯") && report(r, "zh-Hans").includes("写错") && report(r, "en").includes("reconcile"));
}
{ /* 1.1.0：心證旁證（cred）不算數——傳聞死訊不報 dead-alive，傳聞年分不進時代區間 */
  const DC = { records: [R(1, ["阿滿"], "阿滿把鹽搬進倉庫"), R(2, ["阿滿"], "阿滿早就死在外海了", { died: ["阿滿"], cred: "hearsay" }), R(90, ["阿遠"], "阿遠重建碼頭"), R(1, ["老錨"], "據說老錨年輕時跑過南岸", { cred: "hearsay" }), R(95, ["老錨"], "老錨守著燈塔")] };
  ok("傳聞死訊 → 不報 dead-alive（人沒確定死）", !lint([{ name: "阿滿", text: "船夫。" }], DC).problems.some(p => p.kind === "dead-alive"));
  ok("傳聞年分不進時代區間 → 同代不報 era-clash", !lint([{ name: "老錨", text: "燈塔守，跟阿遠喝過酒。" }], DC).problems.some(p => p.kind === "era-clash"));
}
{ /* 1.1.0：屬性窗交叉驗（attrs vs set 最新值） */
  const DS = { records: [R(1, ["阿澄"], "祭司借體重生", { set: { "性別": "女", "年齡": "16" } }), R(5, ["阿澄"], "被古鏡奪走年歲", { set: { "年齡": "70" } })] };
  ok("attrs 跟 set 最新值一致 → 不報", lint([{ name: "阿澄", text: "祭司。", attrs: { "性別": "女", "年齡": "70" } }], DS).problems.length === 0);
  const r = lint([{ name: "阿澄", text: "祭司。", attrs: { "年齡": "16" } }], DS);
  ok("attrs 停在舊值 → 報 attr-clash", r.problems.length === 1 && r.problems[0].kind === "attr-clash" && r.problems[0].key === "年齡");
  ok("attr-clash 報告有人話", report(r).includes("改了一邊忘了另一邊"));
  ok("set 沒寫過的鍵 → 不比不報", lint([{ name: "阿澄", text: "祭司。", attrs: { "髮色": "黑" } }], DS).problems.length === 0);
}
{ /* 1.1.0：review——蒸餾覆核總表（原作者過目用的那一頁） */
  const DR = { records: [R(3, ["周大海"], "周大海死於沉港", { died: ["周大海"] }), Object.assign(R(4, ["周大海"], "據說他逃去了南洲", { cred: "hearsay" }), { ev: "第六章：碼頭上傳著", pending: "是傳聞還是伏筆，原作沒寫明" })] };
  const h = review([{ name: "周大海", text: "工頭。" }], DR);
  ok("review 回一頁 HTML", h.startsWith("<!doctype html>") && h.includes("紀錄總表（2 筆）"));
  ok("review 內嵌 lint 報告", h.includes("已經有他的死訊"));
  ok("review 有待裁清單", h.includes("待裁清單（1 筆") && h.includes("是傳聞還是伏筆"));
  ok("review 有依據原文與匯出", h.includes("碼頭上傳著") && h.includes("function out()"));
  ok("review 跳脫使用者文本", !review([{ name: "<script>alert(1)</script>", text: "x" }], DR).includes("<script>alert"));
  let fine = true; try { review(null, null); review([], { records: [{ id: "x", text: "y" }] }); } catch (e) { fine = false; } ok("review 怪輸入不炸", fine);
}
{ /* 怪輸入不炸 */
  [null, undefined, [], [null], [{}], [{ name: "" }], [{ name: "晴川", text: null }], [{ name: "😀", text: "x".repeat(5000) }]].forEach((bad, i) => {
    let fine = true; try { report(lint(bad, D)); } catch (e) { fine = false; } ok("怪詞條不炸 #" + i, fine);
  });
}

{ /* 1.2.0：覆核頁跟著 lang 走（#122 審核建議） */
  const DR = { records: [R(3, ["周大海"], "周大海死於沉港", { died: ["周大海"] })] };
  const E = [{ name: "周大海", text: "工頭。" }];
  const en = review(E, DR, { lang: "en" }), cn = review(E, DR, { lang: "zh-Hans" });
  ok("review lang=en：標題、表頭、選項、lint 報告全英文", en.includes('lang="en"') && en.includes("Timeline distillation review") && en.includes("<th>Keep</th>") && en.includes(">Hearsay (rumor)<") && !en.includes("已經有他的死訊"));
  ok("review lang=zh-Hans：整頁簡中", cn.includes('lang="zh-Hans"') && cn.includes("时间线蒸馏复核") && cn.includes("记录总表"));
  ok("review 沒給 lang → 繁中照舊（向下相容）", review(E, DR).includes("時間線蒸餾覆核") && review(E, DR).includes('lang="zh-Hant"'));
}

{ /* pages/review.html 的內嵌碼要跟 dist 一字不差（蘇綺 #128 審核：免得下一版悄悄落後） */
  const { readFileSync } = await import("node:fs");
  const page = readFileSync(new URL("../pages/review.html", import.meta.url), "utf8");
  const dist = readFileSync(new URL("../dist/index.mjs", import.meta.url), "utf8");
  ok("pages/review.html 內嵌碼＝dist/index.mjs（逃逸 </script 後逐字相同）", page.includes(dist.replace(/<\/script/g, "<\\/script")));
}

T.forEach(([n, c]) => console.log((c ? "✅ " : "❌ ") + n));
const bad = T.filter(x => !x[1]).length;
console.log(bad ? "❌ " + bad + " 項沒過" : "✅ 全過（" + T.length + " 項）");
process.exit(bad ? 1 : 0);
