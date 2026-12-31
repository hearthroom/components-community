// community/same-name-characters: load the right lorebook entry when several characters share a name. MIT License.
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
function addRel(M, r, world) {
  if (typeof r === "string") { const p = parseRel(r); if (!p) return null; r = Object.assign(p, world != null ? { world } : null); }
  if (!r || !r.a || !r.b || !r.rel) return null;
  const A = M.put(M.who(r.world, String(r.a))), B = M.put(M.who(r.world, String(r.b)));
  if (!A || !B) return null;
  const old = M.rels.find(x => same(x.A, A) && same(x.B, B) && x.rel === r.rel);
  if (old) { if (r.call && !old.call) old.call = r.call; return old; }
  const n = Object.assign({}, r, { A, B });
  M.rels.push(n);
  return n;
}
export { create, resolve, same, explain, lostOf, note, attach, strip, groups, peopleOf, bind, fired, plainName, parseRel, addRel };
