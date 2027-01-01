// The match page: a pure view (view.mjs) of what the player has read (model.mjs), the player's
// taps, and the loop that lets the AI seats play one page ahead. The rules are in rules.mjs.
// AI seats run through community/game-turn-ux; this page draws its own bar for trouble from that
// component's state (status.mjs), so the bar, the Stop button and the page never disagree.
import { makeWolf, PERSONAS, BOARDS, AI_CONTEXTS, ADVISOR, levelsFor, nightSteps, isWolf, current, autoMove, chooseOptions, aliveIds, advisorVars, boardOf, WOLF_TEAM, LIMITS, matchKey, stepFor, stepInfo } from './rules.mjs';
import { wolfLocale } from './copy.mjs';
import { asRead, factsOf, beatsOf, suspicion } from './facts.mjs';
import { startPages, unread, settle, forward, back, toLatest, mayRun, livePage, loadedPages, notEntered, nightLeft } from './pages.mjs';
import { absentMs, createNight, planNight, paceOf } from './night.mjs';
import { modelOf, pageOf, words, LOOKS } from './model.mjs';
import { statusOf, holds, haltOf, WHY, roomAiRow, roomSlowRow, slowAiDayTarget } from './status.mjs';
import { sameLine, heldLabels } from './line.mjs';
import { createTaking, stopHolds, stopNow } from './taking.mjs';
import { LONG_CHECK_S, SLOW_S, sinceSent } from './waiting.mjs';
import { saveName, readSaveName, keepPlan, keepThen, newThread, sameMatch, LOBBY, lowRoom } from './save-name.mjs';
import { oldSaves } from './old-saves.mjs';
import { readPacks, chosenPack, dressOf, dressKey, packJustOn, dlcWords, THEME_KEYS, MIX } from './packs.mjs';
import { peopleOf, pickedNow, seatTable, mixFrom, workOnScreen } from './own-cast.mjs';
import { packWatch } from './pack-watch.mjs';
import { createArrival, createKeeper } from './arrival.mjs';
import { screenOf, topBar, nextOf, padOf, lineBar, typingLine, dockOf, zoomOf, barOf, lockOf, panelOf, sideOf, sideTabs, tabOf, tableOf, waited, guideOf } from './view.mjs';
import { sentencesOf } from './talk.mjs';
import { blips } from './sound.mjs';
import { createParty, autoChoiceForTimeout, nightOf, renumber, HOLD_MS } from './party.mjs';
import css from './style.mjs';

const NOTES_KEY = 'wolf6:match', SETUP_KEY = 'wolf6:table', MUTE_KEY = 'wolf6:muted', FULL_KEY = 'wolf6:nofull';
const MAX_SLOTS = 8, TICK_MS = 200;
const MAX_SPEECH = LIMITS.playerSpeech;
// What the advisor is told a mark means.
const ADVISOR_TAG = { g: 'good', s: 'doubt', w: 'wolf', k: 'god' };
const store = {
  get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode */ } },
};
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// `load` gives a component by its manifest key; launch.mjs has them all before it calls this.
export async function play(sdk, manifest, load) {
  const lang = wolfLocale(sdk.user?.get?.()?.locale);
  const w = words(lang);
  // Why the chat has no records: the only thing that tells a visitor from a signed-in player whose chat did
  // not open. Read before the core listens to the chat, since the platform then says 'revoked' for both.
  let noChat = '';
  function seeChat() {
    let r; try { r = sdk.history?.capabilities?.()?.reason; } catch { /* the last known one stands */ }
    if (!r || r === 'revoked' || r === noChat) return false;
    noChat = r; return true;
  }
  seeChat();

  // ---- the frame. Regions are filled by paint(); the draft box is a node of its own that no
  // repaint touches, so words, caret and keyboard stay while the match moves on around it.
  const root = document.createElement('div');
  root.className = 'hr-card-wolf';
  root.lang = lang;
  root.innerHTML = `<div id="wf-app"><header id="wf-top"></header><section id="wf-scene" aria-hidden="true"></section><main id="wf-stage"></main><div id="wf-status"></div><div id="wf-pad" hidden><div id="wf-pt"></div><div class="pr"><textarea id="wf-ta" rows="1" maxlength="${MAX_SPEECH + 200}" enterkeyhint="enter" autocomplete="off"></textarea><div class="ps"><button id="wf-pb" class="btn"></button><span id="wf-cnt"></span></div></div><div id="wf-tam" aria-hidden="true"></div></div><div id="wf-actions"></div><aside id="wf-side"></aside><aside id="wf-tbl"></aside><nav id="wf-dock"></nav><div id="wf-qbar" role="group" hidden></div><div id="wf-kbl"></div><section id="wf-sheet" hidden></section><div id="wf-zoom" hidden></div><section id="wf-guide" role="dialog" hidden></section><div id="wf-lock"></div><div id="wf-toast" role="status" hidden></div></div><div id="wf-say" aria-live="polite"></div>`;
  // Made here, not written in the markup: the platform takes a style tag out of the card's text, also
  // out of a string in its script.
  root.prepend(Object.assign(document.createElement('style'), { textContent: css }));
  const host = sdk.stage.el();
  host.replaceChildren(root);
  const $ = (id) => root.querySelector('#wf-' + id);
  const box = { top: $('top'), scene: $('scene'), stage: $('stage'), side: $('side'), tbl: $('tbl'), status: $('status'), actions: $('actions'), dock: $('dock'), sheet: $('sheet'), zoom: $('zoom'), guide: $('guide'), lock: $('lock'), pt: $('pt'), qbar: $('qbar'), kbl: $('kbl') };
  const app = $('app'), pad = $('pad'), ta = $('ta'), cnt = $('cnt'), padBtn = $('pb'), mirror = $('tam'), toastBox = $('toast');
  box.dock.setAttribute('aria-label', w('dock.aria'));
  box.side.setAttribute('aria-label', w('side.recordsAria'));
  box.qbar.setAttribute('aria-label', w('pad.lineAria'));

  const [core, { createBarrier }, T, { createTurnUx, TURN_TEXT, turnLocale }, { createRoster }, { createDlcManager }] = ['core', 'barrier', 'multi-context-table', 'game-turn-ux', 'ai-player-roster', 'dlc-manager'].map(load);
  const def = makeWolf(T);
  const seed = () => 'wolf6:' + Date.now();
  const game = core.createGame(def, sdk, { assetManifest: manifest, seed: seed(), slots: { label: (s) => nameSave(s), max: MAX_SLOTS } });

  // ---- what is not game state
  const blank = (runId) => ({ runId, marks: {}, memo: {}, lines: [], draft: '', guesses: [], peek: false, pages: null, night: null, queued: undefined, ran: undefined, labels: {}, showMarks: true, pace: [], pack: 0 });
  let notes = blank(null), p = startPages();
  // Which way of playing this match is on the table (save-name.mjs). opening: what the save being
  // loaded says of itself, until its match is on the page. opened: the save last loaded, as it was.
  let thread = '', opening = null, opened = null;
  const ui = { sel: null, open: new Set(), pin: 'seat', sheet: null, guess: [], setup: { players: 9, level: 'standard', prefer: 'random', advisor: true, ...store.get(SETUP_KEY) } };
  if (!BOARDS[ui.setup.players]) ui.setup.players = 9;
  if (!BOARDS[ui.setup.players][ui.setup.level]) ui.setup.level = levelsFor(ui.setup.players).at(-1);
  if (!boardOf(ui.setup.players, ui.setup.level)[ui.setup.prefer]) ui.setup.prefer = 'random';
  // The character packs the player has on: their rules ran before this program (packs.mjs).
  const { packs, bad: badPacks } = readPacks(window.__wolf6Packs);
  for (const x of badPacks) console.warn('Werewolf character pack', x.id, x.why, x.at);
  const packNow = () => packs.find((x) => x.id === chosenPack(packs, ui.setup.pack)) ?? null;
  // The cast the player picks, which needs a pack too: without one the setup page has no row for it.
  const mixNow = () => packs.length > 0 && ui.setup.pack === MIX;
  const everyone = peopleOf(packs, PERSONAS), castAt = {}; // castAt: how far each page of the list was scrolled
  // The author's DLC, listed on the setup page (community/dlc-manager). It is offered there alone: a
  // switch loads the page again, and in a match the platform refuses it while an AI answers.
  // What is set up goes along with the reload, and a pack just turned on is the one picked after it,
  // unless the player is picking people one by one.
  let moreCast = false, dlcSlot = null, dlcGone = null, turningOn = false;
  const dlc = createDlcManager({
    sdk, locale: lang, words: dlcWords,
    beforeReload: ({ on }) => { turningOn = on; store.set(SETUP_KEY, { ...ui.setup, prefer: 'random' }); return s0().phase === 'lobby' || game.save.checkpoint(); },
    // The table goes in the note too: either store may be closed to the page.
    screen: () => ({ on: turningOn, setup: ui.setup, mix: Boolean(mixNow()), packs: packs.map((x) => x.id) }),
    onResume: (was) => {
      if (s0().phase !== 'lobby') return;
      Object.assign(ui.setup, was?.setup); fixPrefer();
      const now = packJustOn(packs, was);
      if (now && !was.mix) { ui.setup.pack = now.id; toast(w('setup.castNow', { name: now.work[lang] ?? now.work['zh-Hant'] })); mark(); } else openSheet({ k: 'dlc' });
    },
  });
  // Known once the list has been read; while it is read again the button stays as it was.
  dlc.subscribe((x) => { const now = x.phase === 'ready' ? x.items.length > 0 : x.phase === 'unsupported' ? false : moreCast; if (now !== moreCast) { moreCast = now; mark(); } });
  // The list is a node of the component's own: it is put in when its sheet is drawn, and taken out with it.
  function dlcList() {
    const slot = root.querySelector('#wf-dlc');
    if (slot === dlcSlot) return;
    dlcGone?.(); dlcSlot = slot; dlcGone = slot ? dlc.render(slot, { heading: false }) : null;
  }
  const packNotes = [...new Set(badPacks.filter((x) => x.why !== 'theme').map((x) => (x.why === 'newer' ? 'setup.packNewer' : 'setup.packBroken')))];
  const lost = new Set(); // backgrounds of a pack that did not load: the page shows its own instead
  let layout = { side: false, desk: false, big: false, strip: true };
  let booted = false, busy = false, gen = 0, dirty = true, roleUp = false, night = null, paused = false, fast = null;
  let watch = { key: '', since: 0 }, idleSince = 0, refusal = null, switched = 0, resumed = null;
  let switchedModel = false, picking = false, modelsBusy = false, advice = null, shownModels = {}, savesBusy = false, savesNote = '', updated = false, unlinked = false, packsMoved = false, line = null;
  let newPage = null, lastLive = null; // what came while the player was typing (see follow), and the page it waits behind
  const arrival = createArrival(); let here = null; // the cover after a change of chat, and the chat on screen
  let room = { low: false, asked: false }; // the store may not hold this match to its end
  let muted = Boolean(store.get(MUTE_KEY)), explodeWaits = false, freedRetry = false, more = false;
  let clock = 0, clockAt = Date.now(); // stops while the player's stop holds
  const sound = blips();
  const juice = (key) => { if (!muted) sound.play(key); };
  const mark = () => { dirty = true; };
  // Friends at the table (party.mjs), or null: without rooms on the platform it is never made. While
  // on, the match is the room's, as this player may see it, and nothing of this chat's own match runs:
  // no AI of this page, no saves, no night clock, no barrier.
  let party = null, sending = false, turnedAt = 0, lastLeft = null, lastTimeoutSeq = 0, lastAutoKey = '', endShown = false;
  const together = () => Boolean(party?.on);
  const emptyTable = def.initial('party');
  const s0 = () => (together() ? party.view ?? emptyTable : game.state);
  const runOf = (s) => (together() ? s.table.runId : matchKey(T, s));
  const notesKey = () => (together() ? `${NOTES_KEY}:${party.self}` : NOTES_KEY);
  const num = (id) => s0().seats.indexOf(id) + 1;
  const seatId = (n) => s0().seats[n - 1];
  const me = () => s0().human;
  const saveNotes = (key = notesKey()) => { notes.pages = p; notes.night = night ? { day: night.day, own: night.own, ...night.clock.keep() } : null; store.set(key, notes); };
  function loadNotesFor(runId, key) {
    const saved = store.get(key);
    notes = saved?.runId === runId ? { ...blank(runId), ...saved } : { ...blank(runId), showMarks: saved?.showMarks !== false };
    if (ta.value !== notes.draft) ta.value = notes.draft;
    showModels(); // a label kept secret in one match says nothing about the next
  }
  function loadNotes() { loadNotesFor(runOf(s0()), notesKey()); }

  const rowNow = () => game.slots?.list().find((x) => x.current) ?? null;
  const onPage = (s) => notes.runId === matchKey(T, s) && !arrival.on;
  // The thread of the match s and whether the player stopped it. The core may write a save before the
  // page has the match: then its last name and this device's note tell, or that write would lose both.
  function marksOf(s) {
    if (opening) { // its match is known once it is read: a save the game kept goes on as its thread, any other starts one
      const match = matchKey(T, s);
      return { thread: sameMatch(opening.kept, match) ? opening.kept : (opening.fresh[match] ??= newThread(match)), stopped: opening.stopped };
    }
    if (onPage(s)) return { thread, stopped: Boolean(notes.stopped) };
    const row = rowNow(), name = readSaveName(row?.label), label = name?.thread ? name : null, kept = store.get(NOTES_KEY);
    const mine = kept?.runId === matchKey(T, s) && !(kept.thread && label && kept.thread !== label.thread);
    return { thread: label?.thread ?? '', stopped: stopNow({ note: mine ? { on: Boolean(kept.stopped), when: kept.stopWhen ?? 0 } : null, label, savedAt: row?.savedAt }) };
  }

  // A save is named from what the player has read, so it never tells more than the page does.
  function nameSave(s, more) {
    if (s.phase === 'lobby') return LOBBY;
    const over = s.phase === 'end' && p.at === 'live' && !night && unread(s, p) === 0, f = factsOf(s, p.seen, { over });
    const won = isWolf(s.secret.roles[s.human]) === (s.winner === 'wolf');
    const dark = Boolean(night) || (s.phase === 'night' && unread(s, p) === 0);
    return saveName({ players: s.n, level: s.level, role: f.role, seat: s.seats.indexOf(s.human) + 1, day: f.day || s.day, when: over ? 'e' : dark ? 'n' : 'd', state: over ? (won ? 'w' : 'l') : f.iAmOut ? 'o' : '', ...marksOf(s), ...more });
  }

  // ---- the seats' models (community/ai-player-roster keeps them per seat on the platform)
  const roster = createRoster({ sdk, locale: lang, container: root, requiresTools: true, allowSpectate: false, minPlayers: 1, maxPlayers: AI_CONTEXTS.length, defaultActiveBots: AI_CONTEXTS.length,
    slots: AI_CONTEXTS.map((id) => ({ seatId: id, contextId: id, allowHuman: false })), personas: [], onChange: () => { if (!dark()) showModels(); mark(); } });
  sdk.on('dispose', () => roster.unmount());
  const rosterSeat = (ctx) => roster.getState().seats.find((x) => x.seatId === ctx) ?? null;
  const fullName = (x) => (x?.modelName ? (x.modelLane ? `${x.modelName} · ${x.modelLane}` : x.modelName) : '');
  const labelOf = (x) => (x.modelId && x.modelName ? { full: fullName(x) } : null);
  // The model each seat is listed with (the models panel). A seat switched at night, or while its choice is a secret, keeps
  // its old name to the end of the match (notes.labels): a new one, even at dawn, tells who failed.
  function showModels() {
    shownModels = {};
    for (const x of roster.getState().seats) {
      const kept = inPlay() && s0().phase !== 'end' ? notes.labels[x.seatId] : undefined, label = kept === undefined ? labelOf(x) : kept;
      if (label) shownModels[x.seatId] = label;
    }
  }
  const dark = () => s0().phase === 'night' || Boolean(night);
  void roster.syncFromHost().then(() => { showModels(); mark(); }).catch(() => {});

  // ---- AI turns
  const taking = createTaking();
  let checkAt = 0; // since when the check on its way has run, 0 without one
  let soonTill = 0; // until when an unsure step of this browser is about to be checked by the component itself
  const checkSoon = () => Date.now() < soonTill && turnUx.getState().status === 'needs_reconcile' && Boolean(game.turn.pending?.()?.own);
  // A check that begins by itself just after the player stopped: the call it takes back is stopped too.
  const holdBack = (state) => { if (paused && state.status === 'running' && !state.stopping) turnUx.stop(); };
  const turnUx = createTurnUx({ game, sdk, locale: lang, barrier: true, dismissible: false, onStatusChange: (state) => { holdBack(state); if (paused && state.status !== 'running') storeStop(); taking.see(state.status); checkAt = taking.on ? checkAt || Date.now() : 0; mark(); }, onSwitchModel: async () => { switchedModel = await pickSeatModel(); },
    seatModel: (state) => { const step = state?.error?.step; const x = rosterSeat(stepInfo(step)?.ctx); return x?.modelId ? fullName(x) : x?.modelName ? `${x.modelName} (follows the chat model)` : ''; } });
  sdk.on('dispose', () => turnUx.dispose());
  const live = () => game.capabilities.contexts && game.capabilities.saves;
  const HELD = ['needs_reconcile', 'locked', 'rate_limited', 'failed_uncharged', 'failed_charged', 'insufficient', 'tool_unsupported'];
  const held = () => HELD.includes(turnUx.getState().status);
  const inFlight = () => !together() && (busy || turnUx.getState().status === 'running');
  const failedCtx = () => stepInfo(game.turn.retryable?.()?.steps?.[0]?.step ?? turnUx.getState().error?.step)?.ctx ?? null;
  const seatOfCtx = (ctx) => s0().seats.find((id) => s0().ctx[id] === ctx) ?? null;
  // Votes, the election and the pack's picks go out as one plan for the seats up to the player's
  // turn, at most four: a plan's admission holds every seat's worst case at once.
  function batch(a) {
    const s = s0(), list = a.kind === 'vote' || a.kind === 'run' ? s.step.order.slice(s.step.at) : a.kind === 'night' && s.night.step === 'wolves' ? s.secret.pending : [a.seat];
    const out = [];
    for (const id of list) { if (id === me() || out.length >= 4) break; out.push(id); }
    return out.length ? out : [a.seat];
  }
  async function aiTurn(a) {
    const my = gen;
    if (s0().table.activeSeat !== a.seat) {
      const bound = game.dispatch('begin_turn', { seatId: a.seat }, { source: 'system' });
      if (!bound.ok) {
        // The core refuses while a restore runs or once the conversation needs restoring.
        const why = String(bound.error?.message ?? bound.error ?? '');
        if (refusal !== why) console.warn('AI seat could not start', why);
        refusal = why;
        if (/new game/i.test(why) && !barrier.restoreOffered) barrier.offerRestore();
        return;
      }
    }
    refusal = null;
    if (live()) {
      const table = T.attachTable(s0().table), at = Date.now(), seats = batch(a);
      // Night steps carry no actor label: nothing on the page may say who acts in secret.
      const steps = seats.map((id) => ({ ...table.buildTurnStep(id, { step: stepFor(s0(), id) }), actorLabel: s0().phase === 'night' ? undefined : w('common.seatNo', { n: num(id) }) }));
      const r = await turnUx.execute(steps).catch((e) => { console.warn('AI seat turn did not run', e?.message || e); return null; });
      if (r && (a.kind === 'vote' || a.kind === 'run') && !held()) timed([{ n: seats.length, ms: Date.now() - at }]);
      return;
    }
    // Without AI contexts (a local preview) every seat plays its rule-book move.
    await wait(300);
    if (my === gen && s0().table.activeSeat === a.seat) { const m = autoMove(s0()); if (m) game.dispatch(m.name, m.args, { source: 'system' }); }
  }
  const blocked = () => !booted || barrier.blocked || arrival.on || picking || Boolean(game.locked) || held() || turnUx.getState().status === 'running' || Boolean(advice?.busy) || savesBusy;
  const ready = () => !roleUp && mayRun(s0(), p, { paused, fast: Boolean(fast) });
  async function drive() {
    if (busy || blocked() || keeper.lost || explodeWaits || !ready()) return;
    const a = current(s0());
    if (s0().phase === 'night' && !night) return;
    busy = true;
    // With every place taken the core refuses the step unsent, and the bar says so.
    try { if (room.none || await keeper.ready()) await aiTurn(a); } finally { busy = false; mark(); }
  }

  // Times the player has seen go by, which later nights are planned from.
  const timed = (list) => { notes.pace = [...(notes.pace ?? []), ...list].slice(-30); saveNotes(); };

  // ---- the loop
  const inPlay = () => ['night', 'day', 'end'].includes(s0().phase);
  function beginNight(kept) {
    const s = s0(), order = nightSteps(s.n, s.level), role = s.secret.roles[me()];
    const step = !aliveIds(s).includes(me()) ? null : isWolf(role) ? 'wolves' : order.includes(role) ? role : null;
    const wolves = WOLF_TEAM.reduce((a, r) => a + (boardOf(s.n, s.level)[r] ?? 0), 0);
    const seen = notes.pace ?? [], pace = paceOf(seen), { roles, potions } = s.secret;
    // The seats nobody asks tonight, as the rules skip them: only how long dawn may wait depends on it.
    const absent = { wolves: wolves - aliveIds(s).filter((id) => isWolf(roles[id])).length, parts: order.filter((r) => r !== 'wolves' && r !== step && !aliveIds(s).some((id) => roles[id] === r && (r !== 'witch' || potions.save || potions.poison))).length };
    const day = kept?.day ?? s.day, own = kept ? kept.own : step;
    night = { day, own, acked: false, clock: createNight({ plan: kept?.plan ?? planNight({ order, wolves, pace, pack: notes.pack, random: Math.random }),
      absent: kept ? kept.absent ?? 0 : absentMs(absent, pace, Math.random), at: kept?.at ?? 0, own, now: clock, follow: day === 1, resumed: Boolean(kept) }) };
    Object.assign(ui, { sel: null, potion: undefined, packSay: '', signal: null });
    if (!kept) juice('night:start');
    saveNotes(); mark();
  }
  // The night waits while the player still reads what their own part brought.
  function ownResult() {
    const s = s0();
    if (night.own === 'seer') return s.secret.checks.some((c) => c.night === night.day && c.seer === me());
    if (night.own === 'wolves') return s.table.events.some((e) => e.round === night.day && e.channel === 'wolves' && e.action?.kind === 'attack');
    return false;
  }
  function runNight() {
    const s = s0(), plan = night.clock.keep().plan.map((x) => x.step);
    // A seat deciding its shot in the night comes after everyone's part of that step and before the
    // next one: the player's own part is over, and the page says nothing of it.
    const engine = s.phase === 'night' && s.day === night.day ? plan.indexOf(s.night.step) + (current(s)?.kind === 'choose' ? 0.5 : 0) : plan.length;
    const step = night.clock.view().step;
    if (night.clock.tick(clock, { engine, holding: !night.acked && ownResult(), fast: fast === 'dawn', alive: fast === 'dawn' && !factsOf(s, p.seen).out.some((d) => d.seat === me()) })) { mark(); if (night.clock.view().step !== step) saveNotes(); }
    // The player's part of the night takes the draft's place: it waits for them to stop typing too.
    if (night.clock.view().mine && !night.open) { if (typing()) { if (!night.hold) mark(); night.hold = true; } else if (!night.hold) night.open = true; }
    if (!night.clock.view().over) return;
    if (night.done) return;
    if (typing()) { night.done = true; mark(); return; }
    endNight();
  }
  function endNight() {
    const s = s0();
    const took = night.clock.took();
    night = null; fast = null;
    notes.pack = took.find((x) => x.step === 'wolves')?.ms ?? notes.pack;
    if (took.length) timed(took.filter((x) => x.step !== 'wolves').map((x) => ({ n: 1, ms: x.ms })));
    const dawn = beatsOf(s).find((e) => e.seq > p.seen && e.action?.kind === 'dawn');
    if (dawn) juice(dawn.action.meta.out.length ? 'dawn:death' : 'dawn:safe');
    void game.save.checkpoint().catch(() => {});
    mark();
  }
  // The page turns by itself only when nobody is typing: words half written must not have the
  // speech they answer pulled away. What came meanwhile waits behind the Next button.
  function follow() {
    const s = s0(), to = settle(s, p);
    if (to === p) { if (p.at === 'live' && !night) lastLive = pageOf(s, p); return; }
    if (newPage) return;
    if (typing() && p.at === 'live' && to.at !== 'live' && lastLive) {
      const e = beatsOf(s).find((x) => x.seq === to.at);
      newPage = { page: lastLive, seat: e.kind === 'speech' || e.kind === 'pass' ? num(e.speaker) : 0 };
      mark(); return;
    }
    turnTo(to);
  }
  function turnTo(next) {
    if (next === p) return;
    newPage = null;
    const to = next.at;
    p = next; ui.sel = null; ui.explodeAsk = false; showLine(null);
    const e = to === 'live' ? null : beatsOf(s0()).find((x) => x.seq === to), k = e?.action?.kind;
    if (e && ['explode', 'shot', 'claw'].includes(k)) juice(k); else if (e?.action?.meta?.why && ['exile', 'tie', 'sheriff', 'badge-lost'].includes(k)) juice('vote:reveal');
    turnedAt = Date.now();
    if (to === 'live' && s0().phase === 'end' && !night) { juice('match:end'); if (!together()) void game.save.checkpoint().catch(() => {}); }
    saveNotes(); mark();
  }
  // The platform's bubble counts the calls under way: at night when it shows, for how long and with
  // what number tells who is alive and what was done. The page has its own stop key, always there.
  // Said once per page, when the platform can do it: that may be told a while after the page opens.
  let bubbleOff = false;
  function hideBubble() {
    if (bubbleOff || !sdk.capabilities?.().runningBubble) return;
    bubbleOff = true;
    sdk.context.showRunning(false).catch((e) => console.warn('The running bubble stays', e?.code || e?.message || e));
  }
  function tick() {
    if (!booted) return;
    const now = Date.now(), s = s0();
    hideBubble(); onFull();
    if (!party && sdk.capabilities?.().rooms) openParty();
    if (together()) { partyTick(now); return; }
    if (seeChat()) mark();
    link();
    // The core stored the match after all (its chat could be read again): it goes on by itself.
    if (keeper.lost && game.slots?.list().some((x) => x.current)) { slotsSeen = null; keeper.retry(); mark(); }
    if (!paused && !barrier.blocked && !held()) clock += now - clockAt;
    clockAt = now;
    if (inPlay() && !roleUp) {
      if (!night && s.phase === 'night' && p.at === 'live' && unread(s, p) === 0) beginNight();
      if (night) runNight();
      if (!night) {
        if (fast === 'vote') {
          const stop = beatsOf(s).find((e) => e.seq > p.seen && e.kind !== 'speech' && e.kind !== 'pass');
          if (stop) { fast = null; endSkip(stop.seq); turnTo({ seen: stop.seq, at: stop.seq }); }
          else if (s.step?.kind === 'vote' || s.phase !== 'day') { fast = null; endSkip(Infinity); turnTo(toLatest(s, p)); }
          else turnTo(settle(s, p, { fast: true }));
        } else follow();
      }
    }
    // A vote chosen before the player's turn came is cast the moment it does.
    const a = current(s);
    if (a?.seat === me() && a.kind === 'vote' && notes.queued && notes.queued.open === s.step.open && !inFlight() && !game.locked) {
      const target = notes.queued.n;
      act('vote', { target: target ? seatId(target) : null });
    }
    if (explodeWaits && !inFlight()) { explodeWaits = false; if (canExplode()) act('explode', {}); }
    const key = a && a.seat !== me() ? `${s.table.nextSeq}|${a.seat}|${a.kind}` : '';
    watch = sinceSent(watch, key, clock, inFlight());
    if (!inPlay() || roleUp || !ready() || inFlight() || blocked()) idleSince = clock; else if (clock - idleSince > 60000) mark();
    if ((game.locked ?? null) !== (ui.locked ?? null)) { ui.locked = game.locked ?? null; mark(); }
    if (switched && now - switched > 8000) { switched = 0; mark(); }
    if (soonTill && now >= soonTill) { soonTill = 0; mark(); }
    if (checkAt && now - checkAt >= LONG_CHECK_S * 1000 && bar && !bar.main) mark();
    void drive();
    if (dirty) paint(); else paintClock();
  }
  let skipFrom = null;
  function endSkip(upTo) {
    const s = s0();
    ui.skipped = skipFrom === null ? [] : beatsOf(s).filter((e) => e.seq > skipFrom && e.seq <= upTo && e.kind === 'speech').map((e) => e.seq);
    skipFrom = null;
  }

  // ---- the player's moves
  const myTurn = (kind) => { if (together()) return s0().myTurn?.kind === kind; const a = current(s0()); return a?.seat === me() && a.kind === kind; };
  const canExplode = () => { const s = s0(); return inPlay() && s.step?.kind === 'speak' && s.step.why !== 'last' && isWolf(s.secret.roles[me()]) && aliveIds(s).includes(me()); };
  function act(cmd, args) {
    if (together()) return tell(cmd, args);
    const r = game.dispatch(cmd, args, { source: 'player' });
    if (r.ok) { ui.sel = null; if (cmd === 'vote') { notes.queued = undefined; saveNotes(); juice('vote:placed'); } turnUx.refresh(); } else console.warn('Move refused', cmd, r.error?.message ?? r.error);
    mark();
    return r.ok;
  }
  function deal() {
    // While the match before is still being written, a deal would be undone by newGame()'s end.
    if (game.locked || inFlight() || starting) return;
    if (unlinked) return;
    // Every slot taken (older versions' saves count too): deleting one comes first.
    const rows = slotRows(), usage = slotUsage(), own = rows.find((x) => x.current);
    if (!own && usage.used >= usage.total) { const old = rows.some(isOld); savesNote = old ? '' : w('saves.fullFirst'); openSheet({ k: 'saves', del: true, deal: old }); return; }
    enterFull();
    store.set(SETUP_KEY, { ...ui.setup, prefer: 'random' });
    const { players, level, prefer } = ui.setup;
    const pack = packNow(), table = mixNow() ? seatTable(everyone, { ...ui.setup, n: players }) : null;
    if (!act('deal', { players, level, prefer, lang, ...(table ? { mix: mixFrom(packs, table.ids, table.mine) } : pack ? { pack } : {}) })) return;
    juice('card:flip');
    p = startPages(); night = null; newPage = null; lastLive = null; room = { low: false, asked: false }; hold(false); fast = null; roleUp = true; updated = false; advice = null; resumed = null;
    thread = newThread(matchKey(T, s0())); notes = { ...blank(matchKey(T, s0())), showMarks: notes.showMarks, thread }; ta.value = ''; ta.blur();
    Object.assign(ui, { sheet: null, sel: null, guess: [], skipped: [], open: new Set(), pin: 'seat', mind: 0 });
    saveNotes();
    void game.save.checkpoint().catch(() => {});
  }
  function confirmPick() {
    const m = model(), v = m.page.v, n = ui.sel, target = n ? seatId(n) : null;
    if (v === 'vote') { if (!n) return; notes.queued = { open: s0().step.open, n }; saveNotes(); if (myTurn('vote') && !inFlight()) act('vote', { target }); ui.sel = null; mark(); return; }
    if (v === 'pick') { if (n) act('choose', { target }); return; }
    if (v !== 'night') return;
    const step = m.tonight.step;
    if (step === 'witch') { const use = ui.potion ?? (m.tonight.witch.save ? 'save' : 'none'); if (use === 'poison' && !n) return; act('night_choice', { use: use === 'none' ? 'pass' : use, target: use === 'poison' ? target : use === 'save' ? seatId(m.tonight.witch.victim) : null }); return; }
    if (!n) return;
    if (step === 'wolves') {
      const say = (root.querySelector('#wf-packsay')?.value ?? '').trim().slice(0, LIMITS.say);
      if (ui.signal && !m.tonight.signalled) { if (together()) void party.act('signal', { key: ui.signal }).catch(() => {}); else game.dispatch('signal', { key: ui.signal }, { source: 'player' }); }
      act('night_choice', { use: 'kill', target, ...(say ? { say } : {}) });
    } else act('night_choice', { use: step === 'guard' ? 'guard' : 'check', target });
  }
  function skipPick() {
    const v = model().page.v;
    if (v === 'vote') { notes.queued = { open: s0().step.open, n: 0 }; saveNotes(); if (myTurn('vote') && !inFlight()) act('vote', { target: null }); mark(); }
    else if (v === 'pick') act('choose', { target: null });
    else if (v === 'night') act('night_choice', { use: 'pass', target: null });
  }
  // ---- the draft box. Its text is the player's: the page only adds a quote or a quick line where
  // the caret is, and empties it once it is sent. Enter is a new line, never a send.
  let ime = false, imeQueue = '', padNow = { on: false }, toolsOpen = false, lineTimer = 0, addedUntil = 0;
  const typing = () => document.activeElement === ta && !pad.hidden;
  function send() {
    if (ime) return;
    const text = ta.value.trim();
    if (!text) { ta.focus(); toast(w('compose.writeFirst')); return; }
    if (text.length > MAX_SPEECH) { count(); return; }
    if (!myTurn('speak') || inFlight() || !act('speak', { text })) return;
    ta.value = ''; notes.draft = ''; ta.blur(); saveNotes(); count();
  }
  const quoteOf = (x) => w('compose.quoteInsert', { seat: w('common.seatNo', { n: x.s }), text: x.q.trim().replace(/[。！？.!?]+$/, '').replace(/「/g, '『').replace(/」/g, '』') });
  // A word being composed (Chinese, Japanese, Korean) would be lost to an insertion: it waits.
  function put(text) {
    if (ime) { imeQueue += text; return; }
    ta.setRangeText(text, ta.selectionStart, ta.selectionEnd, 'end');
    notes.draft = ta.value; saveNotes(); count(); grow();
    if (ta.selectionEnd >= ta.value.length) ta.scrollTop = ta.scrollHeight;
  }
  function count() {
    const n = ta.value.length;
    cnt.textContent = !padNow.my ? '' : n > MAX_SPEECH ? w('pad.over', { n: n - MAX_SPEECH }) : `${n}／${MAX_SPEECH}`;
    cnt.classList.toggle('hot', n > MAX_SPEECH);
  }
  // As tall as its words, up to what the screen can spare. A hidden copy is measured, so the box
  // itself is never reset while a word is being composed.
  function grow() {
    if (!ta.offsetWidth) return;
    mirror.style.width = ta.clientWidth + 'px'; mirror.textContent = ta.value + '\u200b';
    const LINE = 24, H = root.clientHeight, lines = Math.max(1, Math.round(mirror.scrollHeight / LINE)), my = padNow.my, on = typing();
    const { side, desk, strip } = layout, kb = root.classList.contains('kb');
    const lo = kb || (!strip && !side) ? 1 : desk || my || (side && H >= 620) ? 2 : 1;
    const hi = kb ? (H >= 360 ? 3 : 2) : desk ? (my ? 7 : 5) : side ? (on ? 5 : H < 620 ? 2 : 3) : !strip ? 2 : my || on ? (H > 600 ? 4 : 3) : 2;
    ta.style.height = Math.min(hi, Math.max(lo, lines)) * LINE + 20 + 'px';
  }
  function paintPad(m) {
    padNow = padOf(m, cur, { tools: toolsOpen });
    if (pad.hidden === padNow.on) pad.hidden = !padNow.on;
    root.classList.toggle('turn', padNow.my);
    if (!padNow.on) { showLine(null); fill('pt', ''); return; }
    if (ta.placeholder !== padNow.hint) ta.placeholder = padNow.hint;
    if (ta.getAttribute('aria-label') !== padNow.label) ta.setAttribute('aria-label', padNow.label);
    const a = padNow.my ? 'send' : 'tools';
    if (padBtn.dataset.a !== a || padBtn.textContent !== padNow.button) { padBtn.dataset.a = a; padBtn.className = 'btn' + (padNow.my ? ' go' : ''); padBtn.textContent = padNow.button; }
    if (padNow.my) padBtn.removeAttribute('aria-expanded'); else padBtn.setAttribute('aria-expanded', String(toolsOpen));
    const x = box.pt.querySelector('.chips')?.scrollLeft ?? 0;
    if (fill('pt', padNow.tools) && x) { const c = box.pt.querySelector('.chips'); if (c) c.scrollLeft = x; }
    padBtn.disabled = together() && padNow.my && (sending || !party.online);
    count(); grow();
  }
  // The bar beside the sentence just underlined. line: { i, k } or null.
  function showLine(line, added = false) {
    clearTimeout(lineTimer);
    ui.line = line ? `${line.i}:${line.k}` : null;
    if (!line && !added) { box.qbar.hidden = true; return; }
    box.qbar.innerHTML = lineBar(shown, line, added);
    const at = line && box.stage.querySelector(`.s[data-i="${line.i}"][data-k="${line.k}"]`)?.getBoundingClientRect(), view = box.stage.getBoundingClientRect();
    const up = Boolean(at) && at.bottom > view.bottom - 58 && at.top > view.top + 58;
    box.qbar.classList.toggle('up', up); box.qbar.style.marginTop = up ? (box.stage.querySelector('.band')?.offsetHeight ?? 0) + 6 + 'px' : '';
    box.qbar.hidden = false;
    lineTimer = setTimeout(() => { showLine(null); mark(); }, added ? 1600 : 8000);
  }
  // ---- the phone keyboard. The platform shrinks the page to what is still visible,
  // so a sudden loss of height while typing means a keyboard.
  let openH = 0, kbBack = null, userMoved = false;
  const topLine = () => { const t = box.stage.getBoundingClientRect().top; return [...box.stage.querySelectorAll('.speech .s,.wrap>*,.after>*')].find((e) => e.getBoundingClientRect().bottom > t + 4) ?? null; };
  function keyboard() {
    const W = root.clientWidth, H = root.clientHeight;
    if (!H || !shown) return;
    if (!typing()) openH = H;
    const on = typing() && ((H < openH - 120 && H < 560) || (!layout.desk && H < 430) || (W >= 600 && W < 760 && H < 560));
    if (on === root.classList.contains('kb')) return;
    const m = box.stage, top = () => m.getBoundingClientRect().top, e = topLine(), off = e ? e.getBoundingClientRect().top - top() : 0, y = m.scrollTop;
    if (on) toolsOpen = false;
    root.classList.toggle('kb', on);
    paintPad(shown); paintTyping();
    if (on) { if (e) m.scrollTop += e.getBoundingClientRect().top - top() - Math.min(Math.max(0, off), 8); kbBack = { y, e, W }; userMoved = false; }
    else {
      if (kbBack && !userMoved && kbBack.W === W && kbBack.e?.isConnected) m.scrollTop = kbBack.y; else if (e) m.scrollTop += e.getBoundingClientRect().top - top() - off;
      kbBack = null;
    }
  }
  function paintTyping() {
    if (!root.classList.contains('kb')) return;
    const x = typingLine(shown, cur, bar, nextOf(shown, cur, bar), { n: ta.value.length, over: ta.value.length - MAX_SPEECH, max: MAX_SPEECH });
    const t = box.stage.getBoundingClientRect().top;
    if (!fill('kbl', x.h)) return;
    box.kbl.className = x.bad ? 'bad' : ''; root.classList.toggle('kgo', x.go);
    if (box.stage.scrollTop > 2) box.stage.scrollTop += box.stage.getBoundingClientRect().top - t;
  }

  // The advisor's own context reads only what the player's seat can see. It is asked when the
  // player presses for it: every answer is charged.
  async function askAdvisor() {
    if (together()) { void party.advisor.ask(); return; }
    if (advice?.busy || inFlight() || !live()) return;
    const call = new AbortController(), mine = { busy: true, stop: () => call.abort() }, late = setTimeout(() => { mine.slow = true; mark(); }, SLOW_S * 1000);
    advice = mine; mark();
    let out = null;
    try {
      const tags = Object.fromEntries(Object.entries(notes.marks).map(([n, k]) => [seatId(Number(n)), ADVISOR_TAG[k]]));
      const r = await sdk.context.run(ADVISOR, advisorVars(T, asRead(s0(), p.seen), { tags, language: lang }), { tool: 'advise', instance: 'advisor', signal: call.signal });
      out = r?.toolCall?.valid ? r.toolCall.args : null;
      if (!out) console.warn('Advisor answered without its tool', r?.status, r?.reasonCode || '', r?.toolCall?.error || '');
    } catch (e) { console.warn('Advisor did not answer', e?.code || e?.message || e); }
    clearTimeout(late);
    // Another match or save was opened meanwhile: the answer is about a table no longer here.
    if (advice !== mine) return;
    advice = { busy: false, out, failed: !out }; mark();
  }

  // ---- models
  // Resolves to whether a model was picked. For the seat that stopped (no n) go through switchModel.
  async function pickSeatModel(n) {
    const lobby = n && !inPlay();
    const ctx = lobby ? AI_CONTEXTS[n - 1] : n ? s0().ctx[seatId(n)] : failedCtx() ?? s0().ctx[current(s0())?.seat];
    if (!ctx) return false;
    const secret = !n && (dark() || current(s0())?.kind === 'choose');
    const hide = secret && notes.labels[ctx] === undefined;
    if (hide) notes.labels[ctx] = shownModels[ctx] ?? null;
    picking = true; mark();
    try {
      const r = await roster.pickModel(ctx, { title: secret ? w('models.switch') : w('models.switchSeat', { seat: lobby ? `AI ${n}` : w('common.seatNo', { n: n || num(seatOfCtx(ctx)) }) }) });
      if (r?.ok ? n : hide) delete notes.labels[ctx];
      if (r?.ok) { showModels(); saveNotes(); }
      return Boolean(r?.ok);
    } finally { picking = false; mark(); }
  }
  // The turn component must know of the switch: a step its model cannot play is offered again only
  // after one. The turn goes on once the component is done with it, not from inside its call.
  async function switchModel() {
    const wasHeld = held() || paused, ctx = failedCtx() ?? s0().ctx[current(s0())?.seat], my = gen;
    const from = rosterSeat(ctx)?.modelId ?? null, before = lineSeats(), down = turnUx.getState().error?.key === 'line_down';
    const secret = dark() || current(s0())?.kind === 'choose';
    switchedModel = false;
    await turnUx.switchModel();
    if (!switchedModel || !wasHeld || my !== gen) return;
    const to = rosterSeat(ctx)?.modelId ?? null, others = sameLine(before, ctx, from, to);
    if (others) { line = { ctx, to, name: to ? fullName(rosterSeat(ctx)) : '', down, others, secret, held: secret ? [] : heldLabels(before, ctx) }; mark(); return; }
    await goOn(ctx);
  }
  async function goOn(ctx) {
    line = null; ui.switchedSeat = num(seatOfCtx(ctx)); switched = Date.now();
    await resumeTurn();
  }
  const lineSeats = () => s0().seats.filter((id) => id !== me()).map((id) => { const c = s0().ctx[id]; return { ctx: c, modelId: rosterSeat(c)?.modelId ?? null, label: shownModels[c]?.full ?? '', dead: Boolean(shown?.dead(num(id))), kept: notes.labels[c] !== undefined }; });
  // The other seats of a line out of service, then on with the seat that stopped.
  async function switchLine() {
    if (!line || modelsBusy) return;
    const { ctx, to, others, held: labels, secret } = line, my = gen;
    modelsBusy = true; mark();
    let failed = 0;
    try {
      for (const c of others) {
        // Switched in secret, a seat keeps its old label to the end of the match, as one switched alone does.
        const hide = secret && notes.labels[c] === undefined;
        if (hide) notes.labels[c] = shownModels[c] ?? null;
        const r = await roster.setSeatModel(c, to).catch(() => null);
        if (my !== gen) return;
        if (!r?.ok) { failed++; if (hide) delete notes.labels[c]; }
      }
    } finally { modelsBusy = false; mark(); }
    showModels();
    if (shownModels[ctx]) for (const c of labels) notes.labels[c] = shownModels[ctx];
    showModels(); saveNotes();
    if (failed) toast(w('line.some'));
    await goOn(ctx);
  }
  async function allModels(run) {
    if (modelsBusy) return;
    modelsBusy = true; mark();
    try { if ((await run())?.ok) { notes.labels = {}; showModels(); saveNotes(); } else toast(w('models.failed')); } catch { toast(w('models.failed')); } finally { modelsBusy = false; mark(); }
  }

  // ---- stop, go on, try again, check
  function hold(stopped) {
    paused = stopped;
    if (Boolean(notes.stopped) !== stopped) { notes.stopped = stopped || undefined; notes.stopWhen = Date.now(); saveNotes(); }
    storeStop();
  }
  // The save says it too, for another device or a load. A call on its way writes the save as it ends.
  function storeStop() {
    if (!inPlay() || inFlight() || !onPage(s0())) return;
    const name = readSaveName(rowNow()?.label);
    if (name && name.stopped !== Boolean(notes.stopped)) void game.save.checkpoint().catch(() => {});
  }
  function stop() {
    // What can be stopped is a call, not what the page says: one still on its way is always stopped.
    advice?.stop?.();
    if ((paused && !inFlight()) || !inPlay() || roleUp) return;
    hold(true); more = false; line = null; turnUx.stop(); mark();
  }
  async function resumeTurn() {
    hold(false); clockAt = Date.now(); mark();
    // A stopped check left the step unsure: going on means checking it again.
    if (turnUx.getState().canRetry || saveFull()) await turnUx.retry().catch(() => {}); else if (turnUx.getState().status === 'needs_reconcile') await check();
    mark();
  }
  async function check() {
    if (inFlight()) return;
    more = false; taking.press();
    try { await (turnUx.getState().status === 'needs_reconcile' ? turnUx.reconcile() : turnUx.recheck()); } catch (e) { console.warn('The check did not finish', e?.message || e); }
    taking.pressed(turnUx.getState().status); mark();
  }

  // ---- saves
  const slotUsage = () => { const u = game.slots?.usage(); return { used: u?.usedKeys ?? 0, total: Math.max(u?.totalKeys ?? MAX_SLOTS, u?.usedKeys ?? 0) }; }; // 1.x saves may use more than the eight this version takes
  const isOld = (x) => Boolean(x.old || x.legacy);
  // The 1.x save is one row but several slots: said, or four rows would read as "8 / 8 full".
  const slotRows = () => {
    const rows = [...(game.slots?.list() ?? []), ...oldSaves(sdk.save, def.id)], others = rows.filter((x) => !x.legacy).length;
    return rows.map((x) => (x.legacy ? { ...x, takes: slotUsage().used - others } : x));
  };
  const keeper = createKeeper({ own: () => !game.slots || slotRows().some((x) => x.current), store: () => game.save.checkpoint() });
  // Asked once a match, and only while an older save could make the room.
  function checkRoom() {
    const rows = slotRows(), own = rows.find((x) => x.current)?.key ?? null;
    // A saved match opened with every place taken: on the table, but stored nowhere until one is freed.
    room.none = inPlay() && Boolean(game.slots) && !own && slotUsage().used >= slotUsage().total;
    room.low = inPlay() && rows.some((x) => x.key !== own) && lowRoom(rows, own, sdk.save?.limits?.()?.maxTotalBytes, Boolean(s0().pack));
  }
  // The chat did not open (a lost connection): its records cannot be read, so a match of this
  // chat can be neither found nor stored, though the saves are listed.
  function offline() { try { const c = sdk.history?.capabilities?.(); return Boolean(c) && !c.available; } catch { return false; } }
  function link() {
    const off = started && !inPlay() && offline() && slotRows().some((x) => !x.old && !x.legacy);
    if (off === unlinked) return;
    unlinked = off; savesNote = ''; mark();
    if (!off && !inPlay()) void game.save.restore().catch(() => {});
  }
  // The chat was switched under the page, also while the card was still opening: until resume() or
  // newGame() no tap counts and no AI is asked. The barrier covers the page and reads the chat.
  // A save picked in the chat left behind is not asked about in this one.
  sdk.on('conversation:switch', (e) => { here = e?.conversationId ?? null; arrival.leave(); if (['saves', 'cast', 'dlc'].includes(ui.sheet?.k)) ui.sheet = null; mark(); });
  const roomLow = () => room.low && !room.asked;
  const saveFull = () => ['slots_full', 'save_full'].includes(turnUx.getState().error?.key);
  async function onSaves(run, done) {
    if (savesBusy) return;
    if (inFlight()) { savesNote = w('saves.busy'); mark(); return; }
    savesBusy = true; savesNote = w('saves.working'); mark();
    try { savesNote = (await run()) || done || ''; } catch (e) { console.warn('Save slot action failed', e?.code || e?.message || e); savesNote = w(e?.code === 'BUSY' ? 'saves.busy' : e?.code === 'slot_busy' || (e?.code === 'not_ready' && (held() || paused)) ? 'saves.unsettled' : offline() ? 'setup.unlinked' : 'saves.failed'); }
    savesBusy = false; mark();
  }
  // ---- going to another match: the one on the table is kept first, in the slot the game has for it
  const NO_ROOM = ['slots_full', 'save_full', 'save_over_budget'];
  const looks = () => JSON.stringify(s0());
  // A finished match that was read to its end is not kept, nor one that is still as it was loaded.
  function toKeep() {
    if (!inPlay() || readSaveName(nameSave(s0()))?.when === 'e') return false;
    return !(opened && opened.stopped === Boolean(notes.stopped) && slotRows().some((x) => x.key === opened.key) && opened.looks === looks());
  }
  const roomToKeep = (except) => Boolean(keepPlan(slotRows(), thread, except).key) || slotUsage().used < slotUsage().total;
  // The question opens inside the list: on a phone its buttons would be under the edge.
  const showAsk = () => requestAnimationFrame(() => { paintNow(); box.sheet.querySelector('.sv.ask')?.scrollIntoView({ block: 'nearest' }); });
  // then: { load: key } or { new: true }. drop: the player gives up the match on the table.
  function goTo(then, drop = false) {
    void onSaves(async () => {
      const keep = !drop && toKeep(), go = () => (then.new ? toNew(keep) : toSave(then.load));
      if (!keep) return go();
      const plan = keepPlan(slotRows(), thread, then.load); let left = false;
      try { return await keepThen(game.slots, plan, nameSave(s0(), { kept: true, thread: plan.thread }), () => { left = true; return go(); }); } catch (e) {
        // room.none: every place was taken when it opened, so it has none of its own to be written to first.
        if (left || (!NO_ROOM.includes(e?.code) && !(room.none && e?.code === 'save_unavailable'))) throw e;
        ui.sheet = { k: 'saves', ...then, full: true }; showAsk();
        return '';
      }
    });
  }
  async function toNew(kept) {
    if (!(await newGame())) { ui.sheet = { k: 'saves' }; return kept ? w('saves.copied') : w('saves.failed'); }
    if (kept) toast(w('saves.copied'));
    return '';
  }
  async function toSave(key) {
    const was = s0(), name = readSaveName(slotRows().find((x) => x.key === key)?.label);
    opening = { day: name?.day, when: name?.when, kept: name?.kept ? name.thread : '', fresh: {}, stopped: Boolean(name?.stopped) };
    // With every place taken the match opens but cannot be stored: the status line says that, not this page.
    try { await game.slots.load(key); } catch (e) { if (s0() === was || e?.code !== 'save_unavailable') throw e; } finally { opening = null; }
    opened = { key, looks: looks(), stopped: Boolean(notes.stopped) };
    checkRoom(); ui.sheet = null;
    return '';
  }
  const unstored = () => saveFull() || Boolean(room.none);
  async function deleteSave(key) {
    const full = unstored(), low = roomLow(), row = slotRows().find((x) => x.key === key), then = ui.sheet?.then;
    if (!row) return;
    // Deleting is allowed while an AI answers: it touches no slot in use.
    savesBusy = true; freedRetry = false; mark();
    try {
      const none = room.none;
      if (row.old) await sdk.save.remove(key); else await game.slots.remove(key);
      savesNote = ''; checkRoom();
      toast(w(low && !room.low ? 'saves.roomOk' : 'saves.deleted'));
      if (row.old) freed(none);
      // Room was made for the match on the table: on to where the player was going.
      if (then && then.load !== key) { savesBusy = false; ui.sheet = { k: 'saves', ...then }; goTo(then); return; }
      if (full || (low && !room.low)) { ui.sheet = null; } else ui.sheet = { k: 'saves', del: true };
    } catch (e) { console.warn('The save was not deleted', e?.code || e?.message || e); savesNote = w('saves.failed'); }
    savesBusy = false; mark();
  }
  // Every save this version cannot play, in one go; asked for by a deal, the deal goes on after it.
  async function deleteOld(thenDeal) {
    const full = unstored(), none = room.none, low = roomLow(), rows = slotRows().filter(isOld), then = ui.sheet?.then;
    if (savesBusy || !rows.length) return;
    savesBusy = true; freedRetry = false; savesNote = w('saves.working'); mark();
    let done = false;
    try {
      for (const row of rows) await (row.old ? sdk.save.remove(row.key) : game.slots.remove(row.key));
      done = true; savesNote = '';
    } catch (e) { console.warn('Some old saves were not deleted', e?.code || e?.message || e); savesNote = w('saves.oldFailed'); }
    savesBusy = false; checkRoom();
    if (done && then) { toast(w('saves.oldGone')); freed(none); ui.sheet = { k: 'saves', ...then }; goTo(then); return; }
    if (done) { toast(w('saves.oldGone')); freed(none); ui.sheet = full || (low && !room.low) ? null : { k: 'saves', del: slotRows().length > 0 }; }
    if (done && thenDeal && s0().phase === 'lobby') { ui.sheet = null; deal(); }
    mark();
  }
  // A turn stopped because the saves were full goes on by itself, once for each save deleted. The
  // component offers no Retry for a full store, since only the page knows room was made.
  function freed(none = false) {
    const u = slotUsage();
    if (!saveFull()) { freedRetry = false; if (none && !room.none) void game.save.checkpoint().catch(() => {}); return; }
    // Out of space rather than slots: this match has its slot, however many older saves are kept.
    if (!freedRetry && !paused && (u.used < u.total || turnUx.getState().error?.key === 'save_full')) { freedRetry = true; void turnUx.retry().catch(() => {}); }
  }

  // ---- full screen: the platform's own button does it. It works only inside a tap, and a player
  // who left full screen is not put back.
  const fullBtn = () => { try { return document.querySelector('[data-lt="fullscreen"]'); } catch { return null; } };
  const isFull = () => fullBtn()?.getAttribute('aria-pressed') === 'true';
  let wasFull = false;
  function enterFull() { if (globalThis.matchMedia?.('(pointer: coarse)').matches && fullBtn() && !isFull() && !store.get(FULL_KEY)) fullBtn().click(); }
  // The host page goes full screen, not this frame, so no event arrives here: the button is read on
  // the clock.
  const onFull = () => { if (!fullBtn()) return; const f = isFull(); if (wasFull && !f) store.set(FULL_KEY, true); if (f !== wasFull) { wasFull = f; mark(); } };

  // ---- leaving for the chat. The full stage covers the platform's header, so the card has its own
  // way out, and the match stands still until the player comes back.
  let exit = null; // the barrier's own close button: it stops the match and leaves a way back in the chat

  // ---- drawing
  let toastAt = 0;
  const say = (text) => { $('say').textContent = text; };
  // Over the end of the page being read: at its top stand the seat's name and what the game waits for.
  function toast(text) {
    const at = box.stage.getBoundingClientRect(), all = root.getBoundingClientRect();
    toastBox.style.left = `${at.left - all.left + at.width / 2}px`; toastBox.style.bottom = `${all.bottom - at.bottom + 10}px`;
    toastBox.textContent = text; toastBox.hidden = false; say(text); clearTimeout(toastAt); toastAt = setTimeout(() => { toastBox.hidden = true; }, 4000);
  }
  const artUrl = (key) => { try { return game.assets.url(key); } catch { return ''; } };
  const art = (key) => { const u = artUrl(key); return u ? `url('${u}')` : 'none'; };
  const waitedFor = () => (watch.key ? Math.floor((clock - watch.since) / 1000) : 0);
  let slotsSeen = null;
  function model() {
    const s = s0(), st = turnUx.getState(), playing = inPlay();
    const role = playing ? s.secret.roles[me()] : null;
    if (ui.sheet?.k === 'saves' || ui.sheet?.k === 'menu' || !slotsSeen) slotsSeen = { ...slotUsage(), rows: ui.sheet?.k === 'saves' ? slotRows().sort((a, b) => Number(Boolean(b.current)) - Number(Boolean(a.current)) || (b.savedAt ?? 0) - (a.savedAt ?? 0)) : [] };
    const view = { ...ui, ran: notes.ran, waited: waitedFor(), muted, full: fullBtn() ? isFull() : null, stopping: Boolean(st.stopping), stopped: paused && !st.stopping, flying: inFlight(), fast: Boolean(fast), advice,
      advisorOn: playing && ui.setup.advisor && live() && !together(), canAdvise: live() && playing && !inFlight(), canExplode: Boolean(role) && isWolf(role) && canExplode(), updated, unlinked,
      ownModels: Object.keys(shownModels).length > 0, modelsBusy, savesBusy, savesNote, slots: { ...slotsSeen, here: ui.sheet?.full ? readSaveName(nameSave(s0())) : null, unsaved: unstored() && !inFlight(), low: roomLow() }, canSaveCopy: playing && Boolean(game.slots), canSkip: false, starting, packs, pack: packNow(), mix: mixNow(), more: moreCast, badPacks: packNotes, packsMoved, lost,
      modelName: (n) => shownModels[s.ctx?.[seatId(n)]]?.full || w('models.followChat'),
      lobbyModel: (n) => { const x = rosterSeat(AI_CONTEXTS[n - 1]); return x?.modelId ? fullName(x) : ''; } };
    // Nothing of the match alone is offered at a table of friends: fast hides the skip to dawn.
    if (party) view.rooms = true;
    if (together()) {
      const pa = party.advisor.view();
      const activePlay = playing && s.phase !== 'end';
      if (ui.sheet?.k === 'adv' && (!activePlay || !pa.available)) ui.sheet = null;
      Object.assign(view, {
        party: { members: party.members },
        fast: true,
        stopped: false,
        stopping: false,
        advisorOn: activePlay && pa.available,
        canAdvise: activePlay && pa.available,
        advice: {
          busy: pa.busy,
          slow: pa.slow,
          out: pa.busy || (pa.error && pa.error !== 'insufficient_credits' && pa.error !== 'cancelled') ? null : pa.answer,
          failed: Boolean(pa.error && pa.error !== 'insufficient_credits' && pa.error !== 'cancelled'),
          error: pa.error,
        },
      });
    }
    const m = modelOf({ s, p, notes, ui: view, lang, art, artUrl, layout, names: together() && playing ? party.names() : null, night: together() ? partyNight() : night?.clock.view() ?? null, role: roleUp, held: night?.done || night?.hold ? { page: { v: 'night', night: { ...night.clock.view(), step: null, mine: false, slow: false, wait: night.done ? 'over' : 'turn' } }, seat: 0, mine: !night.done } : newPage });
    // Out by what the page has told, never by what the rules already know.
    view.advisorOn &&= !m.iAmOut;
    if (together()) {
      view.canAdvise &&= !m.iAmOut;
      return m;
    }
    view.canSkip = m.iAmOut && ['read', 'wait'].includes(m.page.v) && (m.page.e?.phase ?? m.page.why) === 'day' && !fast;
    return m;
  }
  function barNow(m) {
    const s = s0(), a = current(s), st = turnUx.getState();
    if (!inPlay() || roleUp) return null;
    if (together()) return partyBar(m);
    const ctx = held() ? failedCtx() : null, seat = ctx ? seatOfCtx(ctx) : a && a.seat !== me() ? a.seat : null;
    // An AI's choice (a shot, the badge) is waited for without saying whose it is.
    const secret = a?.kind === 'choose' && a.seat !== me(), hidden = m.night || dark() || secret;
    const why = [...WHY, 'line_down'].includes(st.error?.key) ? TURN_TEXT[turnLocale(lang)][`e_${st.error.key}`] : '';
    return statusOf({ turn: st, why, rejoin: TURN_TEXT[turnLocale(lang)].rejoining ?? '', seat: seat && !hidden ? num(seat) : 0, night: m.night || dark(), secret, speech: a?.kind === 'speak', paused, waited: inFlight() && ready() ? waitedFor() : 0, idle: (clock - idleSince) / 1000, saveFull: unstored(), flying: inFlight(), lost: keeper.lost, guest: noChat === 'not_authenticated', saveLow: roomLow(), out: m.iAmOut,
      checking: taking.on || checkSoon(), checkedFor: checkAt ? (Date.now() - checkAt) / 1000 : 0, toVote: fast === 'vote' && s.phase === 'day' ? { left: s.step?.kind === 'speak' ? Math.max(0, s.step.order.length - s.step.at) : 0 } : null, checked: taking.checked, line: line && { model: line.name, down: line.down }, switched: Boolean(switched) && (ui.switchedSeat || true)}, w);
  }
  const REGIONS = {};
  // Fill a region only when it reads differently, and keep the focus on the same control.
  function fill(key, html) {
    if (REGIONS[key] === html) return false;
    REGIONS[key] = html;
    const node = box[key], f = node.contains(document.activeElement) ? document.activeElement : null, d = f?.dataset;
    const typed = f?.tagName === 'INPUT' ? { v: f.value, a: f.selectionStart, b: f.selectionEnd } : null;
    node.innerHTML = html;
    if (!f) return true;
    const next = f.id ? node.querySelector('#' + f.id) : d.note ? node.querySelector(`[data-note="${d.note}"]`) : d.a ? node.querySelector(`[data-a="${d.a}"]${d.n ? `[data-n="${d.n}"]` : ''}${d.k ? `[data-k="${d.k}"]` : ''}${d.i ? `[data-i="${d.i}"]` : ''}`) : null;
    next?.focus({ preventScroll: true });
    if (typed && next) { next.value = typed.v; next.setSelectionRange(typed.a, typed.b); }
    return true;
  }
  // A pack's colours and backgrounds, put on when they change: the look of the match on screen, or
  // of the pack picked for the next one.
  let dressed = '';
  function dress(m) {
    const { look } = m, time = root.classList.contains('night') ? 'night' : 'day', on = dressOf(look, lost), key = dressKey(on, time);
    if (key === dressed) return;
    dressed = key;
    for (const k of THEME_KEYS) { const c = on?.theme[time][k]; if (c) root.style.setProperty('--' + k, c); else root.style.removeProperty('--' + k); }
    root.style.setProperty('--wf-soft-day', m.art('bg-day-soft')); root.style.setProperty('--wf-soft-night', m.art('bg-night-soft'));
    for (const u of Object.values(look?.backgrounds ?? {})) if (!tried.has(u)) { tried.add(u); const i = new Image(); i.onerror = () => { lost.add(u); mark(); }; i.src = u; }
  }
  const tried = new Set();
  // The opening page stands before a match alone is set up, never over one that is being played.
  const covered = () => Boolean(party?.covers) && s0().phase === 'lobby';
  const shut = () => !together() && Boolean(arrival.on || game.locked);
  let pageKey = '', cur = null, shown = null, bar = null;
  function paint() {
    if (!booted) return;
    // The player's own move may have brought new pages: turn to the first of them before drawing,
    // or the live page would show for a moment what those pages are about to tell.
    if (together()) partyFollow(); else if (inPlay() && !roleUp && !night && !fast) follow();
    dirty = false;
    const m = model();
    shown = m; bar = barNow(m); m.ui.halt = haltOf(bar, inFlight()); cur = screenOf(m);
    const v = m.page, key = [v.v, v.e?.seq ?? '', v.why ?? '', m.next ?? '', m.tonight?.step ?? '', Boolean(cur.ack), s0().match].join('|'), turned = key !== pageKey;
    pageKey = key;
    root.classList.toggle('night', m.night || v.v === 'role'); root.classList.toggle('v-pick', Boolean(cur.pick)); root.classList.toggle('v-compose', Boolean(cur.comp)); root.classList.toggle('still', !turned);
    dress(m);
    app.className = cur.wide ? 'wide' : '';
    app.style.setProperty('--u', (cur.u ?? 246) + 'px'); app.style.setProperty('--k', cur.k ?? '0px');
    fill('top', topBar(m, cur));
    fill('scene', cur.sc?.h ?? ''); box.scene.className = cur.sc?.cls ?? '';
    const y = box.stage.scrollTop;
    const wideBar = cur.wide ? `<div class="bar">${cur.act ?? ''}</div>` : '';
    if (fill('stage', cur.h + wideBar)) { mentionAt = -1; box.stage.scrollTop = turned ? 0 : y; }
    let acts = cur.wide ? '' : cur.act ?? '';
    if (!cur.wide && cur.nx && !cur.act) acts = `${v.v === 'read' ? `<button class="btn rd" data-a="prev">${w('common.previous')}</button>` : ''}${m.ui.canSkip ? `<button class="btn rd" data-a="ff">${w('watch.ffToVote')}</button>` : ''}<button class="btn rd" id="wf-nx2"></button>`;
    fill('actions', acts);
    box.actions.style.display = acts && ((cur.act && !cur.comp) || layout.desk) ? '' : 'none';
    paintPad(m);
    const d = dockOf(m, cur);
    box.dock.className = d.cls;
    for (const [k, x] of Object.entries(d.vars ?? {})) box.dock.style.setProperty(k, x);
    if (fill('dock', d.h)) nxSeen = '';
    const canNext = Boolean(cur.nx && cur.nx !== 'none' && !cur.wide && !cur.pick);
    fill('status', barOf(bar, m, { beside: canNext, open: more }));
    if (bar && bar.title !== barSaid) say([bar.title, bar.lead, bar.body].filter(Boolean).join(' '));
    barSaid = bar?.title ?? '';
    root.classList.toggle('halted', holds(bar));
    if (cur.now && cur.now !== nowSaid) say(cur.now);
    nowSaid = cur.now ?? '';
    paintSide(m, turned);
    fill('zoom', box.zoom.hidden ? '' : zoomOf(m)); box.zoom.style.setProperty('--zc', Math.ceil(m.n / 2));
    fill('lock', game.locked && !together() ? lockOf(m, game.locked === 'newer_progress' ? 'HR-NEWER-SAVE' : 'HR-SAVE-UNCHECKED') : '');
    for (const k of ['stage', 'side', 'tbl', 'dock', 'actions', 'status']) box[k].inert = shut();
    pad.inert = shut();
    if (party) { app.inert = covered(); partyBox.place.hidden = !covered(); root.classList.toggle('party', together());
      // In the page only while friends play: one more part of the grid moves what is placed by itself.
      for (const x of [partyBox.strip, partyBox.hold]) if (!together()) x.remove(); else if (!x.isConnected) app.append(x);
      const slot = together() && root.querySelector('#wf-foot');
      if (slot && partyBox.again.parentElement !== slot) slot.append(partyBox.again); }
    paintClock(); keyboard(); paintTyping(); fit(); sliders(); anchor();
  }
  let barSaid = '', nowSaid = '', nxSeen = '', mentionAt = -1;
  function paintSide(m, turned) {
    if (['cast', 'dlc'].includes(ui.sheet?.k) && m.page.v !== 'setup') ui.sheet = null;
    const use = layout.side && !cur.wide, sheet = ui.sheet && (ui.sheet.k !== 'watch') ? ui.sheet : null;
    m.ui.hold = Boolean(ui.seatAt) && ui.seatAt === pageKey;
    const html = sheet ? panelOf(m, sheet) : use ? sideOf(m, cur) : '';
    const target = use ? 'side' : 'sheet', y = box[target].scrollTop, x = box[target].querySelector('.tw')?.scrollLeft;
    box.sheet.hidden = !(sheet && !use);
    const changed = fill('side', use ? sideTabs(m, tabOf(m, sheet)) + html : '');
    const opened = fill('sheet', use ? '' : html);
    dlcList();
    const cast = sheet?.k === 'cast', k = JSON.stringify(sheet) + (cast ? ui.castTab ?? '' : ''), fresh = k !== ui.sheetSeen; ui.sheetSeen = k;
    if (changed || opened) { box[target].scrollTop = fresh && cast ? castAt[ui.castTab ?? ''] ?? 0 : fresh || (turned && !sheet) ? 0 : y; if (x) { const tw = box[target].querySelector('.tw'); if (tw) tw.scrollLeft = x; } }
    fill('tbl', layout.big && !cur.wide ? `<div class="pb"><h2>${w('records.tabTable')}</h2>${tableOf(m)}</div>` : '');
  }
  // The parts that count seconds, without touching the rest.
  function paintClock() {
    if (!cur || !shown) return;
    const s = waitedFor(), slow = Math.floor(s / 5);
    shown.ui.waited = s;
    const wt = $('wt'); if (wt) { const text = waited(shown); if (wt.textContent !== text) wt.textContent = text; }
    if ((s >= SLOW_S) !== Boolean(ui.late)) { ui.late = s >= SLOW_S; mark(); }
    if (slow !== ui.slow) { ui.slow = slow; const b = barNow(shown); if (JSON.stringify(b) !== JSON.stringify(bar)) mark(); }
    if (turnUx.getState().status === 'rate_limited') mark();
    if (cur.wide || cur.pick) return;
    const n1 = nextOf(shown, cur, bar), n2 = nextOf(shown, cur, bar, { small: true }), key = n1.cls + n1.a + n1.h;
    if (key === nxSeen) return;
    nxSeen = key; paintTyping();
    const a = $('nx'), b = $('nx2');
    if (a) { a.className = 'next ' + (n1.cls === 'fix' ? 'fix' : n1.cls); a.innerHTML = n1.h; a.dataset.a = n1.a; a.disabled = !n1.a; }
    if (b) { b.className = 'btn rd ' + (n2.cls === 'fix' ? 'fix' : n2.cls === 'wait' ? '' : 'go'); b.innerHTML = n2.h; b.dataset.a = n2.a; b.disabled = !n2.a; }
  }
  // A row that would show only its top half under the speech starts below the fold instead.
  function fit() {
    const after = box.stage.querySelector('.after');
    if (!after || box.stage.scrollTop > 4) return;
    const kids = [...after.children], top = box.stage.getBoundingClientRect().top, H = box.stage.clientHeight;
    for (const k of kids) if (k.dataset.fit) { k.style.marginTop = ''; delete k.dataset.fit; }
    for (let i = 0; i < kids.length; i++) {
      const e = kids[i], nx = kids[i + 1], end = e.tagName === 'H2' && nx ? (nx.tagName === 'UL' ? nx.firstElementChild : nx) : e.tagName === 'UL' ? e.firstElementChild : e;
      const t = e.getBoundingClientRect().top - top, b = end.getBoundingClientRect().bottom - top;
      if (t >= H) break;
      if (b > H) { e.style.marginTop = Math.ceil(H - (kids[i - 1] ? kids[i - 1].getBoundingClientRect().bottom - top : t) + 2) + 'px'; e.dataset.fit = '1'; break; }
    }
  }
  // The rows of works keep their place over a repaint; a work picked out of sight is brought in.
  // Put back only on a node just drawn: anywhere else it would undo the move being made.
  const rowAt = {}, rowOn = {}, drawn = new WeakSet(); let jumped = null;
  const rowTo = (c, x) => { c.scrollLeft = x; rowAt[c.dataset.row] = c.scrollLeft; };
  // The far end of a row comes to rest on a whole button too: as much room is left after the last one.
  function rowEnd(c) {
    if (c.dataset.w === String(c.clientWidth)) return;
    c.dataset.w = c.clientWidth; c.style.setProperty('--end', '0px');
    const far = c.scrollWidth - c.clientWidth, from = c.getBoundingClientRect().left - c.scrollLeft + 48;
    const stop = far > 0 ? [...c.children].map((x) => x.getBoundingClientRect().left - from).find((x) => x >= far) : undefined;
    if (stop !== undefined) c.style.setProperty('--end', `${Math.ceil(stop - far)}px`);
  }
  function rowsBack() {
    for (const c of root.querySelectorAll('.works .chips')) {
      rowEnd(c);
      const k = c.dataset.row, on = c.querySelector('[aria-pressed=true],[aria-current]'), id = on?.dataset.k;
      if (!drawn.has(c)) { drawn.add(c); rowTo(c, rowAt[k] ?? 0); }
      if (id === undefined || rowOn[k] === id) continue;
      rowOn[k] = id; const a = on.getBoundingClientRect(), b = c.getBoundingClientRect();
      if (a.left < b.left + 48 || a.right > b.right - 48) rowTo(c, c.scrollLeft + a.left - b.left - 48);
    }
  }
  // Which work of the list is on screen, or the one jumped to, as the last works may not be long
  // enough to get to the bar.
  function jumpMark() {
    const s = box.sheet, bar = s.querySelector('.jump'); if (!bar) return;
    const edge = s.querySelector('.top').getBoundingClientRect().bottom + 24, names = [...s.querySelectorAll('h2[data-from]')];
    const k = jumped && Math.abs(jumped.at - s.scrollTop) < 2 ? jumped.k : workOnScreen(names.map((x) => ({ k: x.dataset.from, top: x.getBoundingClientRect().top })), edge, { scrolled: s.scrollTop, left: s.scrollHeight - s.clientHeight - s.scrollTop });
    for (const b of bar.querySelectorAll('.jw')) { if (b.dataset.k === k) b.setAttribute('aria-current', 'true'); else b.removeAttribute('aria-current'); }
  }
  function sliders() {
    jumpMark(); rowsBack();
    for (const h of root.querySelectorAll('.hs')) { const c = h.firstElementChild, [r, l] = h.querySelectorAll('.hr'); r.hidden = c.scrollLeft + c.clientWidth >= c.scrollWidth - 4; l.hidden = c.scrollLeft < 4; }
  }
  function measure() {
    const W = root.clientWidth, H = root.clientHeight;
    if (!W || !H) return;
    const side = W >= 600 && H >= 450, next = { side, desk: W >= 1100 && H >= 450, big: W >= 1700 && H >= 450, strip: !side && W < 600 };
    // Folding, unfolding and turning: the sentence at the top stays there, and a note being
    // written keeps its words and its caret though its panel moves to another place.
    const kept = size.split('x')[0] !== String(W) ? topAt : null, note = document.activeElement?.dataset?.note, el = note ? document.activeElement : null, caret = el ? [el.selectionStart, el.selectionEnd] : null;
    const from = box.sheet.hidden ? box.side : box.sheet, y = from.scrollTop;
    size = `${W}x${H}`;
    if (JSON.stringify(next) !== JSON.stringify(layout)) { layout = next; if (booted) paint(); } else { keyboard(); grow(); fit(); sliders(); }
    const to = box.sheet.hidden ? box.side : box.sheet;
    if (to !== from) to.scrollTop = y;
    if (note) { const i = to.querySelector(`[data-note="${note}"]`); if (i && document.activeElement !== i) { i.focus({ preventScroll: true }); i.setSelectionRange(...caret); } }
    if (kept?.e.isConnected && !root.classList.contains('kb')) { const r = kept.e.getBoundingClientRect(); box.stage.scrollTop += r.top - box.stage.getBoundingClientRect().top - kept.at * (kept.part ? r.height : 1); }
    anchor();
  }
  let size = '', topAt = null;
  // Where the reader is: the sentence at the top, and how much of it has scrolled away.
  function anchor() {
    if (size !== `${root.clientWidth}x${root.clientHeight}`) return;
    const e = box.stage.scrollTop > 2 ? topLine() : null;
    if (!e) { topAt = null; return; }
    const r = e.getBoundingClientRect(), d = r.top - box.stage.getBoundingClientRect().top;
    topAt = { e, part: d < 0, at: d < 0 ? d / r.height : d };
  }

  // ---- taps
  let lastFocus = null;
  const sideUsed = () => layout.side && !cur?.wide;
  function openSheet(sheet) { if (!ui.sheet) lastFocus = document.activeElement; zoom(false); ui.sheet = sheet; if (sheet.k !== 'saves') savesNote = ''; mark(); paintNow(); if (!sideUsed() && !typing()) box.sheet.querySelector('[data-a="close"]')?.focus({ preventScroll: true }); }
  const paintNow = () => paint();
  // ---- what a role is: beside the pointer on a wide page, from the bottom on a phone. Pointing at
  // a role shows it for as long as the pointer stays; a click keeps it.
  const hovers = () => Boolean(globalThis.matchMedia?.('(hover: hover) and (pointer: fine)').matches);
  let guide = null, guideTimer = 0;
  function showGuide(by, pin) {
    clearTimeout(guideTimer);
    const el = box.guide, r = by.dataset.k;
    if (guide?.by !== by) el.innerHTML = guideOf(shown, r);
    guide = { by, r, pin, page: pageKey };
    el.hidden = false; el.setAttribute('aria-label', w('role.name.' + r)); el.classList.toggle('pin', pin);
    const near = root.clientWidth >= 700 && hovers();
    el.classList.toggle('at', near);
    if (!near) { el.style.left = el.style.top = ''; return; }
    // The host may show the page scaled: measure in the page's own pixels.
    const a = app.getBoundingClientRect(), k = a.width / app.offsetWidth || 1, b = by.getBoundingClientRect(), gap = 6, high = el.offsetHeight, wide = el.offsetWidth;
    const top = (b.top - a.top) / k, end = (b.bottom - a.top) / k, x = (b.left + b.width / 2 - a.left) / k - wide / 2;
    el.style.left = Math.max(12, Math.min(app.offsetWidth - wide - 12, x)) + 'px';
    el.style.top = Math.max(8, end + gap + high <= app.offsetHeight - 8 ? end + gap : top - gap - high >= 8 ? top - gap - high : app.offsetHeight - high - 8) + 'px';
  }
  function hideGuide(back) {
    clearTimeout(guideTimer);
    if (!guide) return;
    const { by } = guide; guide = null; box.guide.hidden = true;
    if (back && by.isConnected && !typing()) by.focus({ preventScroll: true });
  }
  root.addEventListener('mouseover', (e) => {
    if (guide?.pin || !hovers()) return;
    if (e.target.closest('#wf-guide')) { clearTimeout(guideTimer); return; }
    const by = e.target.closest('[data-a="guide"]');
    if (by) { if (guide?.by === by) clearTimeout(guideTimer); else { clearTimeout(guideTimer); guideTimer = setTimeout(() => { if (by.isConnected && !guide?.pin && booted) showGuide(by, false); }, 150); } }
    else { clearTimeout(guideTimer); if (guide) guideTimer = setTimeout(() => hideGuide(), 220); }
  });
  root.addEventListener('mouseleave', () => { if (!guide?.pin) hideGuide(); });
  function zoom(on) { if (box.zoom.hidden === !on) return; box.zoom.hidden = !on; mark(); }
  const records = (tab) => { if (sideUsed() && ['t', 'w'].includes(tab)) { ui.pin = tab === 't' ? 'table' : 'watch'; ui.sheet = null; mark(); } else { ui.rtab = tab; openSheet({ k: 'rec' }); } };
  // A wolf speaks with its own tool, and so do the last words of a seat that may shoot: the report a
  // player pastes may not name either.
  function dayReport() {
    const st = turnUx.getState();
    return turnUx.reportText(st.error?.step ? { ...st, error: { ...st.error, step: st.error.step.replace(/^(wolf_speech|last_words_shot)/, 'table_speech') } } : st);
  }
  const ACT = {
    friends() { if (party && !inPlay()) { ta.blur(); ui.sheet = null; party.open(); mark(); } },
    members() { void party.openMembers(); },
    roompay() { void party.pay().then((ok) => { if (!ok) toast(w('party.payFailed')); }); },
    roomretry() { party.retryAi()?.catch((e) => { console.warn('The AI was not asked again', e?.code || e?.message || e); toast(w('party.failed')); }); },
    roomstop() { party.stopAi()?.catch((e) => { console.warn('Could not stop AI', e?.code || e?.message || e); toast(w('party.failed')); }); },
    roomfallback() { party.useFallbackAi()?.catch((e) => { console.warn('Could not switch to fallback AI', e?.code || e?.message || e); toast(w('party.failed')); }); },
    leaveroom(d) { if (d.k !== 'yes' && inPlay() && s0().phase !== 'end' && me()) { openSheet({ k: 'leave' }); return; } ui.sheet = null; void party.leave(); mark(); },
    next() { if (night) { if (night.done) endNight(); else if (night.hold) { night.hold = false; night.open = true; mark(); } return; } turnTo(forward(s0(), p)); }, prev() { turnTo(back(s0(), p)); },
    fromsave() { void turnUx.continueFromSave().catch(() => {}); }, tools() { toolsOpen = !toolsOpen; mark(); }, roomok() { room.asked = true; mark(); },
    enter() { roleUp = false; if (together()) { notes.entered = true; saveNotes(); } mark(); }, deal, ok: confirmPick, skip: skipPick, send, stop,
    ack() { if (together()) { notes.acked = s0().day; saveNotes(); mark(); return; } if (night) { night.acked = true; mark(); } },
    sel(d) { ui.sel = Number(d.n); if (ui.sheet) ui.sheet = null; mark(); }, potion(d) { ui.potion = d.k; ui.sel = null; mark(); }, signal(d) { ui.signal = ui.signal === d.k ? null : d.k; ui.packSay = root.querySelector('#wf-packsay')?.value ?? ''; mark(); },
    run(d) { const join = d.k === '1'; if (act('run', { join })) { notes.ran = join; saveNotes(); } }, dir(d) { act('choose', { target: null, dir: Number(d.k) }); },
    ex(d) { if (d.k !== '2') { ui.explodeAsk = d.k === '1'; mark(); return; } ui.explodeAsk = false; ui.sheet = null; if (inFlight()) { explodeWaits = true; turnUx.stop(); } else act('explode', {}); mark(); },
    resave() { keeper.retry(); mark(); },
    retry() { void resumeTurn(); }, resume() { void resumeTurn(); }, check() { hold(false); void check(); }, clear() { switched = 0; mark(); }, lineall() { void switchLine(); }, lineone() { if (line && !modelsBusy) void goOn(line.ctx); }, more() { more = !more; mark(); },
    copy() { const text = [w('error.reportTitle'), (dark() || current(s0())?.kind === 'choose') && inPlay() ? bar?.code : dayReport() || bar?.code].filter(Boolean).join('\n'); void navigator.clipboard?.writeText(text).then(() => toast(w('error.copied')), () => {}); },
    seat(d) { openSheet({ k: 'seat', n: Number(d.n), t: d.t }); }, me() { openSheet({ k: 'seat', n: num(me()) }); }, src(d) { openSheet({ k: 'src', i: Number(d.i), q: d.q }); },
    rec() { if (ui.rtab === 'w' && (!shown.iAmOut || shown.over)) ui.rtab = 't'; openSheet({ k: 'rec' }); }, table() { records('t'); }, watch() { records('w'); }, menu() { openSheet({ k: 'menu' }); }, adv() { openSheet({ k: 'adv' }); }, saves() { openSheet({ k: 'saves' }); }, models() { openSheet({ k: 'models' }); }, skipped() { openSheet({ k: 'skip' }); },
    guide(d, e) { const by = e.target.closest('[data-a="guide"]'); if (guide?.pin && guide.by === by) { hideGuide(true); return; } showGuide(by, true); if (!typing()) box.guide.querySelector('.x').focus({ preventScroll: true }); },
    guideOff() { hideGuide(true); },
    close() { ui.sheet = null; ui.explodeAsk = false; mark(); paintNow(); if (lastFocus?.isConnected) lastFocus.focus({ preventScroll: true }); },
    pin(d) { ui.pin = d.k; ui.seatAt = d.k === 'seat' ? pageKey : ''; ui.sheet = null; mark(); }, tab(d) { ui.tab = d.k; if (ui.sheet?.t) ui.sheet = { ...ui.sheet, t: undefined }; mark(); }, rtab(d) { ui.rtab = d.k; mark(); paintNow(); box[sideUsed() ? 'side' : 'sheet'].scrollTop = 0; },
    open(d) { const i = Number(d.i); if (!ui.open.delete(i)) ui.open.add(i); mark(); },
    mark(d) { if (notes.marks[d.n] === d.k) delete notes.marks[d.n]; else notes.marks[d.n] = d.k; saveNotes(); mark(); }, show() { notes.showMarks = !notes.showMarks; saveNotes(); mark(); },
    hl(d) {
      if (!getSelection().isCollapsed && !typing()) return;
      // A tap underlines and offers the sentence to the draft; a second tap takes the line off.
      const i = Number(d.i), k = Number(d.k), at = notes.lines.findIndex((x) => x.i === i && x.k === k), off = Boolean(d.off) || (at >= 0 && (!padNow.on || ui.line === `${i}:${k}`));
      if (off) { if (at >= 0) notes.lines.splice(at, 1); }
      else if (at < 0) { const r = shown.rows.find((x) => x.i === i), q = sentencesOf(r?.x ?? '')[k]?.trim(); if (!q) return; notes.lines.push({ i, k, s: r.s, d: r.d, ph: r.ph, q }); notes.lines.sort((a, b) => a.i - b.i || a.k - b.k); }
      say(w(off ? 'hl.removed' : padNow.on ? 'pad.linedSay' : 'hl.added')); showLine(!off && padNow.on ? { i, k } : null); saveNotes(); mark();
    },
    ins(d) { const x = notes.lines.find((l) => l.i === Number(d.i) && l.k === Number(d.k)); if (!x) return; put(quoteOf(x)); say(w('pad.added')); showLine(null, true); if (layout.desk && !typing()) ta.focus({ preventScroll: true }); mark(); }, qk(d) { put(d.q); },
    mej() {
      const l = [...box.stage.querySelectorAll('.atme')], b = box.stage.querySelector('.meflag');
      if (!l.length) return;
      mentionAt = (mentionAt + 1) % l.length;
      l.forEach((x, i) => x.classList.toggle('at', i === mentionAt));
      b.classList.add('on'); b.firstElementChild.textContent = w(l.length > 1 ? 'read.mentionAtNext' : 'read.mentionAt', { i: mentionAt + 1, n: l.length });
      l[mentionAt].scrollIntoView({ block: 'center' }); say(l[mentionAt].textContent);
    },
    hs(d, e) { const c = e.target.closest('.hs').firstElementChild; const x = c.scrollLeft + Number(d.k) * c.clientWidth * 0.8; if (c.dataset.row) rowTo(c, x); else c.scrollLeft = x; sliders(); },
    strip(d, e) {
      if (!box.zoom.hidden) { zoom(false); return; }
      // Straight to the seat when the tap is on a number; between two, or by keyboard, enlarge first.
      const r = box.dock.querySelector('.strip').getBoundingClientRect(), W = r.width / shown.n, x = (e.clientX - r.left) / W, n = Math.min(shown.n, Math.max(1, Math.ceil(x)));
      if (e.detail && (W >= 44 || Math.abs(x - n + 0.5) <= 0.25)) { ACT.seat({ n }); return; }
      zoom(true); paintNow(); say(w('dock.zoomed')); if (!e.detail) box.zoom.querySelector('button')?.focus();
    },
    guess(d) { const n = Number(d.n), at = ui.guess.indexOf(n); if (at >= 0) ui.guess.splice(at, 1); else if (ui.guess.length < shown.guess.full) ui.guess.push(n); else say(w('watch.maxPick', { n: shown.guess.full })); mark(); },
    lockg() { const g = { d: shown.day, n: shown.night, l: [...ui.guess].sort((a, b) => a - b) }; notes.guesses = [...notes.guesses.filter((x) => x.d !== g.d || x.n !== g.n), g]; say(w('watch.saved')); saveNotes(); mark(); },
    peek(d) { ui.peekAsk = d.k === '1'; if (d.k === '2') { notes.peek = true; saveNotes(); } mark(); },
    ff() { if (night) fast = 'dawn'; else { fast = 'vote'; skipFrom = p.seen; } mark(); },
    ffoff() { fast = null; endSkip(p.seen); mark(); }, roles() { const x = root.querySelector('#wf-roles'); x?.scrollIntoView({ block: 'start' }); x?.focus({ preventScroll: true }); },
    mind(d) { ui.mind = ui.mind === Number(d.n) ? 0 : Number(d.n); mark(); },
    players(d) { ui.setup.players = Number(d.n); if (!BOARDS[d.n][ui.setup.level]) ui.setup.level = levelsFor(Number(d.n)).at(-1); fixPrefer(); }, level(d) { ui.setup.level = d.k; fixPrefer(); }, prefer(d) { ui.setup.prefer = d.k; mark(); }, cast(d) { ui.setup.pack = d.k ?? ''; mark(); },
    cjump(d) { const s = box.sheet, x = [...s.querySelectorAll('h2[data-from]')].find((e) => e.dataset.from === d.k); if (!x) return; s.scrollTop += x.getBoundingClientRect().top - s.querySelector('.top').getBoundingClientRect().bottom - 10; jumped = { k: d.k, at: s.scrollTop }; sliders(); },
    more() { openSheet({ k: 'dlc' }); }, castpick() { openSheet({ k: 'cast' }); }, ctab(d) { ui.castTab = d.k ?? ''; mark(); }, cclear() { ui.setup.picks = []; mark(); }, crand() { ui.setup.mine = null; mark(); },
    // Only the people there are now count; those of a pack that is off stay as they were picked.
    cpick(d) {
      const was = Array.isArray(ui.setup.picks) ? ui.setup.picks : [], on = pickedNow(everyone, ui.setup).picks.some((x) => x.id === d.i);
      if (ui.castTab === 'me') { ui.setup.mine = d.i; ui.setup.picks = was.filter((x) => x !== d.i); } else ui.setup.picks = on ? was.filter((x) => x !== d.i) : [...was.filter((x) => x !== d.i), d.i];
      mark();
    }, advisor0() { ui.setup.advisor = !ui.setup.advisor; mark(); },
    again(d) { if (d.k !== 'role') ui.setup.prefer = 'random'; void freshGame(); },
    model(d) { void (d.n ? pickSeatModel(Number(d.n)) : switchModel()); }, mall() { void allModels(() => roster.clearSeatModels()); }, mrnd() { void allModels(() => roster.randomizeSeatModels()); }, advise() { void askAdvisor(); }, advstop() { if (together()) party.advisor.cancel(); },
    leave() { exit.click(); },
    fs() { fullBtn()?.click(); }, snd() { muted = !muted; store.set(MUTE_KEY, muted); mark(); },
    svdel() { savesNote = ''; ui.sheet = { k: 'saves', del: !ui.sheet.del }; mark(); }, svask(d) { ui.sheet = { ...ui.sheet, ask: d.i || undefined }; mark(); showAsk(); }, svdel1(d) { void deleteSave(d.i); }, svold() { void deleteOld(Boolean(ui.sheet?.deal)); },
    svcopy() { void onSaves(async () => { await game.slots.saveAs(); }, w('saves.copied')); },
    // The match on the table is kept first, so going to another never costs the player this one. With
    // no slot for it the same question offers to delete one, to go without keeping it, or to stay.
    svnew(d) {
      if (d.k === 'yes' || d.k === 'drop') { goTo({ new: true }, d.k === 'drop'); return; }
      savesNote = ''; ui.sheet = d.k === 'no' ? { k: 'saves' } : d.k === 'del' ? { k: 'saves', del: true, then: { new: true } } : { k: 'saves', new: true, full: toKeep() && !roomToKeep() }; mark(); showAsk();
    },
    svload(d) {
      if (d.i && (d.k === 'yes' || d.k === 'drop' || (!d.k && !toKeep()))) { goTo({ load: d.i }, d.k === 'drop'); return; }
      savesNote = ''; ui.sheet = !d.i ? { k: 'saves' } : d.k === 'del' ? { k: 'saves', del: true, then: { load: d.i } } : { k: 'saves', load: d.i, full: !roomToKeep(d.i) }; mark(); showAsk();
    },
  };
  const fixPrefer = () => { if (ui.setup.prefer !== 'random' && !boardOf(ui.setup.players, ui.setup.level)[ui.setup.prefer]) ui.setup.prefer = 'random'; mark(); };
  let starting = false;
  // The player's own new game: it is there once it is written, so a page that closes or a chat that
  // changes in between never meets half of one.
  // missing: this chat has no match to replace, or its records do not come. The core then starts one
  // at once, in a place of its own.
  async function newGame(missing = false) {
    if (starting || inFlight()) return false;
    starting = true;
    const chat = arrival.count; mark();
    try {
      const started = (missing || !game.slots) && game.save.startNew(seed(), { replace: true });
      if (!started && !game.slots) return false;
      if (!started) await game.slots.startNew({ seed: seed() });
    }
    catch (e) { console.warn('A new game did not start', e?.code || e?.message || e); return false; }
    finally { starting = false; mark(); }
    // The chat changed meanwhile: its own match is on its way.
    if (chat !== arrival.count) return true;
    arrival.done(); keeper.retry(); line = null; night = null; newPage = null; lastLive = null; roleUp = false; p = startPages(); Object.assign(ui, { sheet: null, sel: null, mind: 0 }); loadNotes(); mark();
    return true;
  }
  const freshGame = async (missing) => { if (starting) return true; const ok = await newGame(missing); if (!ok) toast(w(offline() ? 'setup.unlinked' : 'saves.failed')); return ok; };
  box.sheet.addEventListener('scroll', () => { if (ui.sheet?.k === 'cast') { castAt[ui.castTab ?? ''] = box.sheet.scrollTop; sliders(); } }, { passive: true });
  root.addEventListener('click', (e) => {
    if (!box.zoom.hidden && !e.target.closest('#wf-zoom,.strip')) zoom(false);
    // A click beside the explanation only puts it away; the bars around the page keep working.
    if (guide && !e.target.closest('#wf-guide,[data-a="guide"]')) { hideGuide(); if (e.target.closest('#wf-stage,#wf-sheet,#wf-side,#wf-tbl')) return; }
    const b = e.target.closest('[data-a]');
    if (!b || !b.dataset.a || b.disabled || !root.contains(b) || (shut() && !['copy', 'leave'].includes(b.dataset.a))) return;
    ACT[b.dataset.a]?.(b.dataset, e);
    if (dirty) paintNow();
  });
  // While the player types, a tap elsewhere on the page must not take the focus from the box.
  root.addEventListener('mousedown', (e) => { if (typing() && !e.target.closest('input,textarea,select') && e.target.closest('button,[data-a],.speech')) e.preventDefault(); });
  ta.addEventListener('compositionstart', () => { ime = true; });
  ta.addEventListener('compositionend', () => { ime = false; notes.draft = ta.value; saveNotes(); count(); if (imeQueue) { const x = imeQueue; imeQueue = ''; setTimeout(() => put(x)); } });
  ta.addEventListener('focus', () => { grow(); keyboard(); });
  ta.addEventListener('blur', () => setTimeout(() => { if (!shown) return; grow(); keyboard(); }, 60));
  for (const k of ['wheel', 'touchmove']) root.addEventListener(k, () => { userMoved = true; }, { passive: true });
  box.stage.addEventListener('scroll', anchor, { passive: true });
  root.addEventListener('input', (e) => {
    const t = e.target;
    if (t === ta) { notes.draft = ta.value; saveNotes(); count(); grow(); paintTyping(); }
    else if (t.dataset?.note) { notes.memo[t.dataset.note] = t.value; saveNotes(); }
    else if (t.id === 'wf-packsay') ui.packSay = t.value;
  });
  root.addEventListener('scroll', (e) => { const c = e.target; if (!c.classList?.contains('chips')) return; if (c.dataset.row) rowAt[c.dataset.row] = c.scrollLeft; sliders(); }, true);
  const onKey = (e) => {
    if (!booted || (!together() && barrier.blocked) || shut() || picking || !cur || covered()) return;
    if (e.key === 'Escape') { if (guide) hideGuide(true); else if (!box.zoom.hidden) zoom(false); else if (ui.sheet) ACT.close(); return; }
    if (e.isComposing || e.metaKey || e.ctrlKey || e.altKey || /INPUT|TEXTAREA|SELECT/.test(e.target?.tagName ?? '')) return;
    if (e.target?.id === 'wf-speech' && ['ArrowUp', 'ArrowDown', 'Enter'].includes(e.key)) {
      const l = [...e.target.querySelectorAll('.s')]; let i = l.findIndex((x) => x.classList.contains('kb'));
      e.preventDefault();
      if (e.key === 'Enter') { l[i]?.click(); return; }
      l[i]?.classList.remove('kb'); i = Math.max(0, Math.min(l.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)));
      l[i]?.classList.add('kb'); l[i]?.scrollIntoView({ block: 'nearest' }); say(l[i]?.textContent ?? ''); return;
    }
    if (e.key.toLowerCase() === 'q' && ui.line && padNow.on) { const [i, k] = ui.line.split(':'); e.preventDefault(); ACT.ins({ i, k }); if (dirty) paintNow(); return; }
    const k = '1234567890-='.indexOf(e.key);
    if (k >= 0 && !cur.wide && k < shown.n) { if (cur.pick) root.querySelector(`.cand[data-n="${k + 1}"]:not(:disabled)`)?.click(); else ACT.seat({ n: k + 1 }); }
    else if (e.key === 'ArrowRight') $('nx')?.click(); else if (e.key === 'ArrowLeft' && shown.page.v === 'read') ACT.prev(); else return;
    if (dirty) paintNow();
  };
  document.addEventListener('keydown', onKey);

  // ---- a table of friends. The rules, the night and the deadlines are the room's (room.mjs); the
  // page turns itself where the table does not wait: at a night, and at the player's own turn.
  const partyBox = {};
  // The night's page comes at once for the player's own part; otherwise after what was being read.
  const partyNight = () => { const n = nightOf(s0(), notes.acked); return n && (n.step || (p.at === 'live' && unread(s0(), p) === 0)) ? n : null; };
  // Who sits where is on the lobby's pictures already, so the deal keeps it.
  const castOf = (n) => Object.keys(LOOKS)[n - 1];
  const seatLook = (x, i = 0) => LOOKS[castOf(Number(String(x?.seatId ?? '').split('_')[1]) || (i + 1))]?.[0] ?? null;
  const timeoutNotice = (lt) => {
    if (!lt) return '';
    if (lt.step === 'witch' && lt.use === 'pass') return w('party.timeoutWitchPass');
    if (lt.step === 'guard' && lt.use === 'pass') return w('party.timeoutGuardPass');
    if (lt.step === 'shot' || lt.step === 'claw') return w('party.timeoutShotPass');
    return w('party.timeoutAuto');
  };
  function openParty() {
    for (const k of ['place', 'strip', 'hold', 'again']) partyBox[k] = Object.assign(document.createElement('div'), { id: k === 'place' ? 'wf-room' : `wf-${k}` });
    root.append(partyBox.place);
    party = createParty({ sdk, T, load, lang, ...partyBox, words: { title: w('top.title'), intro: w('party.intro'), level: w('setup.level'), levels: { easy: w('setup.levelEasy'), standard: w('setup.levelStandard'), advanced: w('setup.levelAdvanced') } }, castOf,
      memo: () => notes.own, keep: (x) => { notes.own = x; saveNotes(); },
      getSeen: () => p.seen, getTags: () => notes.marks,
      describe: (x) => { const seat = w('common.seatNo', { n: x.n }); return { label: w(x.night ? 'top.night' : 'top.day', { day: x.d }),
        text: x.k === 'say' ? x.text : x.k === 'vote' ? w(x.n ? 'party.didVote' : 'party.didAbstain', { seat }) : x.k === 'check' ? w('recap.check', { seat, result: w(x.wolf ? 'mark.wolf' : 'mark.good') }) : x.k === 'save' ? w('party.didSave') : x.k === 'poison' ? w('party.didPoison') : w(`recap.${x.k}`, { seat }) }; },
      look: {
        art: artUrl('bg-night'),
        seatArt: (x) => (x.kind === 'empty' ? artUrl('role-back') : artUrl('char-' + seatLook(x))),
        seatName: (x, i) => { const k = seatLook(x, i); return k ? w('cast.name.' + k) : ''; },
      },
      onAlone: () => { void alone(); }, onChange: mark, onView: partyView, onLeft: () => { Object.assign(ui, { sheet: null, sel: null }); roleUp = false; ta.blur(); partyOver(); } });
    mark();
  }
  const closeOverlayForEnd = () => { ui.sheet = null; ui.explodeAsk = false; zoom(false); hideGuide(); };
  function partyView(now, was) {
    if (was?.table.runId !== now.table.runId) {
      const selfKey = `${NOTES_KEY}:${party?.self || sdk.room?.info?.()?.self || ''}`;
      loadNotesFor(now.table.runId, selfKey); count();
      Object.assign(ui, { sheet: null, sel: null, guess: [], skipped: [], open: new Set(), pin: 'seat', mind: 0, potion: undefined, packSay: '', signal: null, explodeAsk: false });
      newPage = null; lastLive = null; watch = { key: '', since: 0 }; turnedAt = 0; lastAutoKey = '';
      lastTimeoutSeq = now.lastTimeout?.seq ?? 0;
      roleUp = false;
      if (now.phase === 'end') {
        p = toLatest(now, startPages());
        endShown = true;
        closeOverlayForEnd();
        saveNotes(selfKey);
      } else {
        endShown = false;
        const lastBeat = beatsOf(now).at(-1)?.seq ?? 0;
        p = Number.isFinite(notes.pages?.seen)
          ? { seen: Math.min(notes.pages.seen, lastBeat), at: 'live' }
          : (lastBeat ? { seen: lastBeat, at: lastBeat } : startPages());
      }
    } else {
      const to = renumber(was, now);
      p = { seen: to(p.seen), at: to(p.at) };
      notes.lines = notes.lines.map((x) => ({ ...x, i: to(x.i) }));
      if (now.phase === 'end' && was.phase !== 'end') closeOverlayForEnd();
      if (now.phase === 'night' && was.phase !== 'night') { juice('night:start'); Object.assign(ui, { sel: null, potion: undefined, packSay: '', signal: null }); }
      if (now.phase !== 'night' && was.phase === 'night') juice(now.out.length > was.out.length ? 'dawn:death' : 'dawn:safe');
      // A choice asked for again, or one that closed: what was picked for the last one goes.
      if (JSON.stringify([now.myTurn?.kind, now.myTurn?.why, now.secret.packRound]) !== JSON.stringify([was.myTurn?.kind, was.myTurn?.why, was.secret.packRound])) ui.sel = null;
      if (now.lastTimeout && now.lastTimeout.seq > lastTimeoutSeq) {
        lastTimeoutSeq = now.lastTimeout.seq;
        const msg = timeoutNotice(now.lastTimeout);
        if (msg) toast(msg);
      }
    }
    // The table comes first and the player's own card a moment later.
    if (now.role && (was?.table.runId !== now.table.runId || !was.role) && !notes.entered && now.phase === 'night' && now.day === 1) { roleUp = true; juice('card:flip'); }
    mark();
  }
  const isSheriffOutcome = (e) => e?.action?.kind === 'sheriff' || e?.action?.kind === 'badge-lost';
  // The role stays up while there is time to read it, but never over a move the player has to make.
  function partyFollow() {
    const s = s0();
    if (!inPlay()) return;
    if (roleUp) { if (!s.myTurn && s.phase === 'night') return; ACT.enter(); }
    if (s.phase === 'end') {
      if (endShown) return;
      const behind = unread(s, p);
      if (p.at === 'live') {
        if (behind === 0) { endShown = true; closeOverlayForEnd(); return; }
        if (behind === 1) {
          if (typing()) { follow(); return; }
          newPage = null; turnTo(settle(s, p)); return;
        }
        if (typing()) { follow(); return; }
        endShown = true; closeOverlayForEnd(); turnTo(toLatest(s, p)); return;
      }
      if (behind > 0) {
        if (typing()) return;
        endShown = true; closeOverlayForEnd(); turnTo(toLatest(s, p)); return;
      }
      if (Date.now() - turnedAt >= HOLD_MS && !typing()) { endShown = true; closeOverlayForEnd(); turnTo(toLatest(s, p)); return; }
      return;
    }
    if (partyNight()?.step) { if (p.at !== 'live' || unread(s, p)) { ta.blur(); turnTo(toLatest(s, p)); } return; }
    const beats = beatsOf(s), curBeat = p.at === 'live' ? null : beats.find((e) => e.seq === p.at);
    const onSheriffResult = isSheriffOutcome(curBeat), unreadSheriff = beats.find((e) => e.seq > p.seen && isSheriffOutcome(e));
    if (onSheriffResult && s.myTurn?.until != null && s.myTurn.until - party.now() <= 15_000) {
      ta.blur(); turnTo(toLatest(s, p)); return;
    }
    const last = beats.at(-1)?.seq ?? 0, behind = unread(s, p) > 0, read = Date.now() - turnedAt >= HOLD_MS && !typing();
    // What the player said last is no news to them.
    if (s.phase === 'night' && p.at === 'live' && behind && beats.every((e) => e.seq <= p.seen || e.speaker === s.viewer)) { turnTo(toLatest(s, p)); return; }
    if (s.phase === 'night' && read && (behind || p.at !== 'live') && !onSheriffResult) {
      turnTo(unreadSheriff ? { seen: unreadSheriff.seq, at: unreadSheriff.seq } : behind ? { seen: last, at: last } : toLatest(s, p));
      return;
    }
    if (s.myTurn && behind && read && p.at !== 'live' && !onSheriffResult) {
      turnTo(unreadSheriff ? { seen: unreadSheriff.seq, at: unreadSheriff.seq } : { seen: last, at: last });
      return;
    }
    if (!partyNight()) follow();
  }
  function partyBar(m) {
    const s = s0(), until = s.myTurn?.until, row = (title, body) => ({ info: true, own: true, title, body, lead: '', more: '', code: '', main: null, side: null });
    // Nothing moves until this is seen to, so it comes before the rest. Full-human tables stay quiet.
    const ai = s.phase === 'end' || !party.hasAiSeats ? null : roomAiRow(party.ai?.status, party.holder, w, party.ai?.failCount ?? 0);
    if (ai) return ai;
    if (s.takeover.length) return row(w('party.aiPlays'), w('party.aiPlaysBody'));
    if (until) return row(w('party.yourTurn'), w('party.left', { n: lastLeft ?? Math.max(0, Math.ceil((until - party.now()) / 1000)) }));
    const lastBeatSeq = beatsOf(s).at(-1)?.seq ?? 0;
    const caughtUp = unread(s, p) === 0 && (p.at === 'live' || p.at === lastBeatSeq);
    const slowTarget = slowAiDayTarget(s, m, { hasAiSeats: party.hasAiSeats, aiStatus: party.ai?.status, caughtUp });
    if (slowTarget) {
      return roomSlowRow(m.ui.waited ?? 0, slowTarget.seat, party.holder, w);
    }
    return null;
  }
  function partyTick(now) {
    clock += now - clockAt; clockAt = now;
    party.tick();
    const s = s0(), until = s.myTurn?.until, leftMs = until ? until - party.now() : null, left = leftMs !== null ? Math.max(0, Math.ceil(leftMs / 1000)) : null;
    if (left !== lastLeft) { lastLeft = left; mark(); }
    if (inPlay() && !sending && leftMs !== null && leftMs <= 900) {
      const autoKey = `${s.table.runId}|${s.day}|${s.phase}|${s.night?.step ?? s.step?.kind ?? ''}|${until}`;
      if (autoKey !== lastAutoKey) {
        const picked = autoChoiceForTimeout(s, ui);
        if (picked) {
          lastAutoKey = autoKey;
          if (tell(picked.cmd, picked.args)) toast(w('party.timeoutSentChoice'));
        }
      }
    }
    const key = s.step
      ? (s.step.kind === 'vote'
        ? `vote|${s.day}|${s.step.why ?? ''}|${s.step.open ?? ''}|${party.ai?.status ?? ''}`
        : s.step.kind === 'run'
          ? `run|${s.day}|${s.step.why ?? ''}|${party.ai?.status ?? ''}`
          : `${s.table.events.length}|${s.step.kind}|${s.step.at ?? ''}|${party.ai?.status ?? ''}`)
      : s.phase;
    if (key !== watch.key) watch = { key, since: clock };
    if (inPlay() && (p.at !== 'live' || unread(s, p))) partyFollow();
    if (dirty) paint(); else paintClock();
  }
  // Sends the move to the room lead; the updated table state arrives back as a new view.
  function tell(cmd, args) {
    if (sending) return false;
    if (!party.online) { notes.queued = undefined; toast(w('party.offline')); mark(); return false; }
    sending = true; mark();
    party.act(cmd, args).then(() => { ui.sel = null; if (cmd === 'vote') juice('vote:placed'); }, (e) => {
      console.warn('Move not sent', cmd, e?.code || e?.message || e);
      if (cmd === 'vote') notes.queued = undefined;
      if (cmd === 'speak' && !ta.value) { ta.value = notes.draft = args.text; count(); }
      toast(w('party.failed'));
    }).finally(() => { sending = false; saveNotes(); mark(); });
    return true;
  }

  // ---- lifecycle
  let timer = null;
  const ro = new ResizeObserver(measure);
  const startClock = () => { clockAt = Date.now(); timer ??= setInterval(tick, TICK_MS); };
  const stopClock = () => { clearInterval(timer); timer = null; };
  root.style.setProperty('--wf-soft-day', art('bg-day-soft')); root.style.setProperty('--wf-soft-night', art('bg-night-soft'));
  const putAway = () => { ta.blur(); booted = false; stopClock(); gen++; };
  // The player may be back from the platform's window, where a DLC can be switched.
  const dlcNow = packWatch({ chat: currentChat, list: () => sdk.workshop.list(), dlc: sdk.workshop?.dlc ? () => sdk.workshop.dlc.list() : null });
  async function lookAtPacks() { const now = await dlcNow.moved(); if (now !== packsMoved) { packsMoved = now; mark(); } }
  const barrier = createBarrier({ sdk, game, root, needs: [],
    mount: async () => { booted = true; ro.observe(root); measure(); startClock(); paintNow(); void lookAtPacks(); },
    unmount: putAway, 
    // The barrier has closed by now. If the game could not start, the page behind it may be another
    // chat's match, so the choice comes back instead.
    onNewGame: () => { void freshGame(true).then((ok) => { if (!ok) barrier.offerRestore(); }); } });
  exit = barrier.closeButton();
  sdk.on('stage:close', putAway);
  sdk.on('dispose', () => { booted = false; stopClock(); ro.disconnect(); document.removeEventListener('keydown', onKey); party?.destroy(); barrier.dispose(); dlc.dispose(); sound.close(); });

  // A restored match opens on the last page this device read; without a record, on the newest.
  // loaded: another save was opened, not the page.
  function resume({ loaded = false } = {}) {
    const s = s0(), stay = stopHolds({ paused, flying: inFlight(), moving: arrival.on }), was = marksOf(s);
    thread = was.thread || newThread(matchKey(T, s)); gen++; line = null; arrival.done(); keeper.retry(); night = null; advice = null; newPage = null; lastLive = null; room = { low: false, asked: false }; checkRoom(); paused = stay; fast = null; roleUp = false; resumed = null; ui.sheet = null; ui.sel = null; ui.guess = []; ui.skipped = [];
    loadNotes(); notes.thread = thread; count();
    // A vote chosen ahead was for the table left behind: this one asks again.
    if (loaded) notes.queued = undefined;
    if (!inPlay()) { p = startPages(); mark(); return; }
    // Left on the page that shows the player's role: the first night, which costs credits, starts
    // when the player says so. A night begun on this device is in the notes; for a save loaded
    // over the match on screen those notes tell of what came after it, unless a call still runs.
    if (notEntered(s) && (!notes.night || (loaded && !game.turn.pending?.()))) { p = startPages(); roleUp = true; notes.stopped = undefined; if (loaded) saveNotes(); turnUx.refresh(); showModels(); mark(); return; }
    if (was.stopped) paused = true;
    if (Boolean(notes.stopped) !== paused) { notes.stopped = paused || undefined; notes.stopWhen = Date.now(); }
    const r = loadedPages(s, notes.pages, opening);
    p = { seen: r.seen, at: r.at };
    const kept = nightLeft(notes.night, s, opening?.when);
    if (kept) { p = { ...p, at: 'live' }; beginNight(kept); }
    else if (s.phase === 'night' && unread(s, p) === 0 && r.fresh) p = { ...p, at: 'live' };
    // The notes still tell of the save just left: without this a reload would open on its page.
    if (loaded) saveNotes();
    const last = factsOf(s, p.seen).rows.at(-1);
    resumed = last && !night ? { day: last.day, seat: num(last.seat) } : null;
    if (started) sayWhere();
    turnUx.refresh(); showModels(); mark();
  }
  // A few words that go away by themselves; the page behind them can be read and used at once.
  function sayWhere() { if (resumed) toast(w('status.resume.title', { day: resumed.day, seat: w('common.seatNo', { n: resumed.seat }) })); resumed = null; }
  game.on('state:change', (e) => { if (together()) return; if (e.reason === 'restore') resume({ loaded: started }); else mark(); });
  game.on('slots:change', () => { if (together()) return; const none = room.none; slotsSeen = null; checkRoom(); freed(none); mark(); });

  hideBubble();
  let started = false, aloneOn = false;
  if (sdk.capabilities?.().rooms) openParty();
  // Someone with a link, or back after a reload, goes to the table: this chat's own match is read only
  // if they play alone afterwards.
  if (together()) { barrier.mounted(); booted = true; started = true; ro.observe(root); measure(); startClock(); paintNow(); } else await alone();
  async function alone() {
    if (aloneOn) { mark(); return; }
    aloneOn = true; started = false;
    // The chat may change while its match is being read: the answer was for the chat left behind then,
    // and a new game would put an end to the reading of this one's. So this one's is read first.
    // Nothing after the loop waits before the page is settled: a change there would lose its cover.
    let restored = false, readIn = -1, chat;
    const first = currentChat().then((id) => { here ??= id; });
    game.on('state:change', (e) => { if (e.reason === 'restore') readIn = arrival.count; });
    do {
      chat = arrival.count;
      restored = await game.save.restore();
      if (chat === arrival.count) await barrier.whenPlayable();
      restored ||= readIn === chat;
      if (!restored && chat === arrival.count) await first;
    } while (chat !== arrival.count);
    if (!restored && !barrier.restoreOffered) {
      if (game.save.startNew(seed()) === false) barrier.offerRestore();
      arrival.done();
    }
    // This chat was playing a match of the version before: say why it is not here.
    if (!restored) { updated = oldSaves(sdk.save, def.id).some((x) => x.conversation && x.conversation === here); }
    if (restored) resume(); else { loadNotes(); count(); }
    await barrier.mounted();
    if (!booted) { booted = true; ro.observe(root); measure(); startClock(); }
    // A step left on its way is checked by the turn component, which then finishes that turn.
    started = true; soonTill = Date.now() + 1500;
    void lookAtPacks();
    turnUx.refresh();
    mark(); paintNow(); sayWhere();
    // After the save is back: what comes with a reload is told on the page it belongs to.
    void dlc.load();
  }
  function partyOver() { endShown = false; if (aloneOn) resume(); else p = startPages(); mark(); }

  async function currentChat() {
    try { return (await sdk.archive.list()).items.find((x) => x.isCurrent)?.id ?? null; } catch { return null; }
  }
}
export { LOOKS, PERSONAS, chooseOptions, livePage, holds };
