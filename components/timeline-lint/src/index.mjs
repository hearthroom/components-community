// community/timeline-lint: author-side check for conflicts between world-book entries and a dated timeline. MIT License.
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
  return { build, add, lifeOf, stateOf, progAll, textOf };
}
const Chronicle = _chronicle();
function _timelineLint() {
  const Ch = Chronicle;
  const arr = x => Array.isArray(x) ? x : x == null || x === "" ? [] : [x];
  const FAR = 80;
  const DEAD_WORDS = ["已故", "生前", "死了", "死於", "死去", "戰死", "战死", "病死", "身亡", "亡故", "陣亡", "阵亡", "逝世", "過世", "过世", "去世", "殉", "犧牲", "牺牲", "遇害", "喪生", "丧生", "歿", "殁", "亡靈", "亡灵", "鬼魂", "亡者", "遺孀", "遗孀", "遺體", "遗体", "deceased", "the late", "died", "killed", "passed away", "posthumous"];
  const latin = c => /[\p{Script=Latin}\p{Script=Cyrillic}\p{Script=Greek}\d]/u.test(c || ""), low = t => { const l = t.toLowerCase(); return l.length === t.length ? l : t; };
  function found(t, w) {
    if (!w) return false; const a = [...w], L = latin(a[0]), R = latin(a[a.length - 1]);
    if (!L && !R) return t.includes(w);
    const T = low(t), W = low(w);
    for (let i = T.indexOf(W); i >= 0; i = T.indexOf(W, i + 1)) if (!(L && latin(t[i - 1])) && !(R && latin(t[i + w.length]))) return true;
    return false;
  }
  const TXT = {
    "zh-Hant": {
      deadAlive: (e, w, y) => "詞條「" + e + "」把他寫成還活著，時間線" + (w ? "〈" + w + "〉" : "") + (y != null ? "第 " + y + " 年" : "") + "已經有他的死訊。標 dead: true，或改詞條、加「生前」「已故」這類字。",
      deadYear: (e, ey, ty) => "詞條「" + e + "」標的死亡年是第 " + ey + " 年，時間線的死訊在第 " + ty + " 年：兩邊有一邊寫錯了，對一下。",
      attrClash: (e, k, ev, tv) => "詞條「" + e + "」的「" + k + "」寫 " + ev + "，時間線 set 出來的最新值是 " + tv + "：改了一邊忘了另一邊（轉生、性轉、返老還童最常見）。",
      eraClash: (e, a, as, b, bs) => "詞條「" + e + "」提到" + b + "，但" + a + "的紀錄在 " + as + " 年、" + b + "的在 " + bs + " 年，兩人差了一個時代：別把他們寫成見過面。",
      ambiguous: (e, ws) => "詞條「" + e + "」這個名字在 " + ws.map(w => "〈" + w + "〉").join("、") + " 都有紀錄，詞條沒標是哪個世界的：加 world 欄位，不然查閱會選錯人。",
      unknownWorld: (e, w, ws) => "詞條「" + e + "」標的世界〈" + w + "〉在時間線裡找不到" + (ws.length ? "（時間線裡有：" + ws.map(x => "〈" + x + "〉").join("、") + "）" : "") + "：名字對不上，這條詞條完全沒被檢查。",
      head: n => (n ? "❌ 找到 " + n + " 處詞條跟時間線打架：" : "✅ 詞條跟時間線沒有打架。"),
      foot: c => "（共查了 " + c + " 條詞條）"
    },
    "zh-Hans": {
      deadAlive: (e, w, y) => "词条“" + e + "”把他写成还活着，时间线" + (w ? "〈" + w + "〉" : "") + (y != null ? "第 " + y + " 年" : "") + "已经有他的死讯。标 dead: true，或改词条、加“生前”“已故”这类字。",
      deadYear: (e, ey, ty) => "词条“" + e + "”标的死亡年是第 " + ey + " 年，时间线的死讯在第 " + ty + " 年：两边有一边写错了，对一下。",
      attrClash: (e, k, ev, tv) => "词条“" + e + "”的“" + k + "”写 " + ev + "，时间线 set 出来的最新值是 " + tv + "：改了一边忘了另一边（转生、性转、返老还童最常见）。",
      eraClash: (e, a, as, b, bs) => "词条“" + e + "”提到" + b + "，但" + a + "的纪录在 " + as + " 年、" + b + "的在 " + bs + " 年，两人差了一个时代：别把他们写成见过面。",
      ambiguous: (e, ws) => "词条“" + e + "”这个名字在 " + ws.map(w => "〈" + w + "〉").join("、") + " 都有纪录，词条没标是哪个世界的：加 world 字段，不然查阅会选错人。",
      unknownWorld: (e, w, ws) => "词条“" + e + "”标的世界〈" + w + "〉在时间线里找不到" + (ws.length ? "（时间线里有：" + ws.map(x => "〈" + x + "〉").join("、") + "）" : "") + "：名字对不上，这条词条完全没被检查。",
      head: n => (n ? "❌ 找到 " + n + " 处词条跟时间线打架：" : "✅ 词条跟时间线没有打架。"),
      foot: c => "（共查了 " + c + " 条词条）"
    },
    "en": {
      deadAlive: (e, w, y) => "Entry \"" + e + "\" treats them as alive, but the timeline" + (w ? " of " + w : "") + " has their death" + (y != null ? " in year " + y : "") + ". Set dead: true on the entry, or fix its text / mark it with \"the late\" / \"deceased\".",
      deadYear: (e, ey, ty) => "Entry \"" + e + "\" says the death was in year " + ey + ", but the timeline has it in year " + ty + ": one side is wrong, reconcile them.",
      attrClash: (e, k, ev, tv) => "Entry \"" + e + "\" gives \"" + k + "\" as " + ev + ", but the latest value set by the timeline is " + tv + ": one side was changed and the other forgotten (reincarnation, gender or age changes are the usual case).",
      eraClash: (e, a, as, b, bs) => "Entry \"" + e + "\" mentions " + b + ", but " + a + "'s records are from " + as + " and " + b + "'s from " + bs + ". They share no era: do not write them as having met.",
      ambiguous: (e, ws) => "Entry \"" + e + "\" matches people in " + ws.join(", ") + ". Add a world field, or lookups may pick the wrong one.",
      unknownWorld: (e, w, ws) => "Entry \"" + e + "\" names a world (" + w + ") that is not in the timeline" + (ws.length ? " (the timeline has: " + ws.join(", ") + ")" : "") + ": the names do not match, so this entry was not checked at all.",
      head: n => (n ? "❌ Found " + n + " conflict(s) between entries and the timeline:" : "✅ No conflicts between entries and the timeline."),
      foot: c => "(checked " + c + " entries)"
    }
  };
  const textOf = lang => TXT[lang] || TXT["zh-Hant"];
  function spanOf(C, name) {
    const ys = C.records.filter(r => !r.cred && (r.who.includes(name) || arr(r.died).includes(name)) && r.when && r.when.y != null).map(r => +r.when.y);
    return ys.length ? [Math.min(...ys), Math.max(...ys)] : null;
  }
  function lint(entries, data, opts) {
    opts = opts || {}; data = data || {};
    const worlds = data.worlds ? data.worlds : [{ name: "", records: data.records || [] }];
    const built = worlds.map(w => { const C = Ch.build({ cases: [], arcs: [], bans: w.bans }); arr(w.records).forEach(r => Ch.add(C, r)); return { name: w.name, C, ctx: { prog: Ch.progAll(C) } }; });
    const problems = [], hasOf = n => built.filter(b => b.C.records.some(r => r.who.includes(n) || arr(r.died).includes(n)));
    arr(entries).forEach(e => {
      if (!e || !e.name) return;
      const text = String(e.text || ""), owners = hasOf(e.name);
      if (owners.length > 1 && !e.world) problems.push({ kind: "ambiguous", entry: e.name, worlds: owners.map(b => b.name) });
      const hitW = e.world ? built.find(x => x.name === e.world) : null;
      const b = hitW || (e.world
        ? (built.length === 1 && !built[0].name ? built[0] : null)
        : (owners.length === 1 ? owners[0] : built.find(x => x.name === (data.home || (worlds[0] || {}).name))));
      if (!b) { if (e.world) problems.push({ kind: "unknown-world", entry: e.name, world: e.world, worlds: built.map(x => x.name).filter(Boolean) }); return; }
      const L = Ch.lifeOf(b.C, e.name, b.ctx);
      const body = text + " " + e.name;
      if (L && L.dead && !e.dead && !DEAD_WORDS.some(w => found(body, w)))
        problems.push({ kind: "dead-alive", entry: e.name, world: b.name, year: L.dead.when && L.dead.when.y });
      if (L && L.dead && e.deadY != null && L.dead.when && L.dead.when.y != null && +e.deadY !== +L.dead.when.y)
        problems.push({ kind: "dead-year", entry: e.name, world: b.name, entryYear: +e.deadY, year: +L.dead.when.y });
      if (e.attrs && typeof e.attrs === "object" && Ch.stateOf) {
        const st = Ch.stateOf(b.C, e.name, b.ctx);
        Object.keys(e.attrs).forEach(k => { if (st[k] != null && String(st[k]) !== String(e.attrs[k]))
          problems.push({ kind: "attr-clash", entry: e.name, world: b.name, key: k, entryVal: e.attrs[k], val: st[k] }); });
      }
      const A = spanOf(b.C, e.name);
      if (A) {
        const names = [...new Set([].concat(...b.C.records.map(r => r.who.concat(arr(r.died)))))];
        names.filter(n => n !== e.name && n.length >= 2 && found(text, n)).forEach(n => {
          const B = spanOf(b.C, n);
          if (B && (B[0] - A[1] >= FAR || A[0] - B[1] >= FAR)) problems.push({ kind: "era-clash", entry: e.name, world: b.name, who: n, a: A, b: B });
        });
      }
    });
    return { problems, checked: arr(entries).length };
  }
  function report(res, lang) {
    const Z = textOf(lang), span = s => s[0] + (s[1] !== s[0] ? "–" + s[1] : "");
    const L = res.problems.map(p =>
      p.kind === "dead-alive" ? "- " + Z.deadAlive(p.entry, p.world, p.year) :
      p.kind === "dead-year" ? "- " + Z.deadYear(p.entry, p.entryYear, p.year) :
      p.kind === "attr-clash" ? "- " + Z.attrClash(p.entry, p.key, p.entryVal, p.val) :
      p.kind === "era-clash" ? "- " + Z.eraClash(p.entry, p.entry, span(p.a), p.who, span(p.b)) :
      p.kind === "unknown-world" ? "- " + Z.unknownWorld(p.entry, p.world, p.worlds) :
      "- " + Z.ambiguous(p.entry, p.worlds));
    return [Z.head(res.problems.length)].concat(L).concat([Z.foot(res.checked)]).join("\n");
  }
  return { lint, report, textOf };
}
const TimelineLint = _timelineLint();
function _timelineReview() {
  const Lint = TimelineLint;
  const arr = x => Array.isArray(x) ? x : x == null ? [] : [x];
  const esc = s => String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const TXT = {
    "zh-Hant": { title: "時間線蒸餾覆核", font: '"Microsoft JhengHei"',
      note: "這一頁是 AI 從文本蒸餾出來的時間線，給原作者過目用：<b>每一列看一眼</b>——文本對不對、年分對不對、證據等級對不對（事實／心證／旁證可直接改）。不要的列把勾拿掉。黃底是 AI 判不動的，「待裁」欄寫著它卡在哪，請你裁。看完按最下面的「匯出」，把 JSON 貼回時間線檔。",
      lint: "矛盾檢查（timeline-lint）", pendH: n => "待裁清單（" + n + " 筆，先看這裡）", tableH: n => "紀錄總表（" + n + " 筆）",
      th: ["留", "世界", "年", "誰", "文本（含生死、屬性）", "證據等級", "依據原文", "待裁"],
      cred: { "": "事實", belief: "心證（某人認為）", hearsay: "旁證（傳聞）" }, byPh: "誰認為／誰傳的",
      born: "出生：", died: "死訊：", raised: "復活：", yearAt: y => "，第 " + y + " 年",
      exportH: "匯出", exportBtn: "匯出改好的時間線 JSON", outPh: "按上面的按鈕，結果出現在這裡；全選複製貼回時間線檔" },
    "zh-Hans": { title: "时间线蒸馏复核", font: '"Microsoft YaHei"',
      note: "这一页是 AI 从文本蒸馏出来的时间线，给原作者过目用：<b>每一行看一眼</b>——文本对不对、年份对不对、证据等级对不对（事实／心证／旁证可直接改）。不要的行把勾去掉。黄底是 AI 判不动的，“待裁”栏写着它卡在哪，请你裁。看完按最下面的“导出”，把 JSON 贴回时间线文件。",
      lint: "矛盾检查（timeline-lint）", pendH: n => "待裁清单（" + n + " 条，先看这里）", tableH: n => "记录总表（" + n + " 条）",
      th: ["留", "世界", "年", "谁", "文本（含生死、属性）", "证据等级", "依据原文", "待裁"],
      cred: { "": "事实", belief: "心证（某人认为）", hearsay: "旁证（传闻）" }, byPh: "谁认为／谁传的",
      born: "出生：", died: "死讯：", raised: "复活：", yearAt: y => "，第 " + y + " 年",
      exportH: "导出", exportBtn: "导出改好的时间线 JSON", outPh: "按上面的按钮，结果出现在这里；全选复制贴回时间线文件" },
    en: { title: "Timeline distillation review", font: "sans-serif",
      note: "This page holds the timeline an AI distilled from your prose, for you — the original author — to look over: <b>glance at every row</b> — is the text right, the year right, the evidence grade right (fact / belief / hearsay can be changed in place). Untick rows you do not want. Yellow rows are the ones the AI could not decide; the \"to rule on\" column says where it got stuck. When done, press Export at the bottom and paste the JSON back into your timeline file.",
      lint: "Conflict check (timeline-lint)", pendH: n => "To rule on (" + n + " records, start here)", tableH: n => "All records (" + n + ")",
      th: ["Keep", "World", "Year", "Who", "Text (with life events and attributes)", "Evidence", "Source quote", "To rule on"],
      cred: { "": "Fact", belief: "Belief (someone thinks so)", hearsay: "Hearsay (rumor)" }, byPh: "who thinks / who spread it",
      born: "Born: ", died: "Death: ", raised: "Raised: ", yearAt: y => ", year " + y,
      exportH: "Export", exportBtn: "Export the corrected timeline JSON", outPh: "Press the button above; the result appears here. Select all, copy, and paste it back into your timeline file." } };
  const textOf = l => TXT[l] || TXT["zh-Hant"];
  function page(entries, data, opts) {
    entries = arr(entries); data = data || {};
    const lang = (opts || {}).lang, Z = textOf(lang), langAttr = TXT[lang] ? lang : "zh-Hant";
    const worlds = data.worlds ? data.worlds : [{ name: "", records: arr(data.records) }];
    const lintTxt = Lint.report(Lint.lint(entries, data), lang);
    const rows = [];
    worlds.forEach((w, wi) => arr(w.records).forEach((r, k) => rows.push({ w: w.name || "", wi, k, r })));
    rows.sort((a, b) => (a.w > b.w ? 1 : a.w < b.w ? -1 : 0) || (((a.r.when || {}).y || 0) - ((b.r.when || {}).y || 0)));
    const pend = rows.filter(x => x.r.pending);
    const opt = c => Object.keys(Z.cred).map(k => `<option value="${k}"${(c || "") === k ? " selected" : ""}>${Z.cred[k]}</option>`).join("");
    const life = r => [arr(r.born).length ? Z.born + arr(r.born).join("、") : "", arr(r.died).length ? Z.died + arr(r.died).join("、") : "", arr(r.raised).length ? Z.raised + arr(r.raised).join("、") : ""].filter(Boolean).join("；");
    const trOf = (x, i) => `<tr data-i="${i}"${x.r.pending ? ' class="pend"' : ""}><td><input type="checkbox" checked></td><td>${esc(x.w)}</td><td>${x.r.when && x.r.when.y != null ? esc(x.r.when.y) : ""}</td><td>${esc(arr(x.r.who).join("、"))}</td><td>${esc(x.r.text)}${life(x.r) ? `<br><small class="lf">${esc(life(x.r))}</small>` : ""}${x.r.set ? `<br><small class="st">set：${esc(Object.keys(x.r.set).map(k => k + "=" + x.r.set[k]).join("、"))}</small>` : ""}</td><td><select class="cred">${opt(x.r.cred)}</select><input class="by" placeholder="${esc(Z.byPh)}" value="${esc(x.r.by || "")}"></td><td class="ev">${esc(x.r.ev || "")}</td><td class="pd">${esc(x.r.pending || "")}</td></tr>`;
    return `<!doctype html><html lang="${langAttr}"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
  <title>${Z.title}</title><style>
  body{font:15px/1.7 system-ui,${Z.font},sans-serif;margin:24px auto;max-width:1100px;color:#222;padding:0 12px}
  h1{font-size:22px}h2{font-size:17px;margin-top:28px;border-left:4px solid #888;padding-left:8px}
  table{border-collapse:collapse;width:100%;font-size:13.5px}th,td{border:1px solid #ccc;padding:5px 7px;vertical-align:top;text-align:left}
  th{background:#f3f3f3}tr.pend{background:#fff7dc}.lf{color:#a33}.st{color:#36c}.ev{color:#666;max-width:220px}.pd{color:#a60;max-width:160px}
  select,input{font:13px system-ui;margin:1px 0}input.by{width:110px}
  pre{background:#f6f6f6;padding:10px;white-space:pre-wrap;border:1px solid #ddd}
  button{font:14px system-ui;padding:6px 14px;margin:8px 0}textarea{width:100%;height:160px;font:12px monospace}
  .note{color:#666;font-size:13.5px}</style>
  <h1>${Z.title}</h1>
  <p class="note">${Z.note}</p>
  <h2>${Z.lint}</h2><pre>${esc(lintTxt)}</pre>
  ${pend.length ? `<h2>${Z.pendH(pend.length)}</h2><ul>${pend.map(x => `<li><b>${esc(arr(x.r.who).join("、"))}</b>（${esc(x.w)}${x.r.when && x.r.when.y != null ? Z.yearAt(esc(x.r.when.y)) : ""}）：${esc(x.r.text)}——<span style="color:#a60">${esc(x.r.pending)}</span></li>`).join("")}</ul>` : ""}
  <h2>${Z.tableH(rows.length)}</h2>
  <table><tr>${Z.th.map(h => "<th>" + h + "</th>").join("")}</tr>
  ${rows.map(trOf).join("\n")}</table>
  <h2>${Z.exportH}</h2>
  <button onclick="out()">${Z.exportBtn}</button>
  <textarea id="o" placeholder="${esc(Z.outPh)}"></textarea>
  <script>
  const DATA=${JSON.stringify(data, null, 0).replace(/</g, "\\u003c")};
  const ROWS=${JSON.stringify(rows.map(x => ({ wi: x.wi, k: x.k })), null, 0).replace(/</g, "\\u003c")};
  function out(){
    const trs=[...document.querySelectorAll("tr[data-i]")],drop=new Set(),ed={};
    trs.forEach(tr=>{const i=+tr.dataset.i;if(!tr.querySelector("input[type=checkbox]").checked)drop.add(i);
      ed[i]={cred:tr.querySelector(".cred").value,by:tr.querySelector(".by").value.trim()}});
    const D=JSON.parse(JSON.stringify(DATA));
    const ws=D.worlds||[{records:D.records||[]}];
    ws.forEach((w,wi)=>{w.records=(w.records||[]).filter((r,k)=>{
      const i=ROWS.findIndex(x=>x.wi===wi&&x.k===k);if(i<0)return true;if(drop.has(i))return false;
      const e=ed[i];if(e.cred)r.cred=e.cred;else delete r.cred;if(e.by)r.by=e.by;else delete r.by;delete r.pending;return true})});
    if(!D.worlds)D.records=ws[0].records;
    document.getElementById("o").value=JSON.stringify(D,null,1);
  }
  </script></html>`;
  }
  return { page };
}
export const { lint, report, textOf } = TimelineLint;
export const review = _timelineReview().page;
export default { lint: TimelineLint.lint, report: TimelineLint.report, textOf: TimelineLint.textOf, review: _timelineReview().page };
