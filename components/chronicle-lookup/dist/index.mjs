// community/chronicle-lookup: look up dated records before each message so the AI retells them instead of inventing. MIT License.
function _chronicle() {
  
  const arr = x => Array.isArray(x) ? x : x == null ? [] : [x];
  const short = n => String(n || "").split(/[·・]/)[0];
  const bare = n => String(n || "").replace(/（[^）]*）$/, ""), workOf = n => (/（([^）]+)）$/.exec(String(n || "")) || [])[1] || "";
  function nameWord(dict, w, n) { if (!w || w.length < 2) return; const d = dict[w]; if (!d) dict[w] = { type: "person", name: n }; else if (d.type === "person" && d.name !== n) d.names = [...new Set((d.names || [d.name]).concat(n))]; }
  function pick(C, T, t, said, here) {
    const by = W => t.names.filter(n => workOf(n) && W.has(workOf(n))), one = L => L.length === 1 ? L : null;
    const full = arr(here).filter(n => t.names.includes(n)), peers = new Set(T.filter(x => x !== t && x.type === "person" && !x.names && String(said).includes(x.w)).map(x => workOf(x.name)).filter(Boolean));
    return one(t.names.filter(n => workOf(n) && String(said).includes(workOf(n)))) || one(by(peers)) || (t.names.includes(t.w) ? [t.w] : null) || one(full) || one(by(new Set(arr(here).map(workOf).filter(Boolean)))) || [];
  }
  const flat = v => Array.isArray(v) ? v.filter(p => typeof p === "string").join("") : typeof v === "string" ? v : "";
  const MIN = { fmt: m => String(Math.floor(m / 60) % 24).padStart(2, "0") + ":" + String(m % 60).padStart(2, "0") };
  const yt = (w, Z) => w.show || (Z || TXT["zh-Hant"]).year(w.y);
  const FAR = 80;
  const tkey = w => ((+(w.y || 0)) * 366 + (+(w.d || 0))) * 1440 + (+(w.m || 0));
  function castNames(cast) {
    const L = []; let d = 0, w = "";
    for (const c of String(cast || "")) { if (c === "（") d++; if (c === "）") { d--; continue; } if (d) continue; if (c === "、") { if (w) L.push(w); w = ""; } else w += c; }
    if (w) L.push(w); return L.filter(x => x && x !== "玩家");
  }
  function build({ cases, arcs, bans } = {}) {
    cases = cases || []; arcs = arcs || [];
    const R = [], dict = {};
    const word = (w, type, name) => { if (w && String(w).length >= 2 && !dict[w]) dict[w] = { type, name: name || w }; };
    const person = n => { word(n, "person", n); if (short(n) !== n) word(short(n), "person", n); };
    cases.forEach(C => {
      const hides = new Set((C.claims || []).map(c => c.hides).filter(Boolean));
      (C.facts || []).forEach(f => {
        const things = [...new Set([].concat(...arr(f.pin).map(p => arr(p.on))).filter(x => !arr(f.who).includes(x)))];
        R.push({ id: "case:" + C.id + "#" + f.id, src: "tools/cases（" + C.name + "）" + f.id, text: f.text,
          who: arr(f.who), place: [C.where, f.place].filter(Boolean).join("·"), things,
          when: { y: (f.d || C.d).y, d: (f.d || C.d).d, m: f.at, m2: f.to }, secret: hides.has(f.id) ? 1 : 0 });
        arr(f.who).concat(arr(f.seen)).forEach(person); things.forEach(x => word(x, "thing"));
        word(f.place, "place");
      });
      (C.clues || []).forEach(k => { word(k.name, "thing"); arr(k.aka).forEach(a => word(a, "place", k.place)); word(k.place, "place"); });
      String(C.where || "").split("·").forEach(w => word(w, "place"));
    });
    arcs.forEach(A => {
      (A.acts || []).forEach(a => { if (a.title && a.title.length >= 2 && !dict[a.title]) dict[a.title] = { type: "event", name: a.title, arc: A.id, act: a.no };
        a.evs.forEach((e, i) => {
        const who = castNames(e.cast).map(n => n.replace(/（.*/, ""));
        R.push({ id: "arc:" + A.id + "#" + e.id, src: "data/timelines/" + A.id + ".json 第" + a.no + "幕第" + (i + 1) + "件", text: "〈" + e.title + "〉" + flat(e.happen).slice(0, 120),
          who, place: e.place, when: e.when ? { label: e.when } : undefined,
          prog: { arc: A.id, act: a.no, i } });
        who.forEach(person); word(e.place, "place"); word(e.title, "event");
      }); });
      (A.facts || []).forEach((f, k) => {
        const m = /^(\d+)(?:-(\d+|end))?$/.exec(String(f.at || "")), act = m ? +m[1] : 99, i = m && m[2] && m[2] !== "end" ? +m[2] - 1 : 98;
        R.push({ id: "arc:" + A.id + "#fact" + k, src: "data/timelines/" + A.id + ".json 近況（" + f.at + " 演完才算）", text: f.t,
          who: [A.who].filter(Boolean), prog: { arc: A.id, act, i, after: 1 }, need: f.need, all: f.all, not: f.not });
        person(A.who);
      });
      if (A.who) person(A.who);
    });
    R.forEach((r, i) => { r.n = i; });
    return { records: R, dict, trees: makeTrees(R), bans: arr(bans) };
  }
  function banOf(C, name, now) {
    return arr(C.bans).find(b => (b.who === name || b.who === bare(name) || b.who === short(name)) &&
      (now && now.y != null ? (!b.from || tkey(b.from) <= tkey(now)) && (!b.to || tkey(now) < tkey(b.to)) : !b.from && !b.to)) || null;
  }
  function makeTrees(R) {
    const era = {}, who = {};
    R.forEach(r => {
      if (r.when && r.when.y != null) { const y = era[r.when.y] = era[r.when.y] || {}; (y[r.when.d] = y[r.when.d] || []).push(r.n); }
      r.who.forEach(n => {
        const P = who[n] = who[n] || {};
        const period = r.when && r.when.y != null ? String(r.when.y) + " 年" : r.prog ? r.prog.arc + " 第" + r.prog.act + "幕" : "（沒標時間）";
        (P[period] = P[period] || []).push(r.n);
      });
    });
    Object.values(era).forEach(y => Object.values(y).forEach(L => L.sort((a, b) => (R[a].when.m || 0) - (R[b].when.m || 0))));
    return { era, who };
  }
  function tokens(dict, s) {
    s = String(s || ""); const keys = Object.keys(dict).sort((a, b) => b.length - a.length), out = [];
    let rest = s;
    keys.forEach(k => { if (rest.includes(k)) { out.push(Object.assign({ w: k }, dict[k])); rest = rest.split(k).join("｜"); } });
    const yr = s.match(/(\d{3,4})\s*年/g) || [];
    yr.forEach(y => out.push({ w: y, type: "year", name: y.replace(/\D/g, "") }));
    return out;
  }
  const TXT = {
    "zh-Hant": {
      mixedPick: (w, p, o) => "這裡說的「" + w + "」是" + p + "，不是" + o + "：外表、個性、親戚、能力都不要拿另一位的來用。",
      mixedMany: (w, n, names) => "叫「" + w + "」的有 " + n + " 位：" + names + "。看不出玩家說的是哪一位，不要自己挑，也不要讓任何一位出場，先讓場上的人問清楚是哪一位。",
      unknown: w => "「" + w + "」的事這個時間點還沒有人知道：在場的人都沒聽過這個名字，不要講出它的內容，也不要自己編一個。",
      eraClash: (a, as, b, bs) => a + "的紀錄在 " + as + " 年，" + b + "的在 " + bs + " 年，兩人沒有同時代的紀錄：不要把他們寫成見過面、打過照面或同場出現。",
      notYet: (n, f, now) => n + "最早出場是：" + f + "，現在是：" + now + "。" + n + "還沒登場，不要讓這個人出現、被提起或被認識。",
      isDead: (n, when, text) => n + "已經死了（" + (when ? when + "，" : "") + text + "）：不得再活著出場、說話或做事，只能當作過去的事被提起。",
      pastOnly: (n, y, nowY) => n + "的紀錄只到 " + y + " 年，現在是 " + nowY + " 年：講到" + n + "要當成過去的事，不要演成現在的人。",
      banned: (n, hide) => n + "在這個時間點不會出現（時間線設定）：不要讓這個人出場、說話或插手，也不要暗示會來。" + (hide ? "" : "已有的紀錄只能當過去的事被提起。"),
      notBorn: (n, b, now) => n + "出生於：" + b + "，現在是：" + now + "。" + n + "還沒出生，不要讓這個人出現、被提起或被認識，父母輩也還不認識這個名字。",
      belief: by => "〔" + (by ? by + "認為" : "有人認為") + "，未必是事實〕",
      hearsay: by => "〔" + (by ? by + "傳的說法" : "傳聞") + "，真偽未明〕",
      stateLine: (n, s) => n + "此刻的設定：" + s + "。跟人物條目不一樣時，以這一行為準。",
      year: y => y + " 年",
      dayOf: (y, d, mm) => y + " 年" + (d != null ? "第 " + d + " 天" : "") + (mm ? " " + mm : ""),
      act: a => "第" + a + "幕",
      present: list => "（在場：" + list + "）",
      sep: "、", comma: "，", colon: "：", tail: "）",
      callList: (names, multi, home) => "要帶還沒出場的人進場，只能從這份名單挑：" + (names || "（這一刻沒有人可以叫）") + "。名單外的人在這個時間點不存在、還沒登場或已經死了，不要出現，也不要暗示會來。" + (multi ? "故事發生在" + home + "，別的世界的人，玩家點名才會來。" : ""),
      homeNote: home => "故事發生在" + home + "，別的世界的人，玩家點名才會來。",
      override: "同一件事新舊紀錄不一致時，以時間晚的為準；這一局玩家實際做過的事（來源寫「這一局」）最優先，可以蓋過更早的紀錄。人物條目跟這裡不一樣時，以這裡為準。",
      more: "（同一題還有更多紀錄，玩家追問哪一件再查那一件）",
      world: w => w ? "〈" + w + "〉" : "這個世界",
      head: "（介面·編年史·這一刻：照紀錄演，沒寫到的時間、地點、人不要編。\n",
      linesHead: "（介面·編年史：下面是查得到的紀錄，照紀錄演，沒寫到的時間、地點、人不要編。\n"
    },
    "zh-Hans": {
      mixedPick: (w, p, o) => "这里说的「" + w + "」是" + p + "，不是" + o + "：外表、个性、亲戚、能力都不要拿另一位的来用。",
      mixedMany: (w, n, names) => "叫「" + w + "」的有 " + n + " 位：" + names + "。看不出玩家说的是哪一位，不要自己挑，也不要让任何一位出场，先让场上的人问清楚是哪一位。",
      unknown: w => "「" + w + "」的事这个时间点还没有人知道：在场的人都没听过这个名字，不要讲出它的内容，也不要自己编一个。",
      eraClash: (a, as, b, bs) => a + "的纪录在 " + as + " 年，" + b + "的在 " + bs + " 年，两人没有同时代的纪录：不要把他们写成见过面、打过照面或同场出现。",
      notYet: (n, f, now) => n + "最早出场是：" + f + "，现在是：" + now + "。" + n + "还没登场，不要让这个人出现、被提起或被认识。",
      isDead: (n, when, text) => n + "已经死了（" + (when ? when + "，" : "") + text + "）：不得再活着出场、说话或做事，只能当作过去的事被提起。",
      pastOnly: (n, y, nowY) => n + "的纪录只到 " + y + " 年，现在是 " + nowY + " 年：讲到" + n + "要当成过去的事，不要演成现在的人。",
      banned: (n, hide) => n + "在这个时间点不会出现（时间线设定）：不要让这个人出场、说话或插手，也不要暗示会来。" + (hide ? "" : "已有的纪录只能当过去的事被提起。"),
      notBorn: (n, b, now) => n + "出生于：" + b + "，现在是：" + now + "。" + n + "还没出生，不要让这个人出现、被提起或被认识，父母辈也还不认识这个名字。",
      belief: by => "〔" + (by ? by + "认为" : "有人认为") + "，未必是事实〕",
      hearsay: by => "〔" + (by ? by + "传的说法" : "传闻") + "，真伪未明〕",
      stateLine: (n, s) => n + "此刻的设定：" + s + "。跟人物条目不一样时，以这一行为准。",
      year: y => y + " 年",
      dayOf: (y, d, mm) => y + " 年" + (d != null ? "第 " + d + " 天" : "") + (mm ? " " + mm : ""),
      act: a => "第" + a + "幕",
      present: list => "（在场：" + list + "）",
      sep: "、", comma: "，", colon: "：", tail: "）",
      callList: (names, multi, home) => "要带还没出场的人进场，只能从这份名单挑：" + (names || "（这一刻没有人可以叫）") + "。名单外的人在这个时间点不存在、还没登场或已经死了，不要出现，也不要暗示会来。" + (multi ? "故事发生在" + home + "，别的世界的人，玩家点名才会来。" : ""),
      homeNote: home => "故事发生在" + home + "，别的世界的人，玩家点名才会来。",
      override: "同一件事新旧纪录不一致时，以时间晚的为准；这一局玩家实际做过的事（来源写「这一局」）最优先，可以盖过更早的纪录。人物条目跟这里不一样时，以这里为准。",
      more: "（同一题还有更多纪录，玩家追问哪一件再查那一件）",
      world: w => w ? "〈" + w + "〉" : "这个世界",
      head: "（介面·编年史·这一刻：照纪录演，没写到的时间、地点、人不要编。\n",
      linesHead: "（介面·编年史：下面是查得到的纪录，照纪录演，没写到的时间、地点、人不要编。\n"
    },
    en: {
      mixedPick: (w, p, o) => "Here \"" + w + "\" means " + p + ", not " + o + ": do not borrow the other one's looks, personality, relatives or abilities.",
      mixedMany: (w, n, names) => "There are " + n + " characters called \"" + w + "\": " + names + ". It is unclear which one the player means. Do not pick one yourself and do not bring any of them on stage; have someone in the scene ask which one.",
      unknown: w => "Nobody at this point in time knows anything about \"" + w + "\": the people here have never heard the name. Do not reveal what it is, and do not make something up.",
      eraClash: (a, as, b, bs) => a + "'s records are from " + as + ", " + b + "'s from " + bs + ". They share no era: do not write them as having met, crossed paths or appeared together.",
      notYet: (n, f, now) => n + " first appears at " + f + "; it is now " + now + ". " + n + " has not appeared yet: this person must not show up, be mentioned or be known.",
      isDead: (n, when, text) => n + " is dead (" + (when ? when + ", " : "") + text + "): this person must not appear alive, speak or act again, and may only be mentioned as a thing of the past.",
      pastOnly: (n, y, nowY) => n + "'s records end at year " + y + " and it is now year " + nowY + ": treat " + n + " as a figure of the past, not someone present.",
      banned: (n, hide) => n + " does not appear at this point in time (timeline setting): do not bring this person on stage, let them speak or interfere, and do not hint they will come." + (hide ? "" : " Existing records may only be mentioned as the past."),
      notBorn: (n, b, now) => n + " is born at " + b + "; it is now " + now + ". " + n + " has not been born yet: this person must not appear, be mentioned or be known, and even their parents do not know the name yet.",
      belief: by => "[" + (by ? "what " + by + " believes" : "what someone believes") + ", not necessarily true] ",
      hearsay: by => "[" + (by ? "rumor spread by " + by : "rumor") + ", unverified] ",
      stateLine: (n, s) => n + " right now: " + s + ". When a character entry disagrees, this line wins.",
      year: y => "year " + y,
      dayOf: (y, d, mm) => "year " + y + (d != null ? ", day " + d : "") + (mm ? " " + mm : ""),
      act: a => "act " + a,
      present: list => " (present: " + list + ")",
      sep: ", ", comma: ", ", colon: ": ", tail: ")",
      callList: (names, multi, home) => "To bring someone new on stage, pick only from this list: " + (names || "(nobody can be called right now)") + ". Anyone not on it does not exist yet, has not appeared or is dead at this point: they must not show up, and do not hint they will come." + (multi ? " The story takes place in " + home + "; people from other worlds come only when the player names them." : ""),
      homeNote: home => "The story takes place in " + home + "; people from other worlds come only when the player names them.",
      override: "When records disagree, the later one wins; what the player actually did in this session comes first and can override earlier records. When a character entry disagrees with these lines, these lines win.",
      more: "(More records on this topic; look one up when the player asks about it.)",
      world: w => w ? "<" + w + ">" : "this world",
      head: "(Interface - chronicle - this moment: play by the records; do not invent times, places or people they do not mention.\n",
      linesHead: "(Interface - chronicle: the records found are below; play by them and do not invent times, places or people they do not mention.\n"
    }
  };
  const textOf = lang => TXT[lang] || TXT["zh-Hant"];
  function progSeen(r, prog) {
    if (!r.prog) return true;
    const cur = (prog || {})[r.prog.arc];
    if (!cur) return false;
    const { act, i } = r.prog;
    if (act !== cur.act) return act < cur.act;
    if (r.prog.after) return i < cur.i || (i === cur.i && cur.st !== "on");
    return i < cur.i || (i === cur.i);
  }
  function whenSeen(r, now) {
    if (!r.when || r.when.y == null || !now) return true;
    return tkey(r.when) <= tkey(now);
  }
  function progAll(C) {
    const p = {};
    C.records.forEach(r => { if (!r.prog) return; const c = p[r.prog.arc];
      if (!c || r.prog.act > c.act || (r.prog.act === c.act && r.prog.i > c.i)) p[r.prog.arc] = { act: r.prog.act, i: r.prog.i, st: "res" }; });
    return p;
  }
  function query(C, sentence, ctx) {
    ctx = ctx || {};
    const Z = textOf(ctx.lang);
    const T = tokens(C.dict, sentence), R = C.records, hitBy = new Map(), dropped = [], mixed = [];
    T.forEach(t => { if (!t.names) return; t.picks = pick(C, T, t, ctx.said == null ? sentence : ctx.said, ctx.here);
      const other = t.names.filter(n => !t.picks.includes(n)).join(Z.sep);
      mixed.push(t.picks.length ? Z.mixedPick(t.w, t.picks[0], other) : Z.mixedMany(t.w, t.names.length, t.names.join(Z.sep))); });
    T.forEach(t => R.forEach(r => {
      const hit = t.type === "person" ? (t.picks || [t.name]).some(n => r.who.includes(n))
        : t.type === "year" ? r.when && String(r.when.y) === t.name
        : t.type === "place" ? String(r.place || "").includes(t.name) || r.text.includes(t.name)
        : t.type === "thing" ? arr(r.things).includes(t.name) || r.text.includes(t.name)
        : t.act != null ? r.prog && r.prog.arc === t.arc && r.prog.act === t.act && !r.prog.after : r.text.includes(t.name);
      if (hit) hitBy.set(r.n, (hitBy.get(r.n) || new Set()).add(t.w));
    }));
    let hits = [...hitBy.keys()].map(n => R[n]);
    hits = hits.filter(r => {
      if (r.secret && !ctx.all) { dropped.push([r, "secret"]); return false; }
      if (!whenSeen(r, ctx.now)) { dropped.push([r, "calendar"]); return false; }
      if (!progSeen(r, ctx.prog)) { dropped.push([r, "progress"]); return false; }
      if (r.need && ctx.mem && !r.need.some(k => ctx.mem.includes(k))) { dropped.push([r, "need"]); return false; }
      if (r.who.some(n => { const b = banOf(C, n, ctx.now); return b && b.hide; })) { dropped.push([r, "ban"]); return false; }
      return true;
    });
    const unknown = [];
    T.forEach(t => {
      if (t.type !== "event" && t.type !== "thing") return;
      const rows = [...hitBy.entries()].filter(([, ws]) => ws.has(t.w));
      if (!rows.length || rows.some(([n]) => hits.some(r => r.n === n))) return;
      const why = rows.map(([n]) => dropped.find(([r]) => r.n === n)).filter(Boolean).map(([, w]) => w);
      if (why.length && why.every(w => w === "calendar" || w === "progress")) unknown.push(Z.unknown(t.w));
    });
    const grams = new Set(); { const h = String(sentence).replace(/[^\u4e00-\u9fff]/g, ""); for (let i = 0; i + 1 < h.length; i++) grams.add(h.slice(i, i + 2)); }
    const sim = r => { let s = 0; grams.forEach(g => { if (r.text.includes(g)) s++; }); return s; };
    hits.sort((a, b) => (hitBy.get(b.n).size - hitBy.get(a.n).size) || (sim(b) - sim(a)) || ((a.when ? tkey(a.when) : 1e15) - (b.when ? tkey(b.when) : 1e15)) || a.n - b.n);
    hits = hits.slice(0, ctx.cap || 12);
    const guards = (ctx.quiet ? [] : mixed).concat(unknown);
    const ppl = [...new Set([].concat(...T.filter(t => t.type === "person").map(t => t.picks || [t.name])))];
    const vis = r => (!r.secret || ctx.all) && progSeen(r, ctx.prog);
    const spanOf = n => { const ys = R.filter(r => vis(r) && factual(r) && r.who.includes(n) && r.when && r.when.y != null && r.when.u !== "章").map(r => +r.when.y); return ys.length ? [Math.min(...ys), Math.max(...ys)] : null; };
    for (let i = 0; i < ppl.length; i++) for (let j = i + 1; j < ppl.length; j++) {
      const A = spanOf(ppl[i]), B = spanOf(ppl[j]);
      if (A && B && (B[0] - A[1] >= FAR || A[0] - B[1] >= FAR)) guards.push(Z.eraClash(short(ppl[i]), A[0] + (A[1] !== A[0] ? "–" + A[1] : ""), short(ppl[j]), B[0] + (B[1] !== B[0] ? "–" + B[1] : "")));
    }
    const hereNames = new Set(arr(ctx.here).map(x => C.dict[x] ? C.dict[x].name : x));
    ppl.forEach(n => {
      const L = lifeOf(C, n, ctx), A = spanOf(n);
      if (!L.first && !L.dead && !A && !hereNames.has(n) && !R.some(r => r.who.includes(n) && vis(r)) && R.some(r => r.who.includes(n) && !(r.secret && !ctx.all) && !progSeen(r, ctx.prog))) { guards.push(Z.unknown(short(n))); return; }
      if (ctx.now && ctx.now.y != null && L.born && tkey(L.born.when) > tkey(ctx.now)) guards.push(Z.notBorn(short(n), yt(L.born.when, Z), yt(ctx.now, Z)));
      else if (ctx.now && ctx.now.y != null && L.first && tkey(L.first.when) > tkey(ctx.now)) guards.push(Z.notYet(short(n), yt(L.first.when, Z), yt(ctx.now, Z)));
      else if (L.dead) guards.push(Z.isDead(short(n), L.dead.when && L.dead.when.y != null ? yt(L.dead.when, Z) : "", L.dead.text.slice(0, 30)));
      else if (A && ctx.now && ctx.now.y != null && +ctx.now.y - A[1] >= FAR) guards.push(Z.pastOnly(short(n), A[1], ctx.now.y));
      const b = banOf(C, n, ctx.now);
      if (b) guards.push(Z.banned(short(n), b.hide));
    });
    return { tokens: T, hits, guards, dropped };
  }
  const factual = r => !r.cred;
  function lifeOf(C, name, ctx) {
    ctx = ctx || {};
    const vis = r => (!r.secret || ctx.all) && progSeen(r, ctx.prog);
    const cal = C.records.filter(r => vis(r) && factual(r) && r.who.includes(name) && r.when && r.when.y != null);
    const deb = cal.filter(r => arr(r.debut).includes(name));
    const first = cal.length ? (deb.length ? deb : cal).reduce((a, r) => tkey(r.when) < tkey(a.when) ? r : a) : null;
    const seen = r => vis(r) && whenSeen(r, ctx.now);
    const evs = C.records.filter(r => seen(r) && factual(r) && (arr(r.died).includes(name) || arr(r.raised).includes(name)))
      .sort((a, b) => ((a.when && a.when.y != null ? tkey(a.when) : 0) - (b.when && b.when.y != null ? tkey(b.when) : 0)) || a.n - b.n);
    const last = evs[evs.length - 1];
    const bornR = C.records.filter(r => vis(r) && factual(r) && arr(r.born).includes(name) && r.when && r.when.y != null)
      .sort((a, b) => tkey(a.when) - tkey(b.when))[0] || null;
    return { first, dead: last && arr(last.died).includes(name) ? last : null, born: bornR };
  }
  function stateOf(C, name, ctx) {
    ctx = ctx || {};
    const vis = r => (!r.secret || ctx.all) && progSeen(r, ctx.prog);
    const rows = C.records.filter(r => vis(r) && factual(r) && whenSeen(r, ctx.now) && r.who.includes(name) && r.set && typeof r.set === "object")
      .sort((a, b) => ((a.when && a.when.y != null ? tkey(a.when) : 0) - (b.when && b.when.y != null ? tkey(b.when) : 0)) || a.n - b.n);
    return rows.reduce((s, r) => Object.assign(s, r.set), {});
  }
  function scene(C, o) {
    o = o || {}; const Z = textOf(o.lang), ctx = { now: o.now, prog: o.prog, said: o.said || "", here: arr(o.here), lang: o.lang };
    const q = query(C, [o.said, o.loc, arr(o.here).join("、")].filter(Boolean).join("。"), ctx);
    const s = at(C, ctx), hereSet = new Set(arr(o.here).map(n => C.dict[n] ? C.dict[n].name : n));
    const callable = s.alive.map(x => x.n).filter(n => !hereSet.has(n) && !q.tokens.some(t => t.names && t.names.includes(n) && !t.picks.includes(n)));
    const L = q.guards.map(g => "⚠ " + g);
    q.hits.forEach(r => L.push(lineOf(r, o.lang)));
    arr(o.here).forEach(n => { const full = C.dict[n] ? C.dict[n].name : n, st = stateOf(C, full, ctx);
      const s = Object.keys(st).map(k => k + Z.colon + st[k]).join(Z.sep);
      if (s) L.push(Z.stateLine(short(full), s)); });
    L.push(Z.callList(callable.map(short).join(Z.sep), false, ""));
    L.push(Z.override);
    return Z.head + L.map(x => x.startsWith("⚠") ? "- " + x : x.startsWith("- ") ? x : "- " + x).join("\n") + Z.tail;
  }
  function at(C, ctx) {
    ctx = ctx || {};
    const names = [...new Set([].concat(...C.records.map(r => r.who), ...C.records.map(r => arr(r.died))))];
    const out = { notYet: [], alive: [], dead: [], banned: [] };
    names.forEach(n => {
      const L = lifeOf(C, n, ctx);
      if (!L.first) { if (L.dead) out.dead.push({ n, y: null, t: L.dead.text }); return; }
      if (ctx.now && tkey(L.first.when) > tkey(ctx.now)) out.notYet.push({ n, y: L.first.when.y });
      else if (L.dead) out.dead.push({ n, y: L.dead.when ? L.dead.when.y : null, t: L.dead.text });
      else if (banOf(C, n, ctx.now)) out.banned.push({ n });
      else { const last = C.records.filter(r => r.who.includes(n) && r.when && r.when.y != null && r.place && (!ctx.now || tkey(r.when) <= tkey(ctx.now))).sort((a, b) => tkey(a.when) - tkey(b.when)).pop(); out.alive.push({ n, place: last ? last.place : "", y: last ? last.when.y : L.first.when.y }); }
    });
    const evs = C.records.filter(r => r.when && r.when.y != null);
    out.events = { done: evs.filter(r => !ctx.now || tkey(r.when) <= tkey(ctx.now)).length, future: ctx.now ? evs.filter(r => tkey(r.when) > tkey(ctx.now)).length : 0 };
    return out;
  }
  function lineOf(r, lang) {
    const Z = textOf(lang);
    const w = r.when && r.when.show ? r.when.show : r.when && r.when.y != null ? Z.dayOf(r.when.y, r.when.d, r.when.m != null ? MIN.fmt(r.when.m) + (r.when.m2 != null ? "–" + MIN.fmt(r.when.m2) : "") : "")
      : r.when && r.when.label ? r.when.label : r.prog ? Z.act(r.prog.act) : "";
    const tag = r.cred === "belief" ? Z.belief(r.by) : r.cred === "hearsay" ? Z.hearsay(r.by) : "";
    return "- " + [w, r.place].filter(Boolean).join(Z.comma) + (w || r.place ? Z.colon : "") + tag + r.text + (r.who.length > 1 ? Z.present(r.who.map(short).join(Z.sep)) : "");
  }
  function lines(q, lang) {
    const L = q.hits.map(r => lineOf(r, lang));
    const G = q.guards.map(g => "- ⚠ " + g);
    if (!L.length && !G.length) return "";
    const Zz = textOf(lang); return Zz.linesHead + G.concat(L).join("\n") + Zz.tail;
  }
  function add(C, rec) {
    const r = Object.assign({}, rec, { n: C.records.length, who: arr(rec.who) });
    C.records.push(r); C.trees = makeTrees(C.records);
    r.who.concat(arr(r.died)).forEach(n => { if (!C.dict[n]) C.dict[n] = { type: "person", name: n }; if (short(n) !== n && !C.dict[short(n)]) C.dict[short(n)] = { type: "person", name: n }; if (workOf(n)) nameWord(C.dict, bare(n), n);
      if (/^[\u4e00-\u9fff]{3}$/.test(bare(n))) nameWord(C.dict, bare(n).slice(1), n); });
    if (r.place) String(r.place).split("·").forEach(w => { if (w.length >= 2 && !C.dict[w]) C.dict[w] = { type: "place", name: w }; });
    arr(r.things).forEach(x => { if (x && String(x).length >= 2 && !C.dict[x]) C.dict[x] = { type: "thing", name: x }; });
    return r;
  }
  function printTree(C) {
    const R = C.records, out = [];
    out.push("◆ 編年樹（年 → 日 → 紀錄）");
    Object.keys(C.trees.era).sort((a, b) => a - b).forEach(y => { out.push("  " + y + " 年");
      Object.keys(C.trees.era[y]).sort((a, b) => a - b).forEach(d => { out.push("    第 " + d + " 天");
        C.trees.era[y][d].forEach(n => out.push("      " + (R[n].when.m != null ? MIN.fmt(R[n].when.m) : "--:--") + " " + R[n].text.slice(0, 40) + (R[n].secret ? "（掩蓋中）" : ""))); }); });
    out.push("◆ 人物樹（人 → 時期 → 事蹟）");
    Object.keys(C.trees.who).sort().forEach(n => { out.push("  " + n);
      Object.keys(C.trees.who[n]).forEach(p => { out.push("    " + p);
        C.trees.who[n][p].slice(0, 6).forEach(k => out.push("      ・" + R[k].text.slice(0, 40)));
        if (C.trees.who[n][p].length > 6) out.push("      …共 " + C.trees.who[n][p].length + " 筆"); }); });
    return out.join("\n");
  }
  return { build, query, lines, lineOf, add, at, lifeOf, stateOf, banOf, scene, tokens, textOf, progAll, progSeen };
}
const Chronicle = _chronicle();
function _relationNet() {
  const arr = x => Array.isArray(x) ? x : x == null || x === "" ? [] : [x], bare = n => String(n || "").replace(/\s*[（(][^）)]*[）)]$/, ""), tagOf = n => (/[（(]([^）)]+)[）)]$/.exec(String(n || "")) || [])[1] || "";
  const key = p => p.world + "\u0001" + p.name, same = (p, q) => key(p) === key(q);
  const code = p => "〔人·" + (p.world || "原本") + "·" + bare(p.name) + "〕";
  const HANT = {
    called: w => w ? "〈" + w + "〉" : "這個世界", nm: p => HANT.called(p.world) + "的" + p.name, home: (p, h) => (h ? "" : HANT.called(p.world) + "的") + p.name, and: "和", or: "、",
    lost: (w, L) => "叫「" + w + "」的不只一位：" + L + "。看不出玩家說的是哪一位，不要自己挑，先讓場上的人問清楚。",
    pick: (w, a, b) => "這裡說的「" + w + "」是" + a + "，不是" + b + "：外表、個性、親戚、能力都不要拿另一位的來用。",
    rel: (a, b, r, c) => "關係：" + a + "是" + b + "的" + r + (c ? "，叫對方「" + c + "」" : ""), tags: t => "世界書裡同名的不只一條，只用、只查這裡標的：" + t, wrap: L => "（介面·關係網：\n" + L + "）", head: (a, b) => "【" + a + "，不是" + b + "】\n" };
  const HANS = {
    called: w => w ? "〈" + w + "〉" : "这个世界", nm: p => HANS.called(p.world) + "的" + p.name, home: (p, h) => (h ? "" : HANS.called(p.world) + "的") + p.name, and: "和", or: "、",
    lost: (w, L) => "叫“" + w + "”的不止一位：" + L + "。看不出玩家说的是哪一位，不要自己挑，先让场上的人问清楚。",
    pick: (w, a, b) => "这里说的“" + w + "”是" + a + "，不是" + b + "：外表、性格、亲属、能力都不要拿另一位的来用。",
    rel: (a, b, r, c) => "关系：" + a + "是" + b + "的" + r + (c ? "，称呼对方“" + c + "”" : ""), tags: t => "世界书里同名的不止一条，只用、只查这里标的：" + t, wrap: L => "（界面·关系网：\n" + L + "）", head: (a, b) => "【" + a + "，不是" + b + "】\n" };
  const EN = {
    called: w => w ? "〈" + w + "〉" : "this world", nm: p => p.name + " of " + EN.called(p.world), home: (p, h) => p.name + (h ? "" : " of " + EN.called(p.world)), and: " and ", or: ", ",
    lost: (w, L) => "More than one character is called \"" + w + "\": " + L + ". It is unclear which one the player means. Do not choose. Let someone in the scene ask first.",
    pick: (w, a, b) => "\"" + w + "\" here is " + a + ", not " + b + ". Do not borrow the other one's looks, personality, family or abilities.",
    rel: (a, b, r, c) => "Relation: " + a + " is " + b + "'s " + r + (c ? ", and calls them \"" + c + "\"" : ""), tags: t => "Several lorebook entries share a name. Use and look up only the ones marked here: " + t, wrap: L => "(Interface · relations:\n" + L + ")", head: (a, b) => "【" + a + ", not " + b + "】\n" };
  const TEXT = { "zh-Hant": HANT, "zh-Hans": HANS, en: EN }, textOf = l => TEXT[l] || HANT;
  const HEAD = /^【(?:〈[^】\n]*〉的[^】\n]*，不是〈[^】\n]*|[^】\n]* of 〈[^】\n]*, not [^】\n]*)】\n/, OURS = /\n?(?:（介面·關係網：|（界面·关系网：|\(Interface · relations:)(?:\n- .*)+[）)](?=\n|$)/g;
  const strip = t => String(t || "").replace(OURS, "");
  const latin = c => /[\p{Script=Latin}\p{Script=Cyrillic}\p{Script=Greek}\d]/u.test(c || ""), low = t => { const l = t.toLowerCase(); return l.length === t.length ? l : t; };
  function find(t, w, from) { if (!w) return -1; const a = [...w], L = latin(a[0]), R = latin(a[a.length - 1]); if (!L && !R) return t.indexOf(w, from || 0);
    const T = low(t), W = low(w); for (let i = T.indexOf(W, from || 0); i >= 0; i = T.indexOf(W, i + 1)) if (!(L && latin(t[i - 1])) && !(R && latin(t[i + w.length]))) return i; return -1; }
  const has = (t, w) => find(t, w) >= 0, cut = (t, w) => { let out = "", at = 0; for (let i; (i = find(t, w, at)) >= 0; at = i + w.length) out += t.slice(at, i) + "｜"; return out + t.slice(at); };
  const of = (x, r) => [x + "的" + r, x + "の" + r, x + "의 " + r, x + "'s " + r, x + "’s " + r], yours = r => [].concat(...["你", "妳", "您"].map(y => [y + r, y + "的" + r]), ["あなたの" + r, "너의 " + r, "네 " + r, "your " + r]);
  function create(o) {
    const M = { home: o.home != null ? o.home : ((o.worlds || [])[0] || {}).name || "", akas: Object.create(null), people: Object.create(null), words: Object.create(null), active: o.active || (() => true), lang: o.lang }, names = arr(o.worlds).map(w => w.name); arr(o.worlds).forEach(w => { M.akas[w.name] = [w.name].concat(arr(w.aka)).filter(Boolean); });
    M.who = (world, n) => { const t = names.find(x => x && x === tagOf(n)); return t && t !== world ? { world: t, name: bare(n) } : { world, name: t ? bare(n) : n }; };
    M.put = (p, aka) => { if (!p.name) return; M.people[key(p)] = M.people[key(p)] || p; p = M.people[key(p)]; const b = bare(p.name), s = b.split(/[·・]/)[0];
      new Set([p.name, b, s, /^[\u4e00-\u9fff]{3}$/.test(b) ? b.slice(1) : ""].concat(arr(aka)).filter(x => x && (x.length >= 2 || x === b))).forEach(w => { const L = M.words[w] = M.words[w] || []; if (!L.some(q => same(p, q))) L.push(p); }); return p; };
    arr(o.people).forEach(p => M.put(M.who(p.world, p.name), p.aka));
    M.rels = arr(o.rels).map(r => Object.assign({}, r, { A: M.put(M.who(r.world, r.a)), B: M.put(M.who(r.world, r.b)) })).filter(r => r.A && r.B);
    return M;
  }
  function resolve(M, said, here, history) {
    const past = new Map(); arr(history).forEach(h => pick(M, strip(h), [], past).T.forEach(t => { if (t.picks.length === 1) past.set(bare(t.picks[0].name), t.picks[0]); }));
    return pick(M, strip(said), here, past);
  }
  function pick(M, said, here, past) {
    let rest = said; const T = [], R = M.rels.filter(r => M.active(r)), W = Object.keys(M.akas).filter(w => M.akas[w].some(a => has(said, a)));
    [].concat(...Object.values(M.akas)).sort((a, b) => b.length - a.length).forEach(a => { rest = cut(rest, a); });
    Object.keys(M.words).sort((a, b) => b.length - a.length).forEach(w => { if (has(rest, w)) { T.push({ w, all: M.words[w], picks: [] }); rest = cut(rest, w); } });
    const H = arr(here).map(n => { const c = M.words[n] || M.words[bare(n)] || []; return c.find(p => p.world === tagOf(n)) || c.find(p => p.world === M.home) || c[0]; }).filter(Boolean);
    const near = t => W.filter(x => M.akas[x].some(a => of(a, t.w).concat(t.w + "（" + a, a + t.w, t.w + " (" + a, a + " " + t.w, t.w + " of " + a, t.w + " of the " + a, t.w + " from " + a, t.w + " from the " + a).some(q => has(said, q))));
    T.forEach(t => { if (t.all.length === 1) t.picks = t.all.slice(); });
    const linked = (t, P) => t.all.filter(p => P.some(q => R.some(r => (same(r.A, p) && same(r.B, q)) || (same(r.B, p) && same(r.A, q)))));
    T.forEach(t => { if (t.picks.length) return; const n = near(t), stand = t.all.filter(p => H.some(h => same(h, p)));
      for (const L of [n.length ? t.all.filter(p => n.includes(p.world)) : [], t.all.filter(p => W.includes(p.world)),
        linked(t, [].concat(...T.filter(x => x !== t && x.all.length === 1).map(x => x.all))),
        t.all.filter(p => H.some(q => R.some(r => same(r.A, p) && same(r.B, q) && has(said, r.rel)))),
        stand.length === 1 ? stand : [], t.all.filter(p => [...past.values()].some(q => same(p, q))), t.all.filter(p => p.world === M.home)]) if (L.length) { t.picks = L; break; }
      if (t.picks.length > 1 && !n.length && new Set(t.picks.map(p => p.world)).size === 1) t.many = 1; });
    const add = (p, w) => { if (!T.some(t => t.picks.some(q => same(p, q)))) T.push({ w, all: M.words[bare(p.name)] || [p], picks: [p], rel: 1 }); };
    R.forEach(r => { T.slice().forEach(t => { if (!t.rel && t.picks.length === 1 && same(t.picks[0], r.B) && of(t.w, r.rel).some(q => has(said, q))) add(r.A, t.w + "的" + r.rel); }); });
    const you = R.filter(r => H.some(h => same(h, r.B)) && yours(r.rel).some(q => has(said, q))); if (you.length && you.every(r => same(r.A, you[0].A))) add(you[0].A, "你" + you[0].rel);
    return { T, H, worlds: W };
  }
  const lostOf = T => T.filter(t => !t.picks.length || t.many);
  function explain(M, X) {
    const { T, H } = X, Z = textOf(M.lang), nm = Z.nm, lost = lostOf(T), P = [].concat(...T.filter(t => !lost.includes(t)).map(t => t.picks)), G = [], tag = p => Z.home(p, p.world === M.home);
    T.forEach(t => { if (t.all.length < 2) return; const no = t.all.filter(p => !t.picks.some(q => same(p, q)));
      if (lost.includes(t)) G.push(Z.lost(t.w, (t.many ? t.picks : t.all).map(nm).join(Z.or)));
      else if (no.length) G.push(Z.pick(t.w, t.picks.map(nm).join(Z.and), no.map(nm).join(Z.or))); });
    const near = H.concat(P), rels = M.rels.filter(r => M.active(r) && near.some(p => same(p, r.A) || same(p, r.B))).slice(0, 10).map(r => Z.rel(tag(r.A), tag(r.B), r.rel, r.call));
    const tags = [...new Set(near.filter(p => (M.words[bare(p.name)] || []).length > 1).map(code))];
    return { guards: [...new Set(G)], rels: [...new Set(rels)], tags, tag };
  }
  function note(M, o) {
    const E = explain(M, resolve(M, o.said, o.here, o.history)), Z = textOf(M.lang), L = E.guards.map(g => "⚠ " + g).concat(E.rels); if (!L.length && !E.tags.length) return "";
    if (E.tags.length) L.push(Z.tags(E.tags.join("")));
    return Z.wrap(L.map(x => "- " + x).join("\n"));
  }
  function attach(M, o) { const s = strip(o.said), n = note(M, o); return n ? s + "\n" + n : s; }
  const ents = LB => arr(Array.isArray(LB) ? LB : LB && LB.entries).filter(e => e && typeof e === "object"), kws = e => arr(e.keywords).map(k => String(k).trim()).filter(Boolean);
  function groups(LB) {
    const by = new Map(); ents(LB).forEach((e, i) => { if (e.constant) return; new Set(kws(e)).forEach(k => { if (!by.has(k)) by.set(k, []); by.get(k).push(i); }); });
    const used = new Set(), out = []; [...by].filter(x => x[1].length > 1).sort((a, b) => b[1].length - a[1].length || a[0].length - b[0].length).forEach(([k, L]) => { const n = L.filter(i => !used.has(i)); if (n.length < 2) return; n.forEach(i => used.add(i)); out.push({ name: k, entries: n }); }); return out;
  }
  function peopleOf(LB, owner) {
    const E = ents(LB), P = [], bad = []; groups(LB).forEach(g => { const W = [...new Set(g.entries.map(i => owner[i]).filter(Boolean))]; if (W.length < 2) return;
      W.forEach(w => { const L = g.entries.filter(i => owner[i] === w); P.push({ name: g.name, world: w, aka: [...new Set([].concat(...L.map(i => kws(E[i]))))].filter(k => !/^〔人·/.test(k)), entries: L }); }); g.entries.filter(i => !owner[i]).forEach(i => bad.push(i)); });
    return { people: P, bad };
  }
  const plainName = e => { const m = /^〔人·(.+)·[^·]+〕$/.exec(String(arr(e && e.secondaryKeywords)[0] || "")), n = String(e && e.name || ""), t = m ? "｜" + m[1] : ""; return t && n.endsWith(t) ? n.slice(0, -t.length) : n; };
  const MAX = 4000;
  function bind(LB, owner, o) {
    const nm = textOf((o || {}).lang).nm, out = JSON.parse(JSON.stringify(LB)), E = ents(out), { people, bad } = peopleOf(LB, owner), done = [], long = [];
    people.forEach(p => p.entries.forEach(i => { const e = E[i], t = code(p); if (arr(e.secondaryKeywords).length && !arr(e.secondaryKeywords).every(k => /^〔人·/.test(k))) { bad.push(i); return; }
      const n = plainName(e), body = String(e.content || "").replace(HEAD, ""), Z = textOf((o || {}).lang), head = Z.head(nm(p), people.filter(q => q.name === p.name && !same(p, q)).map(nm).join(Z.or));
      e.name = n.includes(p.world) ? n : n + "｜" + p.world; if ([...(head + body)].length > MAX) { long.push(i); e.content = body; } else e.content = head + body; e.semanticRecall = false;
      e.keywords = [...new Set(kws(e).filter(k => !/^〔人·/.test(k)).concat(t))]; e.secondaryKeywords = [t]; e.matchOptions = Object.assign({ order: 100, caseSensitive: false, matchWholeWords: false }, e.matchOptions, { selective: true, selectiveLogic: 0, scanDepth: 1 }); done.push(i); }));
    return { lorebook: out, done, bad: [...new Set(bad)], long };
  }
  function fired(LB, msgs) {
    return ents(LB).filter(e => { if (e.constant || e.disabled) return false; const o = e.matchOptions || {}, t = msgs.slice(-(o.scanDepth || 2)).join("\n").toLowerCase(), on = k => arr(k).some(x => x && t.includes(String(x).toLowerCase())); return on(e.keywords) && (!o.selective || !arr(e.secondaryKeywords).length || on(e.secondaryKeywords)); });
  }
  function parseRel(s) {
    s = String(s || "").trim().replace(/^[-*•・]\s*/, "").replace(/[。.]$/, ""); const m = /^(.+?)\s*是\s*(.+)的\s*([^的，,]+?)(?:\s*[，,]\s*(?:平常)?叫(?:他|她|牠|它|對方)?\s*[「『"“]?(.+?)[」』"”]?)?$/.exec(s);
    return m ? { a: m[1].trim(), b: m[2].trim(), rel: m[3].trim(), call: (m[4] || "").trim() } : null;
  }
  return { create, resolve, explain, lostOf, same, note, attach, strip, groups, peopleOf, bind, fired, plainName, parseRel, code, bare };
}
let _builtinNet;
function _worlds(Net) {
  const { resolve, same } = Net;
  const arr = x => Array.isArray(x) ? x : x == null || x === "" ? [] : [x], tkey = w => ((+(w.y || 0)) * 366 + (+(w.d || 0))) * 1440 + (+(w.m || 0));
  function splitProg(p, home) {
    const by = {};
    if (p) Object.keys(p).forEach(k => { const v = p[k];
      if (v && typeof v === "object" && (v.act == null || typeof v.act === "object")) by[k] = Object.assign({}, by[k], v);
      else { by[home] = by[home] || {}; by[home][k] = v; } });
    return w => by[w];
  }
  function create(Ch, o) {
    const W = {}, st = { progOf: null };
    const M = Net.create({ home: o.home, worlds: o.worlds, people: o.people, rels: o.rels, lang: o.lang, active: r => { const n = (W[r.world] || {}).now; const cal = !n || ((!r.from || tkey(r.from) <= tkey(n)) && (!r.to || tkey(n) < tkey(r.to))); return cal && Ch.progSeen(r, st.progOf ? st.progOf(r.world) : undefined); } });
    M.Ch = Ch; M.worlds = W; M.lang = o.lang; M._st = st;
    o.worlds.forEach(w => { const C = Ch.build({ cases: [], arcs: [], bans: w.bans }); arr(w.records).forEach(r => { Ch.add(C, r); [].concat(r.who, arr(r.died)).forEach(n => M.put(M.who(w.name, n))); });
      if (w.dict) Object.keys(w.dict).forEach(k => { if (!C.dict[k]) C.dict[k] = w.dict[k]; });
      W[w.name] = { C, now: w.now }; });
    M.open = !!o.open;
    return M;
  }
  function scene(M, o) {
    o = o || {}; const progOf = splitProg(o.prog, M.home); if (M._st) M._st.progOf = progOf;
    const X0 = resolve(M, o.said, o.here), { T, H } = X0, E = Net.explain(M, X0), G = E.guards, body = [], P = [].concat(...T.map(t => t.picks)), tag = E.tag, Ch = M.Ch, Z = Ch.textOf(M.lang), called = Z.world;
    const lost = Net.lostOf(T), use = [M.home].concat([...new Set(P.concat(H).map(p => p.world))].filter(w => w !== M.home && M.worlds[w]));
    const ok = [];
    const off = [].concat(...T.map(t => t.all.filter(p => !t.picks.includes(p) || t.many)));
    use.forEach(w => { const X = M.worlds[w], C = X.C, full = p => p.world === w ? p.name : p.name + "（" + p.world + "）"; if (!C.records.length) return;
      let s = String(o.said || ""); T.forEach(t => { if (t.rel) return; const n = lost.includes(t) ? [] : t.picks.map(full).filter(x => C.dict[x]); s = s.split(t.w).join(n.length ? n.join("、") : "｜"); });
      const prog = progOf(w);
      const mine = H.concat(T.filter(t => t.rel).map(t => t.picks[0])).map(full).filter(x => C.dict[x]); const q = Ch.query(C, s, { now: X.now, said: s, here: mine, quiet: 1, prog, cap: 5, lang: M.lang }), q2 = mine.length || (o.loc && w === M.home) ? Ch.query(C, mine.concat(w === M.home && o.loc ? [o.loc] : []).join("、"), { now: X.now, quiet: 1, prog, cap: 3, here: mine, lang: M.lang }) : { hits: [], guards: [] };
      const seen = new Set(); q.guards.concat(q2.guards).forEach(g => { if (!seen.has(g)) { seen.add(g); G.push((w === M.home ? "" : called(w) + "：") + g); } });
      let left = 650;
      q.hits.concat(q2.hits).filter(r => !seen.has(r) && seen.add(r) && !r.who.some(n => off.some(p => same(p, M.who(w, n))))).slice(0, 8).some(r => {
        const line = (w === M.home ? "" : called(w) + "　") + Ch.lineOf(r, M.lang).slice(2);
        if (left < line.length && body.length) { body.push(Z.more); return true; }
        left -= line.length; body.push(line); return false; });
      const alive = new Set(Ch.at(C, { now: X.now, prog }).alive.map(x => x.n)), hid = n => H.some(h => same(h, M.who(w, n)));
      if (w === M.home) [...alive].forEach(n => { const p = M.who(w, n); if (p.world === w && !hid(n) && !lost.some(t => t.all.some(q => same(p, q))) && !T.some(t => t.all.some(q => same(p, q)) && !t.picks.some(q => same(p, q)))) ok.push(n); });
      else P.filter(p => p.world === w && alive.has(p.name) && !hid(p.name)).forEach(p => ok.push(tag(p))); });
    const stL = [];
    if (Ch.stateOf) H.forEach(h => { const X = M.worlds[h.world]; if (!X) return;
      const st = Ch.stateOf(X.C, h.name, { now: X.now, prog: progOf(h.world) });
      const s = Object.keys(st).map(k => k + Z.colon + st[k]).join(Z.sep);
      if (s) stL.push(Z.stateLine(h.name.split(/[·・]/)[0], s)); });
    if (M.open && !G.length && !body.length && !E.rels.length && !stL.length) return "";
    const multi = Object.keys(M.worlds).length > 1, L = [...new Set(G)].map(g => "⚠ " + g).concat(E.rels, body, stL);
    if (!M.open) L.push(Z.callList([...new Set(ok)].join(Z.sep), multi, called(M.home)));
    else if (multi) L.push(Z.homeNote(called(M.home)));
    L.push(Z.override);
    return Z.head + L.map(x => "- " + x).join("\n") + (E.tags.length ? "\n" + E.tags.join("") : "") + Z.tail;
  }
  return { create, scene };
}
export function createChronicle() { return Chronicle; }
export function createWorlds(data, opts) {
  const net = (opts && opts.net) || _builtinNet || (_builtinNet = _relationNet());
  const W = _worlds(net);
  const M = W.create(Chronicle, Object.assign({}, data || {}, (opts && opts.lang) ? { lang: opts.lang } : {}));
  M._W = W;
  return M;
}
export function sceneNote(M, o) { return M._W.scene(M, o); }
export default { createChronicle, createWorlds, sceneNote };
