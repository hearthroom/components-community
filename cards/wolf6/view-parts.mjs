// The pieces every screen of the match is built from, as HTML strings. Nothing here reads the
// match: a screen is given a model (view.mjs) of what the reader has reached.
import { roleWords, seatRefs, quotesIn, paragraphsOf, sentencesOf, mentions } from './talk.mjs';
import { boardOf, isWolf, GODS } from './rules.mjs';

export const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const ICONS = {
  back: 'M15 5l-7 7 7 7', stop: 'M7 7h10v10H7z', snd: 'M4 10v4h4l5 4V6L8 10zM16.5 9a4 4 0 010 6M19 6.5a8 8 0 010 11', mute: 'M4 10v4h4l5 4V6L8 10zM17 10l4 4M21 10l-4 4',
  menu: 'M4 7h16M4 12h16M4 17h16', x: 'M6 6l12 12M18 6L6 18', star: 'M12 3l2.7 5.8 6.3.8-4.6 4.3 1.2 6.2L12 17l-5.6 3.1 1.2-6.2L3 9.6l6.3-.8z', go: 'M9 5l7 7-7 7',
  src: 'M9 7H5v5h4zm0 5c0 3-1.500 4.500-4 5M19 7h-4v5h4zm0 5c0 3-1.500 4.500-4 5', list: 'M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01',
  me: 'M12 12a4 4 0 100-8 4 4 0 000 8zM4 21c0-4 3.500-6.500 8-6.500s8 2.500 8 6.500', adv: 'M12 3a6 6 0 00-3.500 10.900V17h7v-3.100A6 6 0 0012 3zM10 21h4',
  save: 'M5 4h11l3 3v13H5zM8 4v5h7V4M8 20v-6h8v6', edit: 'M4 20h4L19 9l-4-4L4 16z', full: 'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5', unfull: 'M9 4v5H4M20 9h-5V4M15 20v-5h5M4 15h5v5',
  table: 'M4 5h16v14H4zM4 10h16M10 5v14M15 5v14', eye: 'M2 12s4-6.500 10-6.500S22 12 22 12s-4 6.500-10 6.500S2 12 2 12zM12 15a3 3 0 100-6 3 3 0 000 6z', plus: 'M12 5v14M5 12h14', down: 'M6 9l6 7 6-7', ff: 'M4 6l7 6-7 6zM12 6l7 6-7 6z',
};
export const ic = (k) => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="${ICONS[k]}"/></svg>`;
export const MARKS = { g: 'good', s: 'unsure', w: 'wolf', k: 'special' };
const ROLE_ORDER = ['wolf', 'wolfking', 'whitewolf', 'seer', 'witch', 'hunter', 'guard', 'villager'];
export const boardList = (n, level) => { const b = boardOf(n, level); return ROLE_ORDER.filter((r) => b[r]).map((r) => [r, b[r]]); };
export const isGod = (r) => GODS.includes(r);

/** The shared pieces, bound to one paint's model. */
export function parts(m) {
  const { w } = m;
  const h = (k, v) => esc(w(k, v));
  const no = (n) => w('common.seatNo', { n });
  const name = (n) => (n === m.me ? w('common.you') : m.person(n).name);
  const list = (ns, f = no) => ns.map(f).join(w('common.listSep'));
  const img = (n) => m.person(n).img;
  // Role words of the page's own sentences carry the role's colour; *stars* mark the words in bold.
  // tap: in what a seat said, where a role word opens its explanation.
  const tint = (text, tap) => {
    let out = '', at = 0;
    for (const r of roleWords(text, m.lang)) { out += esc(text.slice(at, r.at)) + (tap ? roleWord(r.role, r.text) : `<span class="rw rc-${r.role}">${esc(r.text)}</span>`); at = r.at + r.text.length; }
    return out + esc(text.slice(at));
  };
  const em = (text) => tint(text).replace(/\*([^*]+)\*/g, '<b>$1</b>');
  const roleWord = (r, text) => `<button class="rw gw rc-${r}" data-a="guide" data-k="${r}">${esc(text)}</button>`;
  const roleName = (r) => w('role.name.' + r);
  const role = (r) => `<b class="rw rc-${r}">${esc(roleName(r))}</b>`;
  // A sentence with a role in it: the name is written in the role's colour.
  const withRole = (k, r, v = {}) => esc(w(k, { ...v, role: '\u0001' })).replace('\u0001', role(r));

  const mark = (n) => (m.notes.marks[n] ? `<span class="m ${m.notes.marks[n]}">${h(`mark.${MARKS[m.notes.marks[n]]}.short`)}</span>` : '');
  // What this seat is sure of about another: a packmate, a check, a role shown to the table.
  const known = (n) => {
    const k = m.known[n];
    if (!k || n === m.me) return null;
    if (m.peek || k.from === 'end') return { short: w('role.short.' + k.role), text: roleName(k.role), role: k.role };
    if (k.from === 'pack') return { short: w('known.packmate.short'), text: w('known.packmate'), role: null };
    if (k.from === 'check') return { short: w(`known.${k.side}.short`), text: w(`known.${k.side}`), role: null, good: k.side === 'good' };
    return null;
  };
  const kc = (n) => (known(n)?.role ? ' rk rc-' + known(n).role : '');
  const badge = (n) => { const k = known(n); return k ? `<span class="m p${k.good ? ' pg' : ''}${kc(n)}">${esc(k.short)}</span>` : ''; };
  const face = (n, i = 0) => `<span class="face${m.dead(n) ? ' gray' : ''}" style="background-image:${img(n)};--k:${i}"><em>${n}</em></span>`;
  const faces = (ns) => `<div class="faces">${ns.map(face).join('')}</div>`;

  const phase = (r) => w({ campaign: 'phase.campaign', sheriffpk: 'phase.pk', pk: 'phase.pk', last: 'phase.last' }[r.ph] ?? 'phase.day');
  const when = (r) => w('record.dayPhase', { day: r.d, phase: phase(r) });
  const votePhase = (v) => w({ sheriff: 'phase.sheriffVote', sheriffpk: 'phase.revote', pk: 'phase.revote' }[v.ph] ?? 'phase.exileVote');

  // ---- what a seat says it is
  const claimRow = (n) => m.rows.filter((r) => r.s === n && r.claim).at(-1);
  const claim = (n) => claimRow(n)?.claim.role ?? null;
  const claimText = (n) => (claim(n) ? w('tag.claims', { role: roleName(claim(n)) }) : '');
  const claimBtn = (n) => { const r = claimRow(n); return r ? `<button class="lk rw rc-${r.claim.role}" data-a="src" data-i="${r.i}" data-q="${esc(r.claim.quote)}">${esc(claimText(n))}</button>` : ''; };
  function tags(r, skip) {
    const out = [];
    if (r.claim) out.push([r.claim.role === 'whitewolf' ? w('tag.claimsAndExploded') : w('tag.claims', { role: roleName(r.claim.role) }), ` rw rc-${r.claim.role}`]);
    if (r.check?.result === 'good') out.push([w('tag.clears', { seat: no(r.check.n) }), '']);
    if (r.sus && r.sus !== skip) out.push([r.sus === m.me ? w('tag.suspectsYou') : w('tag.suspects', { seat: no(r.sus) }), ' h']);
    if (r.same) out.push([w('tag.sameAsYesterday'), '']);
    return out.map(([t, c]) => `<span class="tag${c}">${esc(t)}</span>`).join('');
  }

  // ---- a speech: seat numbers open that seat and carry the reader's own mark, somebody's quoted
  // words lead back to where they were said, and every sentence can be underlined
  const refClass = (n) => 'ref' + (m.showMarks && m.notes.marks[n] ? ' r-' + m.notes.marks[n] : '');
  const refInner = (n, t) => esc(t) + (m.showMarks ? mark(n) : '');
  function plain(text) {
    const spots = [...seatRefs(text, m.n).map((x) => ({ ...x, seat: true })), ...roleWords(text, m.lang)].sort((a, b) => a.at - b.at);
    let out = '', at = 0;
    for (const x of spots) {
      if (x.at < at) continue;
      out += esc(text.slice(at, x.at));
      at = x.at + x.text.length;
      if (!x.seat) { out += roleWord(x.role, x.text); continue; }
      const b = `<button class="${refClass(x.n)}" data-a="seat" data-n="${x.n}" data-t0="${esc(x.text)}">${refInner(x.n, x.text)}</button>`;
      // Punctuation stays on the line of the number it follows.
      const p = text.slice(at).match(/^[，。、；：？！」』,.;:?!)）]+/)?.[0] ?? '';
      at += p.length;
      out += p ? `<span class="nb">${b}${esc(p)}</span>` : b;
    }
    return out + esc(text.slice(at));
  }
  function rich(text, row) {
    let out = '', at = 0;
    for (const q of quotesIn(text)) {
      const from = m.rows.find((r) => r.i < row.i && r.s !== row.s && r.x.includes(q.text));
      if (!from) continue;
      out += plain(text.slice(at, q.at)) + `<button class="src" data-a="src" data-i="${from.i}" data-q="${esc(q.text)}" aria-label="${h('src.viewAria', { seat: no(from.s), text: q.text })}">${esc(q.whole)}${ic('src')}</button>`;
      at = q.at + q.whole.length;
    }
    return out + plain(text.slice(at));
  }
  const lined = (i, k) => m.notes.lines.some((l) => l.i === i && l.k === k);
  const namesMe = (text) => seatRefs(text, m.n).some((r) => r.n === m.me);
  const span = (r, k, inner, extra = '') => `<span class="s${lined(r.i, k) ? ' hl' : ''}${m.ui.line === `${r.i}:${k}` ? ' sel1' : ''}${extra}" data-a="hl" data-i="${r.i}" data-k="${k}">${inner}</span>`;
  const speech = (r) => paragraphsOf(r.x).map((p) => `<p>${p.map(({ i, text }) => span(r, i, rich(text, r), r.s !== m.me && namesMe(text) ? ' atme' : '')).join('')}</p>`).join('');
  /** The whole speech in a panel, with one quoted part marked. */
  const flat = (r, quote = '') => sentencesOf(r.x).map((s, i) => {
    const at = quote ? s.indexOf(quote.trim()) : -1;
    const q = quote.trim();
    return span(r, i, at >= 0 ? `${esc(s.slice(0, at))}<mark>${esc(q)}</mark>${esc(s.slice(at + q.length))}` : tint(s, true));
  }).join('');

  const about = (n, day) => m.rows.filter((r) => r.x && r.s !== n && (!day || r.d === day)).flatMap((r) => mentions(r.x, n, m.n).map((q) => ({ r, q: q.trim() })));
  const says = (l, max = 99) => (l.length ? `<ul class="says">${l.slice(-max).reverse().map(({ r, q }) => `<li><button data-a="src" data-i="${r.i}" data-q="${esc(q)}">${face(r.s)}<span><span class="sub">${esc(when(r))}</span><br>${esc(q)}</span></button></li>`).join('')}</ul>` : `<p class="sub">${h('says.empty')}</p>`);
  const lastSaid = (n) => { const r = m.rows.filter((x) => x.s === n && x.x).at(-1); return r ? `<div><h2>${h('dawn.lastSaid', { seat: no(n) })}</h2>${says([{ r, q: r.x }])}</div>` : ''; };
  // The reader's underlined sentences. A line whose speech is no longer kept still shows its words.
  const lines = (n) => m.notes.lines.filter((l) => !n || l.s === n);
  const lineList = (l, insert) => `<ul class="says">${l.map((x) => `<li class="${insert ? '' : 'wx'}"><button data-a="${insert ? 'ins' : 'src'}" data-i="${x.i}" data-k="${x.k}" data-q="${esc(x.q)}">${face(x.s)}<span><span class="sub">${esc(when(x))}</span><br><span class="hl">${esc(x.q)}</span></span></button>${insert ? '' : `<button class="x" data-a="hl" data-off="1" data-i="${x.i}" data-k="${x.k}" aria-label="${h('hl.removeAria')}">${ic('x')}</button>`}</li>`).join('')}</ul>`;

  const tally = () => m.press.map(([n, by]) => `<div class="tally sm">${face(n)}<div><b>${h('tally.row', { seat: no(n), n: by.length })}</b>${faces(by)}</div></div>`).join('') || `<p class="sub">${h('tally.empty')}</p>`;
  const marksUI = (n) => `<div class="marks" role="group" aria-label="${h('seat.judgeAria', { seat: no(n) })}">${Object.entries(MARKS).map(([k, key]) => `<button class="mk" data-a="mark" data-n="${n}" data-k="${k}" aria-pressed="${m.notes.marks[n] === k}"><span class="m ${k}">${h(`mark.${key}.short`)}</span>${h('mark.' + key)}</button>`).join('')}</div>`;

  // ---- frames
  const hero = (art, title, body = '', side = '') => `<div class="hero${art.startsWith('role-') ? ' card' : ''}" style="background-image:${m.art(art)};--b:${m.art(art)};--n:${m.art('bg-night')}"><div><h1>${title}</h1>${body}</div>${side}</div>`;
  const band = (n, foe, sub, { cls = '', cap = '' } = {}) => {
    const t = foe && foe !== n ? foe : 0;
    return `<div class="band"><div class="who ${cls}" style="--c:${m.person(n).color}"><div class="pic" style="background-image:${img(n)}"></div>${cap ? `<span class="cap1">${esc(cap)}</span>` : ''}<div class="t"><div class="num">${esc(no(n))}<small>${esc(name(n))}</small></div><div class="tags">${sub}</div></div></div>${t ? `<button class="vs" data-a="seat" data-n="${t}" aria-label="${h('read.seeRecordAria', { seat: no(t) })}"><i style="background-image:${img(t)}"></i><span>${h('read.suspectsCard', { seat: '\u0001', name: '\u0002' }).replace(/\u0001 ?\u0002/, () => `<em>${esc(no(t))} ${esc(name(t))}</em>`)}</span></button>` : ''}</div>`;
  };
  const scene = (n, sub, cls = '', cap = '') => ({ cls, h: `<div class="art" style="background-image:${img(n)}"></div><div class="cap">${cap ? `<span class="cap2">${esc(cap)}</span>` : ''}<div class="num">${esc(no(n))}<small>${esc(name(n))}</small></div><div class="tags">${sub}</div></div>` });
  // Three dots that move while somebody is being waited for (not while the game is stopped).
  // They stay on the line of the last word.
  // Nobody answers while the match is held: the page then says that instead of who is at work.
  const busy = (said) => { if (m.ui.halt) return esc(m.w(m.ui.halt)); const line = said, text = line.replace(/[。.]$/, ''), at = text.includes(' ') ? text.lastIndexOf(' ') + 1 : text.length - 1; return `${esc(text.slice(0, at))}<span class="nb">${esc(text.slice(at))}<span class="dots" aria-hidden="true"><i></i><i></i><i></i></span></span>`; };
  const place = (art, title, sub) => ({ cls: '', h: `<div class="art" style="background-image:${m.art(art)};background-position:${art.startsWith('bg') ? '78% 0' : '50% 30%'}"></div><div class="cap"><h1>${title}</h1><p>${esc(sub)}</p></div>` });
  const depart = (ns, text, alive) => `<div class="depart ${ns.length < 2 ? 'one' : ''}">${ns.map((n) => `<div class="${alive ? '' : 'gone'}"><i style="background-image:${img(n)}"></i><span>${esc(no(n))} ${esc(name(n))}<small>${esc(text)}</small></span></div>`).join('')}</div>`;
  // What one of a character pack's people says about what everyone has just seen. Not part of the match.
  const said = (l) => (l ? `<div class="said" data-said="${l.n}">${face(l.n)}<div><b>${esc(no(l.n))} ${esc(name(l.n))}</b><p>${esc(l.text)}</p></div></div>` : '');
  const slider = (x, cls = '') => `<div class="hs ${cls}">${x}<button class="hr" data-a="hs" data-k="1" aria-label="${h('common.scrollRight')}" tabindex="-1" hidden>${ic('go')}</button><button class="hr l" data-a="hs" data-k="-1" aria-label="${h('common.scrollLeft')}" tabindex="-1" hidden>${ic('back')}</button></div>`;
  const bullets = (keys) => `<ul class="pts">${keys.map((k) => `<li><span>${em(w(k))}</span></li>`).join('')}</ul>`;
  function roleCards(board) {
    const groups = [['wolf', board.filter(([r]) => isWolf(r))], ['god', board.filter(([r]) => isGod(r))], ['folk', board.filter(([r]) => r === 'villager')]].filter(([, l]) => l.length);
    const title = { wolf: w('mark.wolf'), god: w('mark.special'), folk: roleName('villager') };
    return `<div class="roles">${groups.map(([g, l]) => `<div class="rg" style="--c:${l.length}"><p>${esc(title[g])}${l.length > 1 ? ' ' + l.reduce((a, x) => a + x[1], 0) : ''}</p><ul>${l.map(([r, c]) => `<li class="rc-${r}"><button data-a="guide" data-k="${r}" aria-label="${h('role.guideAria', { role: roleName(r), n: c })}"><i style="background-image:${m.art('role-' + r)}"></i><b class="rw">${esc(roleName(r))}</b><span>×${c}</span></button></li>`).join('')}</ul></div>`).join('')}</div>`;
  }

  return { h, no, name, list, tint, em, role, roleName, withRole, mark, known, kc, badge, face, faces, phase, when, votePhase, claimRow, claim, claimText, claimBtn, tags,
    refClass, refInner, speech, flat, about, says, lastSaid, lines, lineList, tally, marksUI, busy, hero, band, scene, place, depart, said, slider, bullets, roleCards, namesMe, mentionsOf: (r) => mentions(r.x, m.me, m.n) };
}
