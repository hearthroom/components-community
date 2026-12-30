// Every screen of the match as HTML strings: screenOf(model) for the page itself, and the header,
// the seat bar, the panels and the status bar around it. A button names what it does in data-a;
// app.mjs acts on it. Nothing here decides anything about the match.
import { SLOW_S } from './waiting.mjs';
import { parts, esc, ic, MARKS, boardList, isGod } from './view-parts.mjs';
import { SIZES, levelsFor, isWolf, LIMITS, PERSONAS } from './rules.mjs';
import { sentencesOf } from './talk.mjs';
import { saveTime, readSaveName, LOBBY } from './save-name.mjs';
import { faceOf, LOOKS } from './model.mjs';
import { MIX, smallArt } from './packs.mjs';
import { peopleOf, pickedNow } from './own-cast.mjs';

const cap = (s) => s[0].toUpperCase() + s.slice(1);
const btn = (a, text, { cls = '', on = true, data = '' } = {}) => `<button class="btn ${cls}" data-a="${a}" ${data} ${on ? '' : 'disabled'}>${esc(text)}</button>`;

// ---- choosing a seat, shared by the night, the votes and the shots
// o: title, sub, note, only (seats on offer), not (seat → why it cannot be picked), ok (text key), okData,
//    skip (text key), hot (red button), lines (the reader's underlined lines help here), pack, say
function pick(m, P, o) {
  const { h, w, no, name } = { ...P, w: m.w };
  const n = m.ui.sel ?? null, l = o.only ?? m.all;
  const cols = l.length <= 4 ? 2 : m.n === 6 || (m.lang === 'en' && !m.layout.side) ? 3 : 4;
  const style = `--gc:${cols};--gr:${Math.ceil(l.length / cols)};--gd:${l.length <= 4 ? l.length : m.n === 6 ? 3 : 4};--gdr:${l.length <= 4 ? 1 : l.length <= 8 ? 2 : 3}`;
  const whyNot = (k) => (m.dead(k) ? w('pick.out') : o.not?.(k) ?? '');
  const grid = `<div class="grid" style="${style}" role="group" aria-label="${h('pick.gridLabel')}">${l.map((k) => {
    const b = whyNot(k), by = m.pressOn(k), kn = P.known(k);
    return `<button class="cand" data-a="sel" data-n="${k}" aria-pressed="${n === k}" data-on="${h('pick.selectedBadge')}" ${b ? 'disabled' : ''}><span class="f" style="background-image:${m.person(k).img}"></span>${b ? `<span class="no">${esc(b)}</span>` : mate(m, k) ? `<span class="m tm">${h('pick.packmate')}</span>` : P.mark(k)}<span class="b"><b>${k} ${esc(name(k))}</b>${P.claim(k) ? `<span class="rw rc-${P.claim(k)}">${esc(P.claimText(k))}</span>` : ''}${kn && m.role === 'seer' ? `<span>${esc(kn.text)}</span>` : ''}${by && !b ? `<i class="p">${h('common.suspected', { n: by.length })}</i>` : ''}</span></button>`;
  }).join('')}</div>`;
  const by = n ? m.pressOn(n) : null;
  const mine = o.lines ? P.lines(n || 0).filter((x) => n || !o.only || o.only.includes(x.s)) : [];
  const linesTitle = n ? h('seat.yourLines', { seat: no(n) }) : h('seat.yourLinesAll');
  const about = [P.claim(n) ? P.claimText(n) : '', by ? w('common.suspected', { n: by.length }) : m.night ? '' : w('pick.nobodyToday')].filter(Boolean).join(w('common.listSep'));
  const under = o.say ? `<div class="sayw"><input class="inp" id="wf-packsay" maxlength="${LIMITS.say}" aria-label="${h('pack.sayLabel')}" placeholder="${h('pack.sayPlaceholder')}" value="${esc(m.ui.packSay ?? '')}">${o.signalled ? '' : `<div class="row">${['lead', 'lowkey'].map((k) => `<button class="btn" data-a="signal" data-k="${k}" aria-pressed="${m.ui.signal === k}">${h(k === 'lead' ? 'pack.signalLead' : 'pack.signalQuiet')}</button>`).join('')}</div>`}</div>`
    : n ? `<div class="sel"><div><b>${esc(no(n))} ${esc(name(n))}</b><br>${esc(about)}</div><button class="btn" data-a="seat" data-n="${n}">${h('pick.viewRecord')}</button></div>` : `<div class="sel">${h('pick.hint')}</div>`;
  const sc = o.lines ? { cls: 'pk', h: `<div class="pkc"><p>${h(n ? 'pick.youPicked' : 'pick.noneYet')}</p>${n ? `<div class="num">${esc(no(n))}<small>${esc(name(n))}</small></div>${P.claim(n) ? `<div class="tags"><span class="tag rw rc-${P.claim(n)}">${esc(P.claimText(n))}</span></div>` : ''}` : ''}<h2>${linesTitle}</h2>${mine.length ? mine.map((x) => `<button class="qt" data-a="src" data-i="${x.i}" data-q="${esc(x.q)}"><small>${n ? '' : esc(no(x.s) + w('common.listSep'))}${esc(P.when(x))}</small><span class="hl">${esc(x.q)}</span></button>`).join('') : `<p class="sub">${h('pick.noHlYet')}</p>`}${n ? `<h2>${h('pick.whoSuspects', { seat: no(n) })}</h2>${by ? P.faces(by) : `<p class="sub">${h('pick.nobodyToday')}</p>`}` : ''}</div>` }
    : n ? P.scene(n, `<span class="tag">${h('pick.tag')}</span>${P.claim(n) ? `<span class="tag rw rc-${P.claim(n)}">${esc(P.claimText(n))}</span>` : ''}${by ? `<span class="tag h">${h('common.suspected', { n: by.length })}</span>` : ''}`)
      : P.place(m.night ? 'bg-night' : 'bg-day', P.tint(o.title), w('pick.noneYet'));
  return {
    pick: 1, pack: Boolean(o.pack), k: o.pack ? '200px' : o.note ? '34px' : '0px', u: o.pack ? 346 : o.lines ? 298 : o.note ? 276 : 246, sc,
    h: `<div class="prompt"><h1>${P.tint(o.title)}</h1><span class="sub">${P.tint(o.sub ?? '')}</span></div>${o.note ? `<p class="note">${esc(o.note)}</p>` : ''}${o.pack?.length ? `<div class="pack">${o.pack.map((x) => `<div><b>${h('pack.picked', { seat: no(x.n), target: no(x.to) })}</b><span>${esc(x.say)}</span></div>`).join('')}</div>` : ''}${grid}${under}${o.lines ? `<div class="myhl">${mine.length ? `<h2>${linesTitle}</h2>${P.lineList(mine)}` : n ? '' : `<p class="sub">${h('pick.hlHint')}</p>`}</div>` : ''}`,
    act: `${o.skip ? btn('skip', w(o.skip)) : ''}${btn('ok', n ? w(o.ok, { seat: no(n) }) : w('pick.chooseFirst'), { cls: o.hot && n ? 'danger' : 'go', on: Boolean(n) })}`,
  };
}

// A wolf's own pack may be voted for, so it is marked, not barred.
const mate = (m, k) => m.known[k]?.from === 'pack';
const self = (m, k) => (k === m.me ? m.w('pick.self') : '');
const NIGHT = {
  wolves(m, P) {
    const t = m.tonight, { h, no, name } = P, w = m.w;
    if (t.attack && !t.turn) {
      const picks = t.picks, same = picks.every((x) => x.to === t.attack);
      return { sc: P.place('role-wolf', h('pack.decidedTitle'), w('pack.decidedSub')), nx: 'ok', ack: 1,
        h: P.hero('role-wolf', h('pack.chose', { seat: no(t.attack) }), same && picks.length === 4 ? `<p>${h('pack.allChose', { seat: no(t.attack) })}</p>` : `<p>${h('pack.decidedSub')}</p>`)
          + `<div class="wrap">${picks.map((x) => `<div class="row nw">${P.face(x.n)}<span style="flex:1"><b>${esc(no(x.n))} ${esc(name(x.n))}</b></span><span>${h('pack.choseShort')}</span>${P.face(x.to)}<b>${esc(no(x.to))}</b></div>`).join('')}</div>` };
    }
    if (!t.turn) return null;
    const mates = t.mates, second = t.round > 1;
    return pick(m, P, { title: w(second ? 'pack.title2' : 'pack.title'), sub: mates.length ? w('pack.round', { n: Math.max(1, t.round) }) : '',
      note: mates.length ? w(second ? 'pack.noteRound2' : m.ui.party ? 'party.packNote' : 'pack.note') : '', pack: mates.length ? t.picks.filter((x) => x.n !== m.me) : null, ok: 'pack.pickButton', say: mates.length > 0, signalled: t.signalled,
      not: (k) => (mates.includes(k) ? w('pick.packmate') : self(m, k)) });
  },
  seer(m, P) {
    const t = m.tonight, { h, no } = P, w = m.w, c = t.checked;
    if (!c) return t.turn ? pick(m, P, { title: w('seer.title'), sub: w('seer.note'), ok: 'seer.confirm', not: (k) => self(m, k) }) : null;
    const tag = `<span class="tag h">${h(c.wolf ? 'seer.resultTag' : 'seer.resultTagGood')}</span>`;
    return { pick: 1, ack: 1, u: 246, k: '0px', sc: P.scene(c.n, tag),
      h: P.band(c.n, 0, tag) + `<div class="wrap"><h1>${h(c.wolf ? 'seer.resultWolf' : 'seer.resultGood', { seat: no(c.n) })}</h1><p>${h('seer.private')}</p>${P.lastSaid(c.n)}<div class="fld"><h2>${h('seer.markPrompt', { seat: no(c.n) })}</h2>${P.marksUI(c.n)}</div></div>`,
      act: btn('ack', w('common.done'), { cls: 'go' }) };
  },
  guard(m, P) {
    const t = m.tonight, w = m.w, { no } = P;
    return t.turn ? pick(m, P, { title: w('guard.title'), sub: w('guard.note'), note: t.last ? w('guard.lastNight', { seat: no(t.last) }) : '', skip: 'guard.skip', ok: 'guard.confirm',
      not: (k) => (k === t.last ? w('pick.guardedLast') : '') }) : null;
  },
  witch(m, P) {
    const t = m.tonight, w = m.w, { h, no } = P, x = t.witch;
    if (!t.turn) return null;
    const use = m.ui.potion ?? (x.save ? 'save' : 'none');
    const v = x.victim, opts = [x.save ? ['save', w('witch.save', { seat: no(v) })] : null, x.poison ? ['poison', w('witch.poison')] : null, ['none', w('witch.none')]].filter(Boolean);
    const seg = `<div style="padding:0 10px 8px"><div class="seg">${opts.map(([k, text]) => `<button data-a="potion" data-k="${k}" aria-pressed="${use === k}">${esc(text)}</button>`).join('')}</div></div>`;
    const tag = `<span class="tag h">${h('witch.attacked')}</span>`;
    const head = `${v ? P.band(v, 0, tag) : ''}<div class="prompt"><h1>${P.tint(w('witch.title'))}</h1><span class="sub">${h('witch.limit')}</span></div>${seg}`;
    if (use === 'poison') {
      const o = pick(m, P, { title: w('witch.title'), sub: '', ok: 'witch.confirmPoison', hot: 1, not: (k) => self(m, k) });
      return { ...o, u: 356, k: '70px', h: head + o.h.slice(o.h.indexOf('<div class="grid"')) };
    }
    return { pick: 1, u: 356, k: '70px', sc: v ? P.scene(v, tag) : P.place('role-witch', P.tint(w('witch.title')), w('witch.limit')),
      h: `${head}<div class="wrap">${use === 'save' ? `<p>${h('witch.saveNote')}</p>` : x.save && x.poison ? `<p>${h('witch.keepNote')}</p>` : ''}${v ? P.lastSaid(v) : ''}</div>`,
      act: btn('ok', use === 'save' ? w('witch.confirmSave', { seat: no(v) }) : w('witch.confirmNone'), { cls: 'go' }) };
  },
};

// The cast the player picks, as the setup page and its list show it. seats: how many sit with the player.
function ownCast(m) {
  const w = m.w, { packs = [], setup } = m.ui, people = peopleOf(packs, PERSONAS), now = pickedNow(people, setup), seats = setup.players - 1, n = now.picks.length;
  const face = (p) => (p.person ? faceOf(smallArt(p.person, p.small), m.lang) : { name: w('cast.name.' + LOOKS[p.id][0]), img: m.art('char-' + LOOKS[p.id][0]) });
  const over = n > seats, count = w(over ? 'setup.castOver' : 'setup.castCount', { n, seats });
  // The list has no line of its own saying who the player is, and that person is not one of the count.
  return { ...now, people, seats, face, over, count, listCount: over || !now.mine ? count : w('setup.castCountYou', { n, seats, name: face(now.mine).name }) };
}
function ownField(m, P) {
  const { h } = P, w = m.w, c = ownCast(m), left = c.seats - c.picks.length;
  const cell = (p, cls = '') => `<i class="${cls}" style="background-image:${c.face(p).img}"></i>`;
  const faces = [c.mine ? cell(c.mine, 'me') : '<i class="q me">?</i>', ...c.picks.slice(0, c.over ? c.seats - 1 : c.seats).map((p) => cell(p)), ...(c.over ? [`<i class="q">+${1 - left}</i>`] : Array(left).fill('<i class="q">?</i>'))];
  const rest = c.over || !left ? '' : w(c.picks.length || c.mine ? 'setup.castFill' : 'setup.castAll');
  return `<div class="cast own" style="--n:${c.seats + 1}" aria-hidden="true">${faces.join('')}</div><button class="btn sb" data-a="castpick">${h('setup.castChoose')} <span>${esc(c.mine ? w('setup.castYou', { name: c.face(c.mine).name }) : w('setup.castYouRandom'))}</span></button><p class="sub">${esc(c.count)}${rest ? `<br>${esc(rest)}` : ''}</p>`;
}

// Whose cast plays: shown only while there is a character pack, on or to be turned on (u.more: the
// author has DLC on the platform). The strip shows the whole cast picked.
function castField(m, P) {
  const { h } = P, { packs = [], pack = null, mix = false, more = false } = m.ui, now = mix ? MIX : pack?.id ?? '';
  if (!packs.length && !more) return '';
  const one = (k, name) => `<button class="btn ${now === k ? 'on' : ''}" data-a="cast" data-k="${k}" aria-pressed="${now === k}">${esc(name)}</button>`;
  const faces = pack ? pack.people.map((p) => faceOf(smallArt(p, pack.small), m.lang).img) : Object.values(LOOKS).map(([key]) => m.art('char-' + key));
  return `<div class="fld"><div class="capbar"><div class="capw"><b>${h('setup.cast')}</b>${packs.length > 1 ? `<span class="sub">${h('setup.castWorks', { n: packs.length })}</span>` : ''}</div>${more ? `<button data-a="more">${h('setup.castMore')}${ic('go')}</button>` : ''}</div>${P.slider(`<div class="chips" data-row="cast">${one('', m.w('setup.castOwn'))}${packs.length ? one(MIX, m.w('setup.castPick')) : ''}${packs.map((p) => one(p.id, p.work[m.lang] ?? p.work['zh-Hant'])).join('')}</div>`, 'works')}${mix ? ownField(m, P) : `<div class="cast" aria-hidden="true">${faces.map((x) => `<i style="background-image:${x}"></i>`).join('')}</div>${pack ? `<p class="sub">${esc(pack.name[m.lang] ?? pack.name['zh-Hant'])}</p>` : ''}`}</div>`;
}

// What the night is at, in the words of the page and of the narrow places. It reads the page's own
// clock and nothing of what the rules are doing.
export function nightNow(m) {
  const x = m.page.night ?? {};
  if (x.step) return { title: 'night.step.' + x.step, short: 'night.short.' + x.step };
  return { title: x.wait ? 'night.' + x.wait : 'night.inProgress', short: x.wait ? 'night.short.' + x.wait : 'night.inProgressShort' };
}

/** How each side wins on this board. */
function winsOf(w, n, level) {
  const b = boardList(n, level), sum = (f) => b.reduce((a, [r, c]) => a + (f(r) ? c : 0), 0);
  return { good: w('role.condWolvesOut', { n: sum(isWolf) }), bad: n >= 9 ? w('role.condSidesOut', { villagers: sum((r) => r === 'villager'), specials: sum(isGod) }) : w('role.condParity') };
}
const advice = (P, w, r) => `<p class="adv1"><b>${P.h('role.adviceTitle')}</b>${P.tint(w('role.advice.' + r))}</p>`;
/** What a role is, for a player who has never met it: public rules only, nothing of this match. */
export function guideOf(m, r) {
  const P = parts(m), { h } = P, w = m.w, [n, level] = m.page.v === 'setup' ? [m.ui.setup.players, m.ui.setup.level] : [m.n, m.level];
  const camp = w(isWolf(r) ? 'role.campWolf' : 'role.campGood'), { good, bad } = winsOf(w, n, level), can = w('role.ability.' + r);
  return `<div class="gh"><img src="${m.artUrl('role-' + r)}" alt=""><div><b class="gn">${P.role(r)}</b><span class="sub">${esc(camp)}</span></div><button class="x" data-a="guideOff" aria-label="${h('common.close')}">${ic('x')}</button></div>
<p>${P.tint(can.startsWith(camp) ? can.slice(camp.length).replace(/^[。. ]+/, '') : can)}</p><p class="adv1"><b>${h('role.howToWin')}</b>${esc(isWolf(r) ? bad : good)}</p>${advice(P, w, r)}${boardList(n, level).some(([x]) => x === r) ? '' : `<p class="sub">${h('role.notInGame')}</p>`}`;
}

const V = {
  setup(m, P) {
    const { h } = P, w = m.w, { players, level, prefer, advisor } = m.ui.setup;
    const board = boardList(players, level), lv = levelsFor(players);
    const roles = ['random', ...board.map(([r]) => r)];
    return { wide: 1, h: P.hero('bg-day', h('setup.title'), `<p>${h('setup.subtitle', { n: players - 1 })}</p>`, m.ui.rooms ? `<button class="btn friends" data-a="friends">${ic('me')}${h('party.play')}</button>` : '')
      + `<div class="wrap">${m.ui.unlinked ? `<p class="cue">${h('setup.unlinked')}</p>` : m.ui.updated ? `<p class="cue">${h('setup.updated')}</p>` : ''}${m.ui.packsMoved ? `<p class="cue tell">${h('setup.packsMoved')}</p>` : ''}${(m.ui.badPacks ?? []).map((k) => `<p class="cue">${h(k)}</p>`).join('')}${castField(m, P)}<div class="two"><div class="fld"><b>${h('setup.players')}</b><div class="seg">${SIZES.map((n) => `<button data-a="players" data-n="${n}" aria-pressed="${players === n}">${n}</button>`).join('')}</div></div>
<div class="fld"><b>${h('setup.level')}</b><div class="seg">${lv.map((l) => `<button data-a="level" data-k="${l}" aria-pressed="${level === l}">${h('setup.level' + cap(l))}</button>`).join('')}</div></div></div>
<div class="fld"><b>${h('setup.roles')}<span class="sub gt">${h('role.guideTip')}</span></b>${P.roleCards(board)}<p class="sub">${h(players >= 9 ? 'setup.ruleSheriff' : 'setup.ruleNoSheriff')}</p></div>
<div class="two"><div class="fld"><b>${h('setup.preferRole')}</b><div class="row">${roles.map((r) => `<button class="btn ${prefer === r ? 'on' : r === 'random' ? '' : 'rw rc-' + r}" data-a="prefer" data-k="${r}" aria-pressed="${prefer === r}">${r === 'random' ? h('setup.random') : esc(P.roleName(r))}</button>`).join('')}</div></div>
<div class="fld"><b>${h('setup.ai')}</b><button class="btn sb" data-a="models">${h(m.ui.ownModels ? 'setup.modelPerSeat' : 'setup.modelFollowAll')} <span>${h('setup.perSeat')}</span></button><button class="btn sb" data-a="advisor0" aria-pressed="${advisor}">${h('setup.advisorToggle')} <span>${h(advisor ? 'common.on' : 'common.off')}</span></button><p class="sub">${h('setup.advisorNote')}</p></div></div></div>`,
      act: btn('saves', w('setup.loadSave')) + btn('deal', w(m.ui.starting ? 'setup.saving' : 'setup.deal'), { cls: 'go', on: !m.ui.starting && !m.ui.unlinked }) };
  },
  role(m, P) {
    const { h, no } = P, w = m.w, r = m.role, { good, bad } = winsOf(w, m.n, m.level);
    const mates = m.all.filter((k) => m.known[k]?.from === 'pack');
    const seatLine = m.ui.party ? `<p class="seatcall">${h('role.partySeat', { seat: no(m.me) })}</p>` : `<p class="sub">${h('role.youSit', { seat: no(m.me) })}</p>`;
    return { wide: 1, h: `<div class="wrap"><div class="rolecard"><img src="${m.artUrl('role-' + r)}" alt=""><div>${seatLine}<h1>${P.withRole('role.youAre', r)}</h1><p style="margin-top:6px">${P.tint(w('role.ability.' + r))}</p>${advice(P, w, r)}${mates.length ? `<p style="margin-top:8px"><b>${h('role.teammates')}</b></p><div class="mates">${mates.map((k) => `<span>${P.face(k)}<b>${esc(m.person(k).name)}</b></span>`).join('')}</div>${mates.filter((k) => m.known[k].role !== 'wolf').map((k) => `<p class="sub">${P.withRole('role.seatIsRole', m.known[k].role, { seat: no(k) })}</p>`).join('')}` : ''}</div></div>
<div class="fld"><b>${h('role.howToWin')}</b><ul class="wl"><li><b>${h('role.win')}</b><span>${P.em(m.wolfTeam ? bad : good)}</span></li><li><b>${h('role.lose')}</b><span>${P.em(m.wolfTeam ? good : bad)}</span></li></ul></div>
<div class="fld"><b>${h('role.tablemates')}</b><div class="two">${m.all.map((k) => `<div class="row nw" style="margin-bottom:8px">${P.face(k)}<div><b>${k === m.me ? h('role.youTag', { name: m.person(k).name }) : esc(m.person(k).name)}</b><br><span class="sub">${esc(m.person(k).style)}</span></div></div>`).join('')}</div></div></div>`,
    act: btn('enter', w('role.enterNight'), { cls: 'go' }) };
  },
  night(m, P) {
    const own = m.tonight.step && NIGHT[m.tonight.step]?.(m, P);
    if (own) return own;
    const { h } = P, w = m.w;
    const said = m.day > 1 ? m.rows.filter((r) => r.d === m.day - 1 && r.x && r.s !== m.me).slice(-3) : [];
    const x = m.page.night, now = nightNow(m), text = w(x.wait === 'over' ? 'night.overSub' : x.slow && !m.ui.halt ? 'night.slow' : 'night.noResultsYet');
    const title = ['over', 'turn'].includes(x.wait) ? h(now.title) : P.busy(w(now.title)), art = x.step ? 'role-' + (x.step === 'wolves' ? 'wolf' : x.step) : 'bg-night';
    // The board's own order: which part is playing is told by the page's clock alone.
    const order = x.order ? `<ol class="nord" aria-label="${h('night.order')}">${x.order.map((r, i) => `<li class="rc-${r === 'wolves' ? 'wolf' : r}${i < x.at ? ' did' : i > x.at ? '' : x.step ? ' on' : ' nxt'}"${i === x.at && x.step ? ' aria-current="step"' : ''}><b class="rw">${esc(P.roleName(r === 'wolves' ? 'wolf' : r))}</b></li>`).join('')}</ol>` : '';
    return { now: w(m.ui.halt || now.title), sc: P.place(art, title, text), nx: 'night',
      h: P.hero(art, title, `<p>${esc(text)}</p>`) + `<div class="wrap">${order}${m.iAmOut ? watchBody(m, P) : `<p class="sub">${h('night.whileWaiting')}</p>${said.length ? `<div class="fld"><h2>${h('night.yesterdayLast')}</h2>${P.says(said.map((r) => ({ r, q: sentencesOf(r.x).slice(-2).join('') })))}</div>`
        : `<div class="fld"><h2>${h('night.yourRole')}</h2><div class="rolecard"><img src="${m.artUrl('role-' + m.role)}" alt="" style="width:76px"><p>${P.role(m.role)}<br>${P.tint(w('role.ability.' + m.role))}</p></div></div><div class="fld"><h2>${h('setup.roles')}<span class="sub gt">${h('role.guideTip')}</span></h2>${P.roleCards(boardList(m.n, m.level))}</div>`}`}</div>` };
  },
  ask(m, P) {
    const { h, no, name } = P, w = m.w;
    if (m.page.why === 'withdraw') {
      const tag = `<span class="tag">${h('sheriff.running')}</span>`;
      return { nx: 'none', sc: P.scene(m.me, tag), h: P.band(m.me, 0, tag) + `<div class="wrap"><h1>${h('sheriff.stayTitle')}</h1><p>${h('sheriff.stayNote')}</p><div><h2>${h('sheriff.others')}</h2>${m.running.filter((k) => k !== m.me).map((k) => { const r = m.rows.find((x) => x.ph === 'campaign' && x.s === k); return `<div class="row nw" style="padding:6px 0">${P.face(k)}<span style="flex:1"><b>${esc(no(k))} ${esc(name(k))}</b><br><span class="tags">${r ? P.tags(r) : ''}</span></span></div>`; }).join('')}</div></div>`,
        act: btn('run', w('sheriff.withdraw'), { data: 'data-k="0"' }) + btn('run', w('sheriff.stay'), { cls: 'go', data: 'data-k="1"' }) };
    }
    return { nx: 'none', sc: P.place('bg-day', h('sheriff.dawnTitle'), w('sheriff.dawnSub')),
      h: P.hero('bg-day', h('sheriff.askTitle'), `<p>${h('sheriff.simultaneous', { n: m.count.total })}</p>`) + `<div class="wrap"><div><h2>${h('sheriff.powersTitle')}</h2>${P.bullets(['sheriff.power.vote', 'sheriff.power.order', 'sheriff.power.badge'])}</div><div><h2>${h('sheriff.costTitle')}</h2>${P.bullets(['sheriff.cost.speak', 'sheriff.cost.noVote'])}</div><p class="sub">${h('sheriff.laterResult')}</p></div>`,
      act: btn('run', w('sheriff.notRun'), { data: 'data-k="0"' }) + btn('run', w('sheriff.run'), { cls: 'go', data: 'data-k="1"' }) };
  },
  askwait(m, P) {
    const { h } = P, w = m.w, { done, total } = m.count, mine = m.ui.ran;
    const chose = mine === undefined ? '' : `<p>${h(m.page.why === 'withdraw' ? (mine ? 'sheriff.stay' : 'sheriff.withdraw') : mine ? 'sheriff.youRun' : 'sheriff.youPass')}</p>`;
    const who = m.count.now ? `<p>${P.busy(w(m.page.why === 'withdraw' ? 'sheriff.thinkingStay' : 'sheriff.thinking', { seat: P.no(m.count.now) }))}</p>` : '';
    return { nx: 'wait', live: 1, sc: P.place('bg-day', h('sheriff.waitTitle'), w('sheriff.noEarlyReveal')),
      h: P.hero('bg-day', h('sheriff.decidedCount', { done, total }), chose) + `<div class="wrap">${who}<div class="pips" aria-hidden="true">${Array.from({ length: total }, (_, i) => `<i class="${i < done ? 'on' : ''}"></i>`).join('')}</div><p class="sub">${h('sheriff.revealTogether')}</p><div><h2>${h('sheriff.watchForTitle')}</h2>${P.bullets(['sheriff.watchFor.first', 'sheriff.watchFor.noReason'])}</div><div><h2>${h('setup.roles')}<span class="sub gt">${h('role.guideTip')}</span></h2>${P.roleCards(boardList(m.n, m.level))}</div></div>` };
  },
  cands(m, P) {
    const { h, no, name } = P, w = m.w, order = m.speakers;
    return { nx: 'ok', sc: P.place('bg-day', h('top.phaseElection'), w('sheriff.candidatesSub')), h: P.hero('bg-day', h('sheriff.candidates', { n: order.length })) + `<div class="wrap">${order.map((k, i) => `<button class="row" data-a="seat" data-n="${k}" style="text-align:left">${P.face(k)}<span><b>${esc(no(k))} ${esc(name(k))}</b><br><span class="sub">${h('sheriff.speakerNo', { n: i + 1 })}</span></span></button>`).join('')}</div>` };
  },
  withdrawn(m, P) {
    const { h } = P, gone = m.page.e.action.meta.seats;
    return { nx: 'ok', sc: P.place('bg-day', h('top.phaseElection'), P.list(gone)), h: P.depart(gone, m.w('sheriff.withdraw'), true) + `<div class="wrap"><h1>${h('sheriff.candidates', { n: m.running.length })}</h1>${m.running.length ? P.faces(m.running) : ''}</div>` };
  },
  order(m, P) {
    const { h, no } = P, w = m.w, tag = `<span class="tag">${h('sheriff.tag')}</span>`;
    return { nx: 'none', head: w('sheriff.orderPhase'), sc: P.scene(m.me, tag), h: P.band(m.me, 0, tag) + `<div class="wrap"><h1>${h('sheriff.orderTitle')}</h1><p>${h('sheriff.orderNote')}</p>${m.order.map((o) => `<div><h2>${h('sheriff.startFrom', { seat: no(o.from) })}</h2>${P.faces(o.seats)}</div>`).join('')}</div>`,
      act: m.order.map((o) => btn('dir', w('sheriff.startFrom', { seat: no(o.from) }), { cls: 'go', data: `data-k="${o.dir}"` })).join('') };
  },
  dawn(m, P) {
    const { h, no } = P, w = m.w, out = m.page.e.action.meta.out;
    if (!out.length) return { nx: 'ok', sc: P.place('bg-day', h('dawn.peaceTitle'), w('dawn.nobodyOut')),
      h: P.hero('bg-day', h('dawn.nobodyOut')) + `<div class="wrap"><p>${h('dawn.stillIn', { n: m.alive.length })}</p><div><h2>${h('dawn.thinkTitle')}</h2><p>${P.tint(w(boardList(m.n, m.level).some(([r]) => r === 'guard') ? 'dawn.thinkGuard' : 'dawn.thinkWitch'))}</p></div></div>` };
    const me = out.includes(m.me), tag = `<span class="tag h">${h('dawn.outTag')}</span>`;
    return { nx: 'ok', sc: out.length > 1 ? P.place('bg-day', h('sheriff.dawnTitle'), w('dawn.outCount', { n: out.length })) : P.scene(out[0], tag, 'dead'),
      h: P.depart(out, w('dawn.outTag')) + `<div class="wrap"><h1>${h('dawn.outList', { list: P.list(out) })}</h1>${P.said(m.line({ out, here: m.alive }))}${me ? `<div class="fld"><p><b>${h('dawn.youOut')}</b>${h('dawn.youOutNote')}</p><button class="btn go" data-a="watch">${h(m.guess.wolves ? 'watch.guessTitleWolves' : 'watch.guessTitleSpecials', { n: m.guess.full })}</button></div>` : ''}${out.filter((k) => k !== m.me).map(P.lastSaid).join('')}<div><h2>${h('dawn.stillIn', { n: m.alive.length })}</h2><p class="sub">${h(m.page.e.round > 1 ? 'dawn.noLastWords' : 'dawn.lastWordsFirst')}</p></div></div>` };
  },
  event(m, P) {
    const { h, no } = P, w = m.w, e = m.page.e, k = m.page.what;
    const t = e.action.target ? m.num(e.action.target) : 0, by = e.action.meta?.by ?? 0;
    if (k === 'explode') { const me = t === m.me; return { nx: 'ok', sc: P.scene(t, '', 'dead'), h: P.depart([t], w('event.outTag')) + `<div class="wrap"><h1>${h(me ? 'event.youExploded' : 'event.exploded', { seat: no(t) })}</h1><p>${h(me ? 'event.youExplodedNote' : 'event.explodedNote', { seat: no(t) })}</p>${P.said(m.line({ out: [t], here: m.alive }))}</div>` }; }
    if (k === 'shot' || k === 'claw') return { nx: 'ok', sc: P.scene(t, '', 'dead'), h: P.depart([t], w('event.outTag')) + `<div class="wrap"><h1>${h('event.took', { seat: no(by), target: no(t) })}</h1>${m.sheriff === t ? `<p>${h('event.tookSheriffNote', { seat: no(t) })}</p>` : ''}${P.said(m.line({ out: [t], here: m.alive }))}</div>` };
    if (k === 'badge' && t) return { nx: 'ok', sc: P.scene(t, ''), h: P.depart([t], w('event.newSheriff'), true) + `<div class="wrap"><h1>${h('event.badgeGiven', { seat: no(by), target: no(t) })}</h1><p>${h('event.badgeNote', { seat: no(t) })}</p></div>` };
    if (k === 'badge') return { nx: 'ok', sc: P.scene(by, ''), h: P.depart([by], w('badge.tear'), false) + `<div class="wrap"><h1>${h('event.badgeTorn', { seat: no(by) })}</h1><p>${h('result.badgeVoid')}</p></div>` };
    if (k === 'sheriff') return { nx: 'ok', sc: P.scene(t, `<span class="tag">${h('sheriff.tag')}</span>`), h: P.depart([t], w('event.newSheriff'), true) + `<div class="wrap"><h1>${h('result.sheriff', { seat: no(t) })}</h1></div>` };
    return { nx: 'ok', sc: P.place('bg-day', h('top.phaseElection'), ''), h: P.hero('bg-day', h('top.phaseElection')) + `<div class="wrap"><p>${h('result.badgeVoid')}</p></div>` };
  },
  read(m, P) { return { nx: 'read', ...speechPage(m, P, m.row, { next: m.talk.next, chain: chainOf(m, P, m.row) }) }; },
  wait(m, P) {
    const { h, no } = P, w = m.w, n = m.next, halted = Boolean(m.ui.halt);
    const clock = halted ? '' : '<span class="tag" id="wf-wt"></span>';
    const busy = halted ? `<span class="tag">${h(m.ui.halt)}</span>` : `<span class="tag">${P.busy(w(m.page.why === 'last' ? 'wait.lastWords' : 'wait.thinking'))}</span>`;
    // Whose choice it is would tell a role, so the page says only that it goes on.
    const late = halted ? w(m.ui.halt) : w((m.ui.waited ?? 0) >= SLOW_S ? 'wait.slow' : 'wait.stepSub');
    if (!n) return { nx: 'wait', live: 1, sc: P.place('bg-day', halted ? h(m.ui.halt) : P.busy(w('wait.step')), late), h: P.hero('bg-day', halted ? h(m.ui.halt) : P.busy(w('wait.step')), `<p>${esc(late)}</p>`) + `<div class="wrap"><div><h2>${h('wait.soFar')}</h2>${P.tally()}</div></div>` };
    const about = P.about(n, m.day), last = m.rows.filter((r) => r.s === n && r.x).at(-1);
    const vote = m.votes.find((v) => v.ph === 'sheriff')?.ballots.find(([a]) => a === n)?.[1];
    return { nx: 'wait', sc: P.scene(n, busy), h: P.band(n, 0, busy + clock)
      + `<div class="wrap"><div><h2>${h('wait.beforeTheySpeak', { seat: no(n) })}</h2>${P.says(about, 5)}</div>${last ? `<div><h2>${h('wait.theirLast', { seat: no(n) })}</h2>${P.says([{ r: last, q: last.x }])}</div>` : `<p class="sub">${h('wait.firstToday', { seat: no(n) })}${vote ? h('wait.sheriffVoteFor', { seat: no(vote) }) : ''}</p>`}${m.iAmOut ? '' : `<div><h2>${h('read.yourTake', { seat: no(n) })}</h2>${P.marksUI(n)}</div>`}<div><h2>${h('wait.soFar')}</h2>${P.tally()}</div></div>` };
  },
  // The player's turn: the speech before it stays on screen, and the box under it can now be sent.
  compose(m, P) {
    const { h } = P, w = m.w, about = P.about(m.me, m.day), last = m.rows.at(-1), r = last?.x && last.d === m.day ? last : null;
    const mine = about.length ? `<h2>${h('compose.aboutYou')}</h2>${P.says(about)}` : '';
    return { comp: 1, nx: 'mine', ...(r ? speechPage(m, P, r, { before: mine }) : { sc: P.scene(m.me, `<span class="tag">${h('turn.tag')}</span>`),
      h: `<div class="wrap"><h1>${h(m.page.why === 'last' ? 'compose.lastTitle' : 'compose.title')}</h1><div>${mine || `<p class="sub">${h('compose.noMention')}</p>`}</div><div><h2>${h('wait.soFar')}</h2>${P.tally()}</div></div>` }),
      act: `<button class="btn rd" data-a="seat" data-n="${m.me}">${h(m.ui.canExplode ? 'compose.roleAndExplode' : 'top.myRole')}</button><button class="btn rd" id="wf-nx2"></button>` };
  },
  vote(m, P) {
    const w = m.w, { no } = P, c = m.count, why = m.page.why;
    const sub = w('vote.progress', { done: c.done, total: c.total });
    if (why === 'sheriff' || why === 'sheriffpk') return pick(m, P, { title: w('sheriff.voteTitle'), sub, only: c.cands, skip: 'vote.abstain', ok: 'vote.confirm', lines: 1, not: (k) => self(m, k) });
    if (why === 'pk') return pick(m, P, { title: w('vote.pkTitle'), sub: w('vote.pkOnly', { list: c.cands.map(no).join(w('vote.or')) }), only: c.cands, note: w('vote.pkNote', { n: c.cands.length }), skip: 'vote.abstain', ok: 'vote.confirm', hot: 1, lines: 1, not: (k) => self(m, k) });
    return pick(m, P, { title: w('vote.title'), sub, skip: 'vote.abstain', ok: 'vote.confirm', hot: 1, lines: 1, not: (k) => self(m, k) });
  },
  voting(m, P) {
    const { h, no } = P, w = m.w, c = m.count, mine = m.queued;
    const line = m.iAmOut ? w('vote.youOutNoVote') : !m.page.mayVote ? w(c.cands.includes(m.me) ? 'vote.youTiedNoVote' : 'vote.revealAll') : mine ? w('vote.youVoted', { seat: no(mine) }) : w('vote.youAbstained');
    return { nx: 'wait', live: 1, sc: P.place('bg-day', h('vote.progress', { done: c.done, total: c.total }), w('vote.revealAll')), h: P.hero('bg-day', h('vote.progress', { done: c.done, total: c.total }), `<p>${esc(line)}</p>`)
      + `<div class="wrap">${c.now && !m.ui.party ? `<p>${P.busy(w('vote.thinking', { seat: no(c.now) }))}</p>` : ''}<div><p class="sub">${h('vote.doneList')}</p>${P.faces(c.did)}</div>${skipped(m, P)}<div><h2>${h('vote.beforeVote')}</h2>${P.tally()}</div></div>` };
  },
  result(m, P) {
    const { h, no, name } = P, w = m.w, e = m.page.e, k = e.action.kind, why = e.action.meta.why;
    const v = m.vote ?? { ballots: [], tied: [], out: 0, ph: why, d: e.round };
    const day = why === 'day' || why === 'pk';
    // The sheriff's vote counts one and a half when a seat is voted out, not in the election.
    const chief = day ? m.sheriffThen : 0;
    const by = {}; for (const [a, b] of v.ballots) if (b) (by[b] ??= []).push(a);
    const weigh = (l) => l.length + (l.includes(chief) ? 0.5 : 0);
    const rows = Object.entries(by).map(([n, l]) => [Number(n), l]).sort((a, b) => weigh(b[1]) - weigh(a[1]) || a[0] - b[0]);
    const tie = k === 'tie', none = k === 'badge-lost' || (k === 'exile' && !v.out), top = v.out, abstained = v.ballots.filter(([, b]) => !b).map(([a]) => a), empty = !rows.length;
    const tl = v.tied.map(no).join(w('result.and')), best = rows[0] ? weigh(rows[0][1]) : 0;
    const title = tie ? w('result.tie', { list: tl }) : none ? (empty ? w('result.allAbstained') : w(day ? 'result.secondTie' : 'result.secondTieSheriff')) : day ? w('result.exiled', { seat: no(top), n: best }) : w('result.sheriff', { seat: no(top) });
    const odd = why === 'day' ? v.ballots.filter(([a, b]) => { const r = m.rows.findLast((x) => x.s === a && x.d === v.d && x.ph === 'day'); return b && r && r.x && r.s !== m.me && r.sus !== b; }) : [];
    return { nx: 'ok', sc: none || tie ? P.place('bg-day', h(none ? 'result.noneTitle' : 'result.tieTitle'), tie ? w('result.each', { list: tl, n: best }) : empty ? w('result.allAbstained') : '')
      : P.scene(top, `<span class="tag h">${h(day ? 'result.exiledTag' : 'result.electedTag')}</span><span class="tag">${h('result.votes', { n: best })}</span>`, day ? 'dead' : ''),
    h: `<div class="wrap" style="gap:4px"><h1>${esc(title)}</h1>${day && !none ? P.said(m.line({ voted: tie ? v.tied : [top], by: (n) => by[n] ?? [], out: tie ? [] : [top], here: m.alive })) : ''}${skipped(m, P)}${none ? `<p>${h(day ? 'result.toNight' : 'result.badgeVoid')}</p>` : tie ? `<p>${h('result.tieSpeak', { list: tl })}</p>` : ''}${chief && v.ballots.some(([a, b]) => a === chief && b) ? `<p class="sub">${h('result.sheriffWeight', { seat: no(chief) })}</p>` : ''}${rows.map(([n, l], i) => `<div class="tally ${tie || (i && !tie) ? 'sm' : ''}"><div class="big ${day && !i && !tie && !none ? 'gray' : ''}" style="background-image:${m.person(n).img}"></div><div><b>${h('result.row', { seat: no(n), name: name(n), n: weigh(l) })}</b>${P.faces(l)}</div></div>`).join('')}${abstained.length ? `<p style="padding-top:8px">${h('result.abstainList', { list: P.list(abstained, (x) => (x === m.me ? w('common.you') : no(x))) })}</p>` : ''}${odd.length ? `<div style="padding-top:10px"><h2>${h('result.oddTitle')}</h2>${odd.map(([a, b]) => `<button class="row nw" style="min-height:48px;text-align:left" data-a="seat" data-n="${a}">${P.face(a)}<span><b>${esc(no(a))}</b> ${h('result.oddRow', { target: no(b) })}</span></button>`).join('')}</div>` : ''}</div>` };
  },
  end(m, P) {
    const { h, no, name } = P, w = m.w, e = m.end, [tk, txt, tv] = e.title ?? [];
    const guesses = m.notes.guesses ?? [], hits = (l) => l.filter(m.guess.hit).length, side = m.guess.wolves ? 'Wolves' : 'Specials';
    return { wide: 1, h: P.hero(e.wolf ? 'role-wolf' : 'bg-day', h(e.wolf ? 'end.wolfWins' : 'end.goodWins'), `<p>${h(...e.reason)}</p>`)
      + `<div class="wrap">${btn('roles', w('end.toRoles'), { cls: 'toroles' })}${P.said(m.line({ won: m.all.filter((k) => isWolf(m.known[k].role) === e.wolf) }))}<div class="two"><div class="fld">${m.me ? `<p class="sub">${h('end.yourTitle')}</p><h1>${tk ? h('end.title.' + tk) : h('title.' + e.plain)}</h1>${tk ? `<p>${h('end.titleText.' + txt, tv?.n ? { seat: no(tv.n) } : tv ?? {})}</p>` : ''}` : ''}
${guesses.length ? `<div class="fld"><h2>${h('end.guesses')}</h2>${guesses.map((g) => `<div class="ent"><b>${h(`end.guess${g.n ? 'Night' : 'Day'}${side}`, { day: g.d, total: m.guess.full, n: hits(g.l) })}</b><div class="faces">${g.l.map((k) => `<span class="gr">${P.face(k)}<small>${h(m.guess.hit(k) ? 'end.hit' : 'end.miss')}</small></span>`).join('')}</div></div>`).join('')}${m.notes.peek ? `<p class="sub">${h('end.peeked')}</p>` : ''}</div>` : ''}
${e.best ? `<div class="fld"><p class="sub">${h('end.bestThought')}</p><div class="row nw">${P.face(e.best.n)}<p>${P.tint(e.best.x)}</p></div></div>` : ''}${e.nights.length ? `<div class="fld"><h2>${h('recap.title')}</h2>${e.nights.map((x) => `<div class="ent"><b>${h('top.night', { day: x.d })}</b><p>${esc([x.guard && w('recap.guard', { seat: no(x.guard) }), x.kill && w('recap.kill', { seat: no(x.kill) }) + (x.saved ? w('recap.saved') : ''), x.poison && w('recap.poison', { seat: no(x.poison) }), x.check && w('recap.check', { seat: no(x.check.n), result: w(x.check.wolf ? 'mark.wolf' : 'mark.good') }), x.died.length ? w('recap.died', { list: x.died.map(no).join(w('common.listSep')) }) : w('dawn.nobodyOut')].filter(Boolean).join(w('recap.sep')))}</p></div>`).join('')}</div>` : ''}<div class="row">${btn('rec', w('end.allRecords'))}${m.ui.party ? '' : btn('saves', w('end.saves'))}</div></div>
<div><h2 id="wf-roles" tabindex="-1">${h('end.allRolesTitle')}</h2><div class="list">${m.all.map((k) => { const on = m.ui.mind === k, d = m.dead(k), mk = m.notes.marks[k]; return `<button data-a="mind" data-n="${k}" aria-expanded="${on}">${P.face(k)}<span style="flex:1">${esc(no(k))} ${esc(name(k))}　${P.role(m.known[k].role)}<span class="sub">${on ? (k === m.me ? h('end.ownSeat') : e.minds[k].map((x) => `${h(x.night ? 'top.night' : 'top.day', { day: x.d })}　${esc(x.x)}`).join('<br>') || h('end.noMind')) : esc([d ? outText(m, d) : w('end.survived'), mk ? w('end.youMarked', { mark: w('mark.' + MARKS[mk]) }) : ''].filter(Boolean).join(w('common.listSep')))}</span></span>${ic('go')}</button>`; }).join('')}</div></div></div></div>`,
    act: m.ui.party ? '<div id="wf-foot"></div>' : btn('again', w('end.changeRole'), { data: 'data-k="role"' }) + btn('again', w('end.again'), { cls: 'go' }) };
  },
};
V.pick = (m, P) => {
  const w = m.w, why = m.page.why;
  if (why === 'shoot') return pick(m, P, { title: w('hunter.title'), sub: w('role.youAre', { role: P.roleName(m.role) }), skip: 'hunter.skip', ok: 'hunter.confirm', hot: 1, lines: 1, not: (k) => self(m, k) });
  if (why === 'claw') return pick(m, P, { title: w('claw.title'), sub: w('claw.youAre'), ok: 'hunter.confirm', hot: 1, not: (k) => self(m, k) });
  return pick(m, P, { title: w('badge.title'), sub: w('badge.note'), skip: 'badge.tear', ok: 'badge.confirm', not: (k) => self(m, k) });
};

// What led to this speech: last words after a death, another word after a tie.
function chainOf(m, P, r) {
  const w = m.w, seat = P.no(r.s), d = m.dead(r.s);
  const from = r.ph === 'last' && d ? w({ vote: 'chain.exiled', night: 'chain.nightOut', explode: 'chain.exploded' }[d.how] ?? 'chain.taken', { seat }) : r.ph === 'pk' || r.ph === 'sheriffpk' ? w('chain.firstTie') : '';
  if (!from) return '';
  return `<div class="chain">${esc(w('chain.sep', { a: from, b: '\u0001' })).replace('\u0001', `<b>${esc(w('chain.now', { current: w(r.ph === 'last' ? 'chain.lastWordsOf' : 'chain.speaksAgain', { seat }) }))}</b>`)}</div>`;
}
export const waited = (m, s = m.ui.waited ?? 0) => (s < 100 ? m.w('wait.seconds', { n: s }) : m.w('wait.minutes', { n: Math.floor(s / 60) }));
export const outText = (m, d) => m.w({ night: 'out.night', vote: 'out.exiled', explode: 'out.exploded' }[d.how] ?? 'out.taken', { day: d.day });
const skipped = (m, P) => (m.ui.skipped?.length ? btn('skipped', m.w('result.skippedReview', { n: m.ui.skipped.length })) : '');

// ---- watching after the player is out: guess first, or choose to see
export function watchBody(m, P = parts(m)) {
  const { h, no, name } = P, w = m.w, g = m.guess, picked = m.ui.guess ?? [], log = m.notes.guesses ?? [];
  const label = h(g.wolves ? 'watch.wolfLabel' : 'watch.specialLabel'), done = log.some((x) => x.d === m.day && Boolean(x.n) === m.night);
  const about = P.about(m.me).filter(({ r }) => r.i >= (m.dead(m.me)?.i ?? 0));
  return `<div class="fld"><h2>${m.peek ? h('watch.allRoles') : h(g.wolves ? 'watch.guessTitleWolves' : 'watch.guessTitleSpecials', { n: g.full })}</h2>${m.peek ? `<div class="gl">${m.all.map((k) => `<div class="row nw">${P.face(k)}<span>${esc(no(k))} ${esc(name(k))}<br>${P.role(m.known[k].role)}</span></div>`).join('')}</div>`
    : `<div class="gg" role="group" aria-label="${h(g.wolves ? 'watch.guessWolves' : 'watch.guessSpecials')}">${g.can.map((k) => `<button class="gc" data-a="guess" data-n="${k}" aria-pressed="${picked.includes(k)}" aria-label="${esc(no(k))} ${esc(name(k))}">${P.face(k)}<span>${picked.includes(k) ? label : P.mark(k) || '　'}</span></button>`).join('')}</div><div class="row">${btn('lockg', picked.length === g.full ? w(done ? 'watch.updateGuess' : 'watch.saveGuess') : w('watch.picked', { done: picked.length, total: g.full }), { cls: 'go', on: picked.length === g.full })}</div>${log.length ? `<p class="sub">${h('watch.logged', { list: log.map((x) => w(x.n ? 'watch.logNight' : 'watch.logDay', { day: x.d, list: P.list(x.l) })).join(w('common.listSep')) })}</p>` : ''}`}</div>
${m.me ? `<div class="fld"><h2>${h('watch.aboutYou', { n: about.length })}</h2>${about.length ? P.says(about) : `<p class="sub">${h('watch.aboutYouEmpty')}</p>`}</div>` : ''}
${m.peek || m.ui.party ? '' : `<div class="fld" id="wf-peek"><h2>${h('watch.peekTitle')}</h2>${m.ui.peekAsk ? `<p><b>${h('watch.peekWarnTitle')}</b>${h('watch.peekWarn')}</p><div class="row">${btn('peek', w('watch.peekNotNow'), { data: 'data-k="0"' })}${btn('peek', w('watch.peekConfirm'), { cls: 'danger', data: 'data-k="2"' })}</div>` : `<p class="sub">${h('watch.peekHint')}</p><div class="row">${btn('peek', w('watch.peekButton'), { data: 'data-k="1"' })}</div>`}</div>`}`;
}

// One speech with what the reader can do about it. next: who speaks after it, before: extra lines
// on top of the notes.
function speechPage(m, P, r, { next = 0, chain = '', before = '' } = {}) {
  const { h, no } = P, w = m.w, dead = m.dead(r.s), me = r.s === m.me ? 0 : P.mentionsOf(r).length;
  const back = btn('prev', w('common.previous')), rec = btn('seat', w('read.seatRecord', { seat: no(r.s) }), { data: `data-n="${r.s}"` });
  const quiet = `<p class="sub">${h(r.auto ? 'read.noAnswer' : 'read.passed', { seat: no(r.s) })}</p>`;
  return { sc: P.scene(r.s, P.tags(r), dead ? 'dead' : '', w('read.reading')),
    h: P.band(r.s, r.sus, P.tags(r, r.sus), { cls: dead ? 'out' : '', cap: w('read.reading') }) + chain
      + `<article class="speech" id="wf-speech" tabindex="0" aria-label="${h(m.iAmOut ? 'read.speechAria' : 'read.speechAriaDraft', { seat: no(r.s) })}">${me ? `<button class="meflag" data-a="mej" aria-label="${h('read.mentionsAria', { n: me })}"><span>${h('read.mentionsYou', { n: me })}</span>${ic('down')}</button>` : ''}${r.x ? P.speech(r) : quiet}</article>`
      + `<div class="after">${before}${r.x ? `<p class="sub">${h(m.iAmOut ? 'read.tapToMark' : 'read.tapOrDraft')}</p>` : ''}${m.iAmOut ? `<div class="row">${btn('watch', w(m.guess.wolves ? 'watch.guessWolves' : 'watch.guessSpecials'))}${m.ui.canSkip ? btn('ff', w('watch.ffToVote')) : ''}${back}${rec}</div>`
        : `<h2>${r.s === m.me ? h('read.yourOwn') : h('read.yourTake', { seat: no(r.s) })}</h2>${r.s === m.me ? '' : P.marksUI(r.s)}<div class="row">${back}${rec}</div>`}${next && next !== m.me && P.about(next, r.d).length ? `<h2 style="margin-top:16px">${h('read.nextAbout', { seat: no(next) })}</h2>${P.says(P.about(next, r.d), 4)}` : ''}</div>` };
}

/** The page: { h, sc, act, nx, wide, pick, comp, … }. */
export function screenOf(m) {
  const P = parts(m);
  return V[m.page.v](m, P);
}

// ---- the header
export function progress(m) {
  const w = m.w, t = m.talk, no = (n) => w('common.seatNo', { n }), day = w('top.day', { day: t.day }), join = (a) => w('common.pairJoin', { a: day, b: a });
  if (t.why === 'last') return [join(w('top.lastWords', { seat: no(m.row?.s ?? m.next) })), w('top.phaseAfter')];
  const a = !t.next ? w('top.speechOver') : t.next === m.me ? w('top.yourTurn') : t.ready && m.row ? w('top.spoke', { seat: no(t.next) }) : m.ui.halt ? w(m.ui.halt) : w('top.waitingSpeech', { seat: no(t.next) });
  return [join(a), t.why === 'pk' || t.why === 'sheriffpk' ? w('top.tieAgain') : t.untilMe > 0 && !m.iAmOut ? w('top.turnsBeforeYou', { n: t.untilMe }) : w('top.spokenCount', { done: t.done, total: t.total })];
}
export function headOf(m, cur) {
  const w = m.w, v = m.page.v;
  if (m.talk) return progress(m);
  const a = v === 'setup' || v === 'role' ? w('top.title') : w(m.night ? 'top.night' : 'top.day', { day: m.page.e?.round ?? m.day });
  if (cur.head) return [a, cur.head];
  if (m.ui.halt && !cur.pick && ['night', 'wait', 'voting', 'askwait'].includes(v)) return [a, w(m.ui.halt)];
  if (v === 'night' && !cur.pick) return [a, w(nightNow(m).short)];
  const key = { setup: 'phaseSetup', role: 'phaseRole', end: 'phaseEnd', vote: 'phaseVote', voting: 'phaseVoting', result: 'phaseVoteResult', dawn: 'phaseDawn', ask: 'phaseSheriff', askwait: 'phaseSheriff', cands: 'phaseSheriff', withdrawn: 'phaseSheriff', event: 'phaseAfter', wait: 'phaseAfter', compose: 'yourTurn' }[v] ?? 'phaseAction';
  return [a, w('top.' + key)];
}
export function topBar(m, cur) {
  const { h } = parts(m), w = m.w, v = m.page.v, u = m.ui;
  const [a, b] = headOf(m, cur), play = v !== 'setup' && v !== 'end', watching = play && v !== 'role' && m.iAmOut;
  const icon = (a1, k, label, cls = '', d = '') => `<button class="${cls}" data-a="${a1}" aria-label="${esc(label)}" ${d}>${ic(k)}${cls.includes('lab') ? `<span class="lab">${esc(label)}</span>` : ''}</button>`;
const out = icon('leave', 'back', w('top.backToChat'), 'leave').replace(/<\/button>$/, `<span class="lab">${h('top.chat')}</span></button>`);
  // Locked, nothing on this page can go on: no seat to wait for, nothing to stop, one way out.
  if (u.locked) return `${out}<div class="title halt"><b>${h('lock.top')}</b></div>`;
  return `${out}<button class="title" data-a="${watching ? 'watch' : play ? 'table' : ''}"><b>${esc(a)}</b><span>${watching ? `<i class="outb">${h(m.me ? 'top.spectating' : 'party.watching')}${ic('go')}</i><span class="lab2 sb1">${esc(b)}</span>` : `<span class="sb1">${esc(b)}</span>`}</span></button>${play ? icon('rec', 'list', w('top.records'), 'lab') + (m.me ? icon('me', 'me', w('top.myRole'), 'lab') : '') + (u.advisorOn ? icon('adv', 'adv', w('top.advisor'), 'lab') : '') : ''}${u.full === null || u.full === undefined ? '' : icon('fs', u.full ? 'unfull' : 'full', w(u.full ? 'fs.exit' : 'fs.enter'))}${icon('snd', u.muted ? 'mute' : 'snd', w(u.muted ? 'top.soundOff' : 'top.soundOn'), 'sndx')}<button data-a="menu" aria-label="${h('top.menu')}">${ic('menu')}<span class="lab">${h('top.settings')}</span></button>${u.party ? `<button class="people" data-a="members" aria-label="${h('party.membersN', { n: u.party.members })}">${ic('me')}<span>${u.party.members}</span></button>` : play && v !== 'role' ? `<button class="stop" data-a="stop" ${u.stopping || (!u.flying && !u.advice?.busy && (u.stopped || u.halt)) ? 'disabled' : ''}>${ic('stop')}<span>${h(u.stopping ? 'top.stopping' : 'top.stop')}</span></button>` : ''}`;
}

// ---- the one button that moves the match on: { a, cls, h }
export function nextOf(m, cur, bar, { small = false } = {}) {
  const w = m.w, t = m.talk, no = (n) => w('common.seatNo', { n }), sp = (x) => `<span>${esc(x)}</span>`, sm = (x) => (small ? ` ${esc(x)}` : `<small>${esc(x)}</small>`);
  const go = (x, a = 'next') => ({ a, cls: '', h: ic('go') + sp(x) }), hold = (x) => ({ a: '', cls: 'wait', h: x });
  if (m.ui.locked) return hold(sp(w('lock.top')));
  if (bar && !bar.info && !bar.own) return bar.main ? { a: bar.main[0], cls: 'fix', h: esc(w(bar.main[1])) } : hold(esc(w(bar.stopping ? 'next.stopping' : bar.wait ? 'next.rateWaiting' : 'next.halted')));
  // Something new came while the player was typing: it waits for the player's own tap.
  if (m.held) return go(m.held.mine ? w('next.yourTurn') : m.held.seat ? w('next.speaks', { seat: no(m.held.seat) }) : w('next.go'));
  const halt = m.ui.halt ? sp(w(m.ui.halt)) : '';
  if (halt && ['wait', 'night'].includes(cur.nx)) return hold(halt);
  switch (cur.nx) {
    case 'read': return !t.next ? (t.ready ? go(w('next.go')) : hold(sp(w('next.waitingAll')) + sm(waited(m)))) : t.next === m.me ? go(w('next.yourTurn')) : t.ready ? go(w('next.speaks', { seat: no(t.next) })) : { a: 'next', cls: 'wait', h: halt || sp(w('next.waiting', { seat: no(t.next) })) + sm(waited(m)) };
    case 'mine': return hold(sp(w('next.yourTurn')) + sm(w('next.mineSub')));
    case 'wait': return hold(sp(m.next ? w('next.waiting', { seat: no(m.next) }) : w('next.waitingAll')) + sm(waited(m)));
    case 'night': return (m.iAmOut || (m.page.night?.skip && m.page.night.wait !== 'over')) && !m.ui.fast ? { a: 'ff', cls: '', h: sp(w('night.skipToDawn')) } : hold(m.page.night?.step ? sp(w('role.name.' + (m.page.night.step === 'wolves' ? 'wolf' : m.page.night.step))) + sm(w('night.acting')) : sp(w('night.label')) + sm(w(nightNow(m).short)));
    case 'ok': return go(w('next.go'), cur.ack ? 'ack' : 'next');
    default: return hold(sm(w('next.chooseAbove')));
  }
}

// ---- the draft box under the speech. The box is the page's own node and is never drawn here; this
// is what stands around it. on: the box is there, my: it can be sent, tools: the row above it.
export function padOf(m, cur, { tools = false } = {}) {
  const on = Boolean(cur.comp) || (!m.iAmOut && !cur.wide && !cur.pick && !cur.act && !['setup', 'role', 'end', 'voting', 'result'].includes(m.page.v));
  if (!on) return { on, my: false, tools: '' };
  const P = parts(m), { h, no } = P, w = m.w, my = Boolean(cur.comp), last = my && m.page.why === 'last';
  const lines = P.lines().map((x) => `<button class="qc" data-a="ins" data-i="${x.i}" data-k="${x.k}" aria-label="${h('compose.quoteAriaOne', { seat: no(x.s), text: x.q })}"><b>${ic('plus')}${h('compose.quote', { seat: no(x.s) })}</b><span>${esc(x.q)}</span></button>`).join('');
  let row = '';
  if (my) {
    const about = P.about(m.me, m.day).length, top = m.press.find(([k]) => k !== m.me)?.[0] ?? m.alive.find((k) => k !== m.me);
    const quick = last ? [] : [w('compose.quickVillager'), w('compose.quickSuspect', { seat: no(top) }), w(m.sheriff ? 'compose.quickSheriff' : 'compose.quickListen')];
    row = `${about ? `<button class="btn hot" data-a="seat" data-n="${m.me}" data-t="b">${h('pad.mentions', { n: about })}</button>` : ''}${m.ui.advisorOn ? `<button class="btn" data-a="adv">${ic('adv')}${h('compose.advice')}</button>` : ''}${lines}${quick.map((x) => `<button class="btn" data-a="qk" data-q="${esc(x)}">${esc(x)}</button>`).join('')}`;
  } else if (tools) row = lines || `<p class="sub">${h('pad.empty')}</p>`;
  return { on, my, tools: row ? P.slider(`<div class="chips">${row}</div>`) : '', button: w(my ? 'common.send' : 'pad.quote'),
    hint: w(last ? 'pad.last' : my ? 'pad.turn' : m.night ? 'pad.night' : 'pad.wait'), label: w(last ? 'compose.lastTitle' : my ? 'compose.speechAria' : 'pad.aria') };
}
/** Beside the sentence just tapped: into the draft, or the mark off again. */
export function lineBar(m, line, added) {
  const w = m.w, d = line ? `data-i="${line.i}" data-k="${line.k}"` : '';
  return added ? `<b>${esc(w('pad.added'))}</b>` : `<b>${esc(w('pad.lined'))}</b>${btn('ins', w('pad.add'), { cls: 'go', data: d })}${btn('hl', w('pad.unline'), { data: `data-off="1" ${d}` })}`;
}
/** The one line left on top while the phone keyboard is open. Trouble and its button come first:
 * there is no room for the bar, and the player must not have to close the keyboard to retry. */
export function typingLine(m, cur, bar, next, { over = 0, n = 0, max = 0 } = {}) {
  const { h, no, name } = parts(m), w = m.w, act = (a, text) => `<button class="btn go" data-a="${a}">${esc(text)}</button>`;
  if (bar && !bar.info) return { bad: true, go: Boolean(bar.main), h: `<b>${esc(bar.title)}</b>${bar.main ? act(bar.main[0], w(bar.main[1])) : ''}` };
  const r = m.page.v === 'read' ? m.row : null;
  const left = cur.comp ? w('next.yourTurn') : m.night ? w(nightNow(m).title) : r ? w('kb.reading', { name: `${no(r.s)} ${name(r.s)}` }) : m.page.v === 'wait' && m.next ? w('next.waiting', { seat: no(m.next) }) : headOf(m, cur)[1];
  const go = !cur.comp && next.a === 'next' && next.cls !== 'wait';
  if (go) return { go, h: `<b>${esc(left)}</b>${act('next', m.held?.mine ? w('next.yourTurn') : m.held?.seat ? w('next.speaks', { seat: no(m.held.seat) }) : m.talk?.next === m.me ? w('next.yourTurn') : m.talk?.next && !m.held ? w('next.speaks', { seat: no(m.talk.next) }) : w('next.go'))}` };
  return { go, h: `<b>${esc(left)}</b><span>${esc(over > 0 ? w('compose.over', { n: over }) : cur.comp ? w('compose.count', { n, max }) : m.talk?.next === m.me ? w('kb.youNext') : m.night ? '' : waited(m))}</span>` };
}

// ---- the seat bar
export function dockOf(m, cur) {
  if (cur.wide || cur.pick) return { cls: '', h: '' };
  const P = parts(m), { h, no, name } = P, w = m.w, skip = m.ui.canSkip;
  const now = m.page.v === 'compose' ? m.me : m.row?.s ?? m.next ?? 0;
  if (m.layout.strip) return { cls: 'sm', h: `<button class="strip" data-a="strip" style="--n:${m.n}" aria-label="${now ? h('dock.stripAriaNow', { n: m.alive.length, seat: no(now) }) : h('dock.stripAria', { n: m.alive.length })}">${m.all.map((k) => `<span class="sn${m.dead(k) ? ' dead' : ''}${now === k ? ' now' : ''}"><b>${k}</b>${k === m.me ? `<span class="m me">${h('dock.youBadge')}</span>` : P.mark(k) || P.badge(k) || (m.sheriff === k ? ic('star') : '')}</span>`).join('')}</button>${skip ? `<button class="key ff" data-a="ff"><span>${h('watch.ffToVote')}</span></button>` : `<button class="key" data-a="${m.iAmOut ? 'watch' : 'table'}">${ic(m.iAmOut ? 'eye' : 'table')}<span>${h(m.iAmOut ? 'dock.watch' : 'dock.compare')}</span></button>`}<button class="next" id="wf-nx"></button>` };
  const seat = (k) => {
    const d = m.dead(k), c = P.claim(k), chief = m.sheriff === k, kn = P.known(k), by = m.pressOn(k), mk = m.notes.marks[k];
    const lines = [], pv = kn ? `<u class="pv${kn.good ? ' pg' : ''}${P.kc(k)}">${esc(kn.text)}</u>` : '';
    if (pv) lines.push(pv);
    if (c) lines.push(`<u class="rw rc-${c}">${h('dock.claimLine', { role: P.roleName(c) })}</u>`);
    if (by) lines.push(`<i>${h('common.suspected', { n: by.length })}</i>`);
    // The name has a line of its own above the labels: with two of them it keeps to one line (.two).
    const who = k === m.me ? '' : `<b class="nm">${esc(name(k))}</b>`, tags = d ? [pv, `<u>${h('dock.outLine')}</u>`].filter(Boolean) : lines.slice(0, 2);
    const says = [no(k), name(k), d ? w('pick.out') : '', kn?.text, chief ? w('sheriff.tag') : '', c ? P.claimText(k) : '', by ? w('common.suspected', { n: by.length }) : '', mk ? w('dock.youMarked', { mark: w('mark.' + MARKS[mk]) }) : ''].filter(Boolean).join(w('common.listSep'));
    return `<button class="seat${d ? ' dead' : ''}${now === k ? ' now' : ''}" data-a="seat" data-n="${k}" aria-label="${esc(says)}"><span class="f" style="background-image:${m.person(k).img}"></span><span class="tl">${c && c !== 'villager' && !d ? `<span class="cl rw rc-${c}">${h('role.short.' + c)}</span>` : ''}${kn ? `<span class="cl pv${kn.good ? ' pg' : ''}${P.kc(k)}">${esc(kn.short)}</span>` : ''}</span>${by && !d ? `<span class="p">${h('common.suspected', { n: by.length })}</span>` : ''}<span class="lbl${tags.length > 1 ? ' two' : ''}">${who}${tags.join('')}</span><span class="n">${chief ? ic('star') : ''}${k === m.me ? h('dock.youSeat', { n: k }) : k}</span>${P.mark(k)}</button>`;
  };
  return { cls: skip ? 'dw' : '', vars: { '--dc': m.n, '--tc': m.n === 12 ? 6 : Math.ceil(m.n / (m.n === 8 ? 2 : m.n > 8 ? 2 : 1)), '--lr': Math.ceil(m.n / 2), '--tr': m.n === 6 ? 1 : 2 },
    h: `${m.all.map(seat).join('')}<button class="next" id="wf-nx"></button>${skip ? `<button class="next ff" data-a="ff"><span>${h('watch.ffToVote')}</span></button>` : ''}` };
}
export const zoomOf = (m) => { const P = parts(m); return m.all.map((k) => `<button class="zs${m.dead(k) ? ' dead' : ''}" data-a="seat" data-n="${k}" aria-label="${esc(P.no(k))} ${esc(P.name(k))}${m.dead(k) ? m.w('common.listSep') + esc(m.w('pick.out')) : ''}"><span class="f" style="background-image:${m.person(k).img}"></span><b>${k === m.me ? P.h('dock.youSeat', { n: k }) : k}</b>${P.mark(k) || P.badge(k)}</button>`).join(''); };

// ---- the bar for trouble. beside: the page has a Next button, which carries the main action.
export function barOf(b, m, { beside, open }) {
  if (!b) return '';
  const { h } = parts(m), w = m.w, more = b.more || b.code;
  const list = [...(b.side ? [[...b.side, 0]] : []), ...(b.main && (!beside || b.own) ? [[...b.main, 1]] : [])];
  return `<div class="${b.info ? 'info' : ''}"><div class="msg"><b>${esc(b.title)}</b><span>${b.lead ? `<strong>${esc(b.lead)}</strong>` : ''}${esc(b.body)}${more ? `<button class="more1" data-a="more" aria-expanded="${open}">${h(open ? 'common.collapse' : 'common.details')}</button>` : ''}</span></div>${list.length ? `<div class="bs">${list.map(([a, k, p]) => `<button class="${p ? 'p' : ''}" data-a="${a}">${esc(w(k))}</button>`).join('')}</div>` : ''}${open && more ? `<div class="more">${esc(b.more)}${b.code ? `${b.more ? '<br>' : ''}${h('error.code', { code: b.code })}<div class="bs"><button data-a="copy">${h('error.copyReport')}</button></div>` : ''}</div>` : ''}</div>`;
}
export const lockOf = (m, code) => { const { h } = parts(m); return `<div class="locked" role="alertdialog" aria-label="${h('lock.title')}"><div><h1>${h('lock.title')}</h1><p>${h('lock.body')}</p><p><b>${h('lock.action')}</b></p><p>${h('lock.last')}</p><button class="btn rd go" data-a="leave">${h('top.backToChat')}</button><p class="code">${h('error.charge.records')}<br>${h('error.code', { code })}</p></div></div>`; };

// ---- panels
const head = (P, title, sub = '', face = '', nav = '') => `<div class="ph">${face}<div class="tt"><b>${esc(title)}</b>${sub ? `<span class="sub">${esc(sub)}</span>` : ''}</div>${nav}<button class="x" data-a="close" aria-label="${P.h('common.close')}">${ic('x')}</button></div>`;
const entry = (m, P, r, who) => {
  const on = m.ui.open?.has(r.i), { h, no } = P;
  return `<div class="ent">${who ? `<div class="row nw">${P.face(r.s)}<div><b>${esc(no(r.s))}</b> <span class="sub">${esc(P.when(r))}</span><div class="tags">${P.tags(r)}</div></div></div>` : `<span class="sub">${esc(P.when(r))}</span><div class="tags" style="margin-bottom:5px">${P.tags(r)}</div>`}${r.x ? `<p class="${on ? '' : 'clip'}">${P.flat(r)}</p>${r.x.length > 84 ? `<button class="lk" data-a="open" data-i="${r.i}">${h(on ? 'common.collapse' : 'common.readAll')}</button>` : ''}` : `<p class="sub">${h(r.auto ? 'read.noAnswer' : 'read.passed', { seat: no(r.s) })}</p>`}</div>`;
};
export function tableOf(m, P = parts(m)) {
  const { h, no, name } = P, w = m.w, now = m.row?.s ?? m.ui.sheet?.n;
  const elect = m.votes.some((v) => v.ph === 'sheriff'), days = [...new Set([...m.rows.filter((r) => r.ph === 'day').map((r) => r.d), ...m.votes.filter((v) => v.ph === 'day').map((v) => v.d)])].sort((a, b) => a - b);
  if (!days.length && !elect) return `<p class="sub" style="padding:14px 0">${h('table.emptyFirst')}</p>`;
  const cell = (t) => (t ? `<span class="tn ${m.notes.marks[t] ? 'r-' + m.notes.marks[t] : ''}">${t === m.me ? h('common.you') : t}${m.notes.marks[t] ? `<i>${h(`mark.${MARKS[m.notes.marks[t]]}.short`)}</i>` : ''}</span>` : '<span class="sub">—</span>');
  const dot = '<span class="sub">·</span>';
  const susp = (n, d) => { const r = m.rows.findLast((x) => x.s === n && x.d === d && x.ph === 'day'); return r ? cell(r.sus) : dot; };
  const vote = (n, f) => { const b = m.votes.findLast((v) => f(v) && v.ballots.some(([a]) => a === n))?.ballots.find(([a]) => a === n); return b ? (b[1] ? cell(b[1]) : h('table.abstainShort')) : dot; };
  return `<p class="lgd"><span>${h('table.legendNone')}</span><span>${h('table.legendNoSuspect')}</span></p><div class="tw"><table><thead><tr><th rowspan="2">${h('table.colSeat')}</th><th rowspan="2">${h('table.colMark')}</th><th rowspan="2">${h('table.colClaim')}</th>${elect ? `<th rowspan="2">${h('table.colSheriffVote')}</th>` : ''}${days.map((d) => `<th colspan="2" class="dl">${h('table.colDay', { day: d })}</th>`).join('')}</tr><tr>${days.map(() => `<th class="dl">${h('table.colSuspects')}</th><th>${h('table.colVote')}</th>`).join('')}</tr></thead><tbody>${m.all.map((n) => {
    const d = m.dead(n), c = P.claimRow(n);
    return `<tr class="${d ? 'dead' : ''}${now === n ? ' now' : ''}" data-a="seat" data-n="${n}"><td><button data-a="seat" data-n="${n}" aria-label="${h(d ? 'table.seatAriaOut' : 'table.seatAria', { seat: no(n), name: name(n) })}">${P.face(n)}</button></td><td>${P.mark(n) || P.badge(n)}</td><td>${c ? `<button class="cq" data-a="src" data-i="${c.i}" data-q="${esc(c.claim.quote)}"><q class="rw rc-${c.claim.role}">${esc(P.roleName(c.claim.role))}</q></button>` : d ? `<span class="sub">${h('table.outClaim')}</span>` : ''}</td>${elect ? `<td>${vote(n, (v) => v.ph === 'sheriff' || v.ph === 'sheriffpk')}</td>` : ''}${days.map((x) => `<td class="dl">${susp(n, x)}</td><td>${vote(n, (v) => v.d === x && (v.ph === 'day' || v.ph === 'pk'))}</td>`).join('')}</tr>`;
  }).join('')}</tbody></table></div><p class="sub" style="margin-top:8px">${h('table.footnote')}</p>`;
}

const W = {
  seat(m, P, { n, auto = '', t }) {
    const { h, no, name } = P, w = m.w, tab = t ?? m.ui.tab ?? 'a', d = m.dead(n), rows = m.rows.filter((r) => r.s === n), votes = m.votes.flatMap((v) => v.ballots.filter(([a]) => a === n).map(([, b]) => ({ i: v.i, v, to: b })));
    const said = [...rows.map((r) => ({ i: r.i, r })), ...votes].sort((a, b) => b.i - a.i), about = P.about(n), got = m.votes.flatMap((v) => v.ballots.filter(([, b]) => b === n).map(([a]) => a)), lines = P.lines(n), kn = P.known(n);
    const ran = m.rows.some((r) => r.s === n && r.ph === 'campaign');
    const nav = auto ? '' : `<button class="x" data-a="seat" data-n="${n > 1 ? n - 1 : m.n}" aria-label="${h('seat.prev')}">${ic('back')}</button><button class="x" data-a="seat" data-n="${n < m.n ? n + 1 : 1}" aria-label="${h('seat.next')}">${ic('go')}</button>`;
    const state = [d ? outText(m, d) : w('seat.alive'), m.sheriff === n ? w('sheriff.tag') : '', kn?.text].filter(Boolean).join(w('common.listSep'));
    const mine = n !== m.me ? P.marksUI(n) + `<input class="inp" data-note="${n}" maxlength="80" aria-label="${h('seat.noteAria', { seat: no(n) })}" placeholder="${h('seat.notePlaceholder')}" value="${esc(m.notes.memo[n] ?? '')}"><p class="sub">${h('notes.localOnly')}</p>`
      : `<div class="rolecard" style="margin-bottom:8px"><img src="${m.artUrl('role-' + m.role)}" alt="" style="width:64px"><div><b>${P.withRole(d ? 'seat.youAreOut' : 'seat.youAre', m.role)}</b><p>${P.tint(w('role.ability.' + m.role))}</p>${advice(P, w, m.role)}</div></div>${m.ui.canExplode ? (m.ui.explodeAsk ? `<div class="ent"><p><b>${h('seat.explodeAsk')}</b>${h('seat.explodeWarn')}</p><div class="row">${btn('ex', w('common.cancel'), { data: 'data-k="0"' })}${btn('ex', w('seat.explodeConfirm'), { cls: 'danger', data: 'data-k="2"' })}</div></div>` : btn('ex', w('seat.explode'), { data: 'data-k="1"' })) : ''}`;
    return `${auto ? `<div class="auto"><div class="vsb ${m.ui.autoHot ? '' : 'calm'}"><i style="background-image:${m.person(n).img}"></i><span>${esc(auto)}<b>${esc(no(n))}<small>${esc(name(n))}</small></b>${P.claim(n) ? `<u class="rw rc-${P.claim(n)}">${esc(P.claimText(n))}</u>` : d ? esc(outText(m, d)) : m.sheriff === n ? h('sheriff.tag') : ''}</span></div>` : '<div>'}${head(P, w('common.seatName', { seat: no(n), name: name(n) }), state, P.face(n), nav)}<div class="pb">${P.claim(n) ? `<div class="cl1">${P.claimBtn(n)}<span class="sub">${h('seat.seeSource')}</span></div>` : ''}${mine}
${lines.length ? `<div class="fld" style="margin-top:12px"><h2>${h('seat.yourLines', { seat: no(n) })}</h2>${P.lineList(lines)}</div>` : ''}
<div class="tabs" role="tablist"><button role="tab" data-a="tab" data-k="a" aria-selected="${tab === 'a'}">${h('seat.tabSaid', { n: said.length })}</button><button role="tab" data-a="tab" data-k="b" aria-selected="${tab === 'b'}">${h('seat.tabAbout', { n: about.length })}</button></div>
${tab === 'b' ? P.says(about) + (got.length ? `<div class="ent"><div class="hd">${h('seat.votedBy', { seat: no(n) })}</div>${P.faces(got)}</div>` : '') : (said.length ? said.map((x) => (x.r ? entry(m, P, x.r) : `<div class="ent"><span class="sub">${h('record.dayPhase', { day: x.v.d, phase: P.votePhase(x.v) })}</span>　<b>${x.to ? h('seat.votedFor', { seat: no(x.to) }) : h('vote.abstain')}</b></div>`)).join('') : `<p class="sub">${h('seat.nothingYet')}</p>`) + (ran ? `<div class="ent"><span class="sub">${h('top.day', { day: 1 })}</span>　<b>${h('seat.ranForSheriff')}</b></div>` : '')}</div></div>`;
  },
  src(m, P, { i, q }) {
    const r = m.rows.find((x) => x.i === i), { h, no } = P;
    if (!r) return head(P, m.w('records.tabLines')) + `<div class="pb"><p>${esc(q ?? '')}</p></div>`;
    return head(P, m.w('src.title', { seat: no(r.s) }), P.when(r), P.face(r.s)) + `<div class="pb"><div class="tags" style="margin-bottom:8px">${P.tags(r)}</div><p class="full">${P.flat(r, q)}</p><p class="sub" style="margin-top:8px">${h('src.tapToMark')}</p><button class="btn" style="margin-top:12px" data-a="seat" data-n="${r.s}">${h('src.allRecords', { seat: no(r.s) })}</button></div>`;
  },
  rec(m, P) {
    const { h, no } = P, w = m.w, k = m.ui.rtab === 'w' && (!m.iAmOut || m.over) ? 't' : (m.ui.rtab ?? 't'), tabs = [...(m.iAmOut && !m.over ? [['w', 'watch.tab']] : []), ['t', 'records.tabTable'], ['b', 'records.tabSpeeches'], ['c', 'records.tabVotes'], ['h', 'records.tabLines']], lines = P.lines();
    const votes = m.votes.map((v) => { const g = {}; for (const [a, b] of v.ballots) (g[b] ??= []).push(a); return `<div class="ent"><h2>${h('records.voteRound', { day: v.d, phase: P.votePhase(v) })}</h2>${Object.entries(g).sort((a, b) => b[1].length - a[1].length).map(([n, l]) => `<div class="tally sm">${Number(n) ? P.face(Number(n)) : ''}<div><b>${Number(n) ? h('records.voteCount', { seat: no(n), n: l.length }) : h('vote.abstain')}</b>${P.faces(l)}</div></div>`).join('')}</div>`; }).join('');
    const body = { w: () => `<div class="wb">${watchBody(m, P)}</div>`, t: () => tableOf(m, P), b: () => m.rows.slice().reverse().map((r) => entry(m, P, r, 1)).join('') || `<p class="sub">${h('records.noSpeeches')}</p>`, c: () => votes || `<p class="sub">${h('records.noVotes')}</p>`, h: () => (lines.length ? P.lineList(lines) : `<p class="sub">${h('records.noLines')}</p>`) }[k];
    return head(P, w(m.iAmOut && !m.over ? 'records.watchTitle' : 'records.title'), w('records.sub')) + (m.dropped ? `<p class="cue">${h('records.dropped')}</p>` : '') + `<div class="pb" style="padding-top:0"><div class="tabs">${tabs.map(([a, x]) => `<button data-a="rtab" data-k="${a}" aria-selected="${k === a}">${h(x)}</button>`).join('')}</div>${(body ?? (() => tableOf(m, P)))()}</div>`;
  },
  // Leaving a match that friends are playing: said once more, as their table goes on without the player.
  leave: (m, P) => head(P, m.w('party.leaveTitle')) + `<div class="pb"><p>${P.h('party.leaveBody')}</p><div class="row">${btn('close', m.w('party.stay'))}${btn('leaveroom', m.w('party.leave'), { cls: 'danger', data: 'data-k="yes"' })}</div></div>`,
  menu(m, P) {
    const { h, no } = P, w = m.w, u = m.ui, play = !['setup', 'end'].includes(m.page.v);
    const items = [...(play && m.me ? [['me', 'me', w('menu.roleAndRules'), w('menu.roleSub', { seat: no(m.me), role: P.roleName(m.role) })]] : []), ...(play ? [['table', 'table', w('records.title'), w('menu.tableSub')]] : []),
      ...(play && !m.iAmOut && (!u.party || u.advisorOn) ? [['adv', 'adv', w('top.advisor'), w(u.party ? 'advisor.selfPay' : u.advisorOn ? 'menu.advisorOn' : 'menu.advisorOff')]] : []),
      ...(u.party ? [['members', 'me', w('party.members'), String(u.party.members)]] : [['saves', 'save', w('menu.saves'), u.slots ? w('menu.savesSub', { used: u.slots.used, total: u.slots.total }) : ''], ['models', 'me', w('menu.models'), w('menu.modelsSub')]]),
      ['show', 'edit', w('menu.showMarks'), w(m.showMarks ? 'common.on' : 'common.off')], ...(u.full === null || u.full === undefined ? [] : [['fs', u.full ? 'unfull' : 'full', w(u.full ? 'fs.exit' : 'fs.label'), w(u.full ? 'fs.active' : 'fs.hideBar')]]),
      ['snd', u.muted ? 'mute' : 'snd', w('menu.sound'), w(u.muted ? 'common.off' : 'common.on')], ...(u.party ? [['leaveroom', 'back', w('party.leave'), '']] : [])];
    return head(P, w('top.menu')) + `<div class="pb list">${items.map(([a, i, t, x]) => `<button data-a="${a}">${ic(i)}<span>${esc(t)}<span class="sub">${esc(x)}</span></span></button>`).join('')}</div>`;
  },
  adv(m, P) {
    const { h, no } = P, w = m.w, a = m.ui.advice, top = m.press.filter(([n]) => n !== m.me).slice(0, 2);
    const errKey = a?.error === 'busy' ? 'advisor.busyOther'
      : a?.error === 'rate_limited' ? 'advisor.rateLimited'
      : a?.error === 'unavailable' ? 'advisor.unavailable'
      : a?.failed ? 'advisor.failed' : '';
    const own = `<p style="line-height:1.7">${top[0] ? h('advisor.mostSuspected', { n: top[0][1].length, seat: no(top[0][0]) }) : h('advisor.noSuspects')}</p>${top.length ? `<div class="ent">${top.map(([n, by]) => `<div class="row nw" style="padding:5px 0">${P.face(n)}<p><b>${esc(no(n))}</b>　${h('advisor.namedBy', { list: P.list(by) })}</p></div>`).join('')}</div>` : ''}`;
    const said = a?.busy ? `<p>${P.busy(w('advisor.busy'))}</p>${a.slow ? `<p class="sub">${h('wait.slow')}</p>` : ''}` : a?.out ? `<p style="line-height:1.7">${P.tint(a.out.read)}</p>${a.out.suspects.length ? `<div class="ent">${a.out.suspects.map((x) => { const n = m.num(x.seat); return `<div class="row nw" style="padding:5px 0">${P.face(n)}<p><b>${esc(no(n))}</b>　${P.tint(x.why)}</p></div>`; }).join('')}</div>` : ''}<p style="padding:10px 0"><b>${h('advisor.tip')}</b>　${P.tint(a.out.tip)}</p>` : errKey ? `<p>${h(errKey)}</p>` : '';
    const askBtn = m.ui.canAdvise ? btn('advise', w(a?.out ? 'advisor.again' : 'advisor.ask'), { on: !a?.busy }) : '';
    const stopBtn = m.ui.party && a?.busy ? `<button class="btn stop" data-a="advstop">${ic('stop')}<span>${h('top.stop')}</span></button>` : '';
    const actions = askBtn && stopBtn ? `<div class="row" style="margin-top:8px">${askBtn}${stopBtn}</div>` : askBtn || stopBtn;
    return head(P, w('advisor.title'), w('advisor.sub')) + `<div class="pb">${said}${own}${actions}${m.ui.party && m.ui.canAdvise ? `<p class="sub" style="margin-top:6px">${h('advisor.selfPay')}</p>` : ''}</div>`;
  },
  // The author's DLC, drawn into #wf-dlc by community/dlc-manager (app.mjs).
  dlc: (m, P) => head(P, m.w('setup.castMore')) + `<div class="pb"><p class="sub">${P.h('setup.castMoreLead')}</p><div id="wf-dlc"></div></div>`,
  // Two pages of the same faces: who sits with the player, and who the player is.
  cast(m, P) {
    const { h } = P, w = m.w, c = ownCast(m), me = m.ui.castTab === 'me', packs = m.ui.packs ?? [];
    const cell = (p) => {
      const { name, img } = c.face(p), mine = p === c.mine, on = me ? mine : c.picks.includes(p), twin = c.clash.get(p.id), same = me && twin === c.mine ? null : twin;
      const tag = mine ? `<em class="you">${h('setup.castYouTag')}</em>` : c.picks.includes(p) ? '<em aria-hidden="true">✓</em>' : '';
      return `<button data-a="cpick" data-i="${p.id}" aria-pressed="${on}" ${same || (mine && !me) ? 'disabled' : ''}><i style="background-image:${img}"></i><span>${esc(name)}</span>${tag}${same ? `<small>${esc(w('setup.castSame', { name: c.face(same).name }))}</small>` : ''}</button>`;
    };
    const works = [['', w('setup.castOwn')], ...packs.map((k) => [k.id, k.work[m.lang] ?? k.work['zh-Hant']])];
    const group = ([from, name]) => `<h2 data-from="${from}">${esc(name)}</h2><div class="castlist">${c.people.filter((p) => p.from === from).map(cell).join('')}</div>`;
    const tab = (k, key) => `<button data-a="ctab" data-k="${k}" aria-pressed="${(me ? 'me' : '') === k}">${h(key)}</button>`;
    return `<div class="top">${head(P, w('setup.castChoose'), c.listCount, '', me ? '' : `<button class="btn" data-a="cclear" ${c.picks.length ? '' : 'disabled'}>${h('setup.castClear')}</button>`)}<div class="seg">${tab('', 'setup.castMates')}${tab('me', 'setup.castMine')}</div>${packs.length > 1 ? P.slider(`<div class="chips" data-row="jump">${works.map(([k, name]) => `<button class="jw" data-a="cjump" data-k="${k}">${esc(name)}</button>`).join('')}</div>`, 'works jump') : ''}</div>`
      + `<div class="pb">${me ? `<div class="row"><button class="btn ${c.mine ? '' : 'on'}" data-a="crand" aria-pressed="${!c.mine}">${h('setup.random')}</button></div>` : ''}${works.map(group).join('')}</div>`;
  },
  saves(m, P, sheet) {
    const whenOf = (s) => (s ? m.w({ d: 'saves.whenDay', n: 'saves.whenNight', e: 'saves.whenDayEnd' }[s.when], { day: s.day }) : '');
    const { h } = P, w = m.w, { del, ask } = sheet, u = m.ui.slots, full = u.unsaved, low = !full && u.low, dl = del || full || low;
    // Before another match opens. Without a slot for the one on the table, it says which match would be lost.
    const leave = (a, data) => (sheet.full
      ? `<div class="q"><p>${h('saves.askFull', { what: [u.here && w('role.name.' + u.here.role), whenOf(u.here)].filter(Boolean).join(w('common.listSep')) })}</p>${btn(a, w('saves.manage'), { cls: 'go all', data: `${data} data-k="del"`, on: !m.ui.savesBusy })}${btn(a, w(a === 'svnew' ? 'saves.dropNew' : 'saves.dropLoad'), { cls: 'all', data: `${data} data-k="drop"`, on: !m.ui.savesBusy })}${btn(a, w('common.cancel'), { cls: 'all', data: a === 'svnew' ? 'data-k="no"' : 'data-i=""' })}</div>`
      : `<div class="q"><p>${h(a === 'svnew' ? 'saves.askNew' : 'saves.askLoad')}</p>${btn(a, w('common.cancel'), { data: a === 'svnew' ? 'data-k="no"' : 'data-i=""' })}${btn(a, w(a === 'svnew' ? 'saves.new' : 'common.load'), { cls: 'go', data: `${data} data-k="yes"`, on: !m.ui.savesBusy })}</div>`);
    const row = (x) => {
      const s = readSaveName(x.label), when = whenOf(s);
      const kind = x.old || x.legacy ? w('saves.oldNote') + (x.takes > 1 ? w('saves.takes', { n: x.takes }) : '') : s ? w('saves.kindLevel', { n: s.players, level: w('setup.level' + cap(s.level)) }) : '', state = s?.state ? `<em class="${s.state === 'w' ? 'won' : ''}">${h({ w: 'saves.won', l: 'saves.lost', o: 'saves.outTag' }[s.state])}</em>` : '', kept = s?.kept && !x.current ? `<em>${h('saves.kept')}</em>` : '', on = ask === x.key, asking = on || sheet.load === x.key;
      const main = x.old || x.legacy ? h('saves.oldVersion') : s ? P.role(s.role) : x.label === LOBBY ? h('top.phaseSetup') : esc(x.label || w('saves.old'));
      const end = on ? `<div class="q"><p>${h('saves.askDelete')}</p>${btn('svask', w('saves.keep'), { data: 'data-i=""' })}${btn('svdel1', w('common.delete'), { cls: 'danger', data: `data-i="${x.key}"` })}</div>` : sheet.load === x.key ? leave('svload', `data-i="${x.key}"`) : x.current ? `<span class="sub">${h('saves.playing')}</span>` : dl ? btn('svask', w('common.delete'), { data: `data-i="${x.key}"`, on: !x.unsettled }) : x.old || x.legacy || x.newer ? '' : btn('svload', w('common.load'), { data: `data-i="${x.key}"`, on: !x.unsettled && !m.ui.savesBusy });
      return `<div class="sv${asking ? ' ask' : ''}${on || (asking && sheet.full) ? ' lose' : ''}"><img src="${m.artUrl('role-' + (s?.role ?? 'back'))}" alt=""><div class="i"><b>${main}${state}${kept}</b><p>${esc([kind, when].filter(Boolean).join(w('common.listSep')))}</p><p class="sub">${esc([x.old && x.label ? x.label : s ? w('role.youSit', { seat: w('common.seatNo', { n: s.seat }) }) : '', x.savedAt ? saveTime(x.savedAt, m.lang) : ''].filter(Boolean).join(w('common.listSep')))}</p></div>${end}</div>`;
    };
    const olds = u.rows.filter((x) => x.old || x.legacy), oldN = olds.reduce((n, x) => n + (x.takes ?? 1), 0), sure = ask === 'old';
    const oldBox = !olds.length || sheet.new ? '' : `<div class="sv${sure ? ' ask lose' : ''}"><div class="q"><p>${h(sure ? 'saves.oldAsk' : sheet.deal ? 'saves.oldFull' : 'saves.oldSome', { n: oldN })}</p>${sure
      ? btn('svask', w('saves.keep'), { data: 'data-i=""' }) + btn('svold', w(sheet.deal ? 'saves.oldYesDeal' : 'saves.oldYes'), { cls: 'danger', on: !m.ui.savesBusy })
      : btn('svask', w('saves.oldAll'), { cls: 'all', data: 'data-i="old"', on: !m.ui.savesBusy })}</div></div>`;
    return head(P, w('saves.title'), w(u.used >= u.total ? 'saves.full' : low ? 'saves.low' : 'saves.used', { used: u.used, total: u.total })) + (full ? `<div class="cue">${h('saves.notSaved')}</div>` : low ? `<div class="cue">${h('saves.lowCue')}</div>` : '') + (m.ui.savesNote ? `<div class="cue">${esc(m.ui.savesNote)}</div>` : '')
      + `<div class="pb">${oldBox}${full || low ? '' : `<div class="svh"><span class="sub">${h(dl ? 'saves.pickToDelete' : 'saves.loadHint')}</span><button class="btn" data-a="svdel" aria-pressed="${Boolean(dl)}">${h(dl ? 'common.finish' : 'saves.manage')}</button></div>`}${!m.ui.canSaveCopy ? '' : sheet.new ? `<div class="sv ask${sheet.full ? ' lose' : ''}">${leave('svnew', '')}</div>` : `<div class="row">${btn('svcopy', w('saves.copy'), { on: u.used < u.total && !m.ui.savesBusy })}${m.over ? '' : btn('svnew', w('saves.new'), { on: !m.ui.savesBusy })}</div>`}${u.rows.map(row).join('')}</div>`;
  },
  models(m, P) {
    const { h, no } = P, w = m.w, lobby = m.page.v === 'setup', l = lobby ? Array.from({ length: m.ui.setup.players - 1 }, (_, i) => i + 1) : m.all.filter((n) => n !== m.me);
    return head(P, w('menu.models'), w(!m.over && Object.keys(m.notes.labels ?? {}).length ? 'models.nightNote' : 'models.instantNote')) + `<div class="pb"><div class="row">${btn('mall', w('models.followAll'), { on: !m.ui.modelsBusy })}${btn('mrnd', w('models.shuffle'), { on: !m.ui.modelsBusy })}</div>${l.map((n) => `<div class="ent row nw">${lobby ? '' : P.face(n)}<span style="flex:1"><b>${lobby ? `AI ${n}` : esc(no(n))}</b><br><span class="sub">${esc((lobby ? m.ui.lobbyModel(n) : m.ui.modelName(n)) || w('models.followChat'))}</span></span>${btn('model', w('common.change'), { data: `data-n="${n}"` })}</div>`).join('')}</div>`;
  },
  skip(m, P) {
    const { no, name } = P, l = m.rows.filter((r) => m.ui.skipped.includes(r.i));
    return head(P, m.w('watch.skippedTitle'), m.w('watch.skippedSub', { day: m.day, n: l.length })) + `<div class="pb">${l.map((r) => `<div class="ent"><div class="row nw">${P.face(r.s)}<div><b>${esc(no(r.s))} ${esc(name(r.s))}</b><div class="tags">${P.tags(r)}</div></div></div><p style="margin-top:6px">${P.flat(r)}</p></div>`).join('')}</div>`;
  },
};
/** A panel by name: seat, src, rec, menu, adv, saves, models, skip. */
export const panelOf = (m, sheet) => W[sheet.k](m, parts(m), sheet);

/** The column beside the page when no panel was opened: what the page on screen calls for. */
export function sideOf(m, cur) {
  const P = parts(m), { h, no } = P, w = m.w, v = m.page.v, pin = m.ui.pin ?? 'seat', big = m.layout.big, set = (hot) => { m.ui.autoHot = hot; };
  m.ui.autoTable = false;
  if (pin === 'table' && !big) return `<div class="pb">${tableOf(m, P)}</div>`;
  if (pin === 'watch' && m.iAmOut) return `<div class="pb wb">${watchBody(m, P)}</div>`;
  if (cur.pick) {
    const n = m.ui.sel ?? m.tonight?.checked?.n ?? m.tonight?.witch?.victim, l = P.lines();
    return n ? W.seat(m, P, { n }) : `<div class="pb">${v === 'vote' && l.length && !m.layout.desk ? `<h2>${h('seat.yourLinesAll')}</h2>${P.lineList(l)}` : `<h2>${h('side.pickTitle')}</h2><p class="sub">${h('side.pickSub')}</p>`}</div>`;
  }
  if (v === 'read') { const t = m.row.sus; set(Boolean(t)); return W.seat(m, P, t ? { n: t, auto: t === m.me ? w('seat.autoSuspectsYou', { seat: no(m.row.s) }) : w('seat.autoSuspects', { seat: no(m.row.s), target: no(t) }) } : { n: m.row.s, auto: w('seat.autoSpeaking') }); }
  set(false);
  if (v === 'wait' && m.next) return W.seat(m, P, { n: m.next, auto: w('seat.autoNext') });
  if (v === 'compose' && P.about(m.me, m.day).length) { set(true); return W.seat(m, P, { n: m.me, t: 'b', auto: w('seat.autoReply') }); }
  // The table comes up by itself here, and its tab lights with it. Pressing Seats on this page (hold) keeps a seat up.
  if (m.rows.length && !m.night && !big && !m.ui.hold) { m.ui.autoTable = true; return `<div class="pb">${tableOf(m, P)}</div>`; }
  // Who only watches has no seat of their own to come back to.
  if (!m.me) return `<div class="pb"><h2>${h('side.pickTitle')}</h2><p class="sub">${h('side.pickSub')}</p></div>`;
  return W.seat(m, P, { n: m.me, auto: w('seat.yours') });
}
// The tab that says what sideOf just drew; a panel opened over it is a seat's.
export const tabOf = (m, sheet) => sheet ? 'seat' : m.ui.pin === 'watch' && !m.iAmOut ? 'seat' : m.ui.autoTable ? 'table' : m.ui.pin ?? 'seat';
export const sideTabs = (m, showing) => { const { h } = parts(m); return `<div class="sg" role="tablist">${[['seat', 'side.tabSeat'], ...(m.layout.big ? [] : [['table', 'records.tabTable']]), ...(m.iAmOut ? [['watch', 'watch.tab']] : [])].map(([k, t]) => `<button role="tab" data-a="pin" data-k="${k}" aria-selected="${showing === k}">${h(t)}</button>`).join('')}</div>`; };
