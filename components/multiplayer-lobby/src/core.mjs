/**
 * What the room screens show, worked out from `sdk.room`, community/multiplayer-seats and
 * community/multiplayer-turns. No DOM here. One rule matters more than the rest: who is offline and
 * who hosts are read from the seats snapshot only, never from `sdk.room` directly, because the
 * snapshot is what stays the same for everyone while a card hides presence.
 */

/** Shorter drops are not shown: most lines are back by then. */
export const SOFT_MS = 3000;
/** How long a notice stays. */
export const NOTICE_MS = 5000;
/** Writing longer than this lets the host hand the turn to AI. */
export const SLOW_MS = 90_000;
/** How long a pressed Start may wait for the table before it can be pressed again. */
const START_MS = 5000;
/** Where the room keeps what the host chose of the card's own settings. */
const CHOICES = 'ui.choices';

const ERROR_KEYS = { NETWORK: 'errNetwork', ROOM_FULL: 'errFull', ROOM_UNAVAILABLE: 'errGone', NOT_IN_ROOM: 'errGone' };

export function createRoomUiCore({
  sdk,
  seats,
  turns = null,
  /** Friends may still sit down after the start, as in a group chat. Otherwise the start locks the seats. */
  openSeats = false,
  minPlayers = 2,
  sizes = null,
  /** The card's own settings: [{ key, label, value, options: (size) => [{ value, label }] }]. */
  choices = [],
  /** Whether this page can play AI in a room, or a function that tells. Pages may differ: the host's
   * counts for the empty seats, and the others read what the host's made of it. 'always': AI has a part
   * even when a person sits on every seat. */
  ai = true,
  /** AI gave no answer and the game waits, where the card finds that out itself: { read(), retry() }. */
  failed = null,
  /** Whether anybody is still playing, where the card finds that out itself: { read(), resume() }. */
  idle = null,
  onStart = () => seats.lock(),
  started = () => seats.snapshot().locked,
  /** The match is over and its result is on the page. */
  over = () => false,
  /** What was done for this player while they were away, where the card keeps it itself: { items(), clear() }. */
  missed = null,
  now = () => sdk.room.now(),
  schedule = (fn, ms) => setTimeout(fn, ms),
  cancel = (t) => clearTimeout(t),
}) {
  const room = sdk.room;
  const listeners = new Set();
  let timer = null, disposed = false, filling = false;
  let wakeAt = Infinity;
  let downSince = null;
  let lastHost = null, notice = null;
  let busy = null, error = null, endReason = null;
  // Why the last press on the AI bar was refused, for as long as the bar says the same.
  let aiError = null, aiKind = null;
  // The room that was opened after this one, for whoever was away until this one had ended.
  let endNext = null;
  // The room the lead's device keeps the choices of, and what it knows before the room answers.
  let kept = null;

  const leading = () => Boolean(room.info() && room.lead.get()?.self);
  const chosen = () => {
    const { code } = room.info();
    return { ...room.data.get(CHOICES), ...(kept?.code === code && leading() ? kept.set : {}) };
  };
  /** What holds for a setting at a table of this size: the host's choice while the size offers it. */
  function settle(c, size) {
    const options = c.options(size), has = (v) => options.some((o) => o.value === v), was = room.info() ? chosen()[c.key] : undefined;
    return { options, value: has(was) ? was : has(c.value) ? c.value : options.at(-1)?.value };
  }
  /** Only the lead's device may write the room's data, and the host need not be the lead: the host asks,
   * the lead looks who is asking. */
  async function keepChoices(set) {
    const { code } = room.info();
    kept = { code, set: { ...chosen(), ...set } };
    await room.data.set(CHOICES, kept.set);
  }
  function onMessage(m) {
    const set = m?.data?.$part === CHOICES && m.data.set;
    if (!set || !leading() || started() || m.from !== room.info().host) return;
    const c = choices.find((x) => x.key === set.key);
    if (c && settle(c, seats.snapshot().seats.length).options.some((o) => o.value === set.value)) keepChoices({ [c.key]: set.value }).catch(() => {}).then(refresh);
  }
  /** Everyone sees the same from the start, whatever their own device would have begun with. */
  function firstChoices() {
    if (!choices.length || !leading() || room.connection() !== 'online' || started() || kept?.code === room.info().code) return;
    if (room.data.get(CHOICES)) return;
    keepChoices(Object.fromEntries(choices.map((c) => [c.key, c.value]))).catch(() => { kept = null; });
  }

  /** Asks for a redraw when the clock passes `at`. Collected while a view is worked out. */
  const wake = (at) => { if (at > now()) wakeAt = Math.min(wakeAt, at); };
  const past = (at) => { if (now() >= at) return true; wake(at); return false; };

  function track() {
    if (!room.info()) { downSince = null; lastHost = null; return; }
    const state = room.connection();
    if (state === 'reconnecting') downSince ??= now();
    else {
      downSince = null;
      if (state === 'online' && error === 'errNetwork') error = null;
    }
    const snap = seats.snapshot();
    if (!snap.hostId) return;
    // Once the next room is open the old host is simply over there.
    if (lastHost && lastHost !== snap.hostId && !room.info().next) notice = { host: snap.hostId, until: now() + NOTICE_MS };
    lastHost = snap.hostId;
  }

  /** AI is on for the empty seats, and the host's page has none: say so to everyone. */
  function settleFill() {
    const snap = seats.snapshot();
    if (openSeats || filling || !snap.aiFill || snap.locked || snap.hostId !== room.info()?.self || hasAi()) return;
    filling = true;
    Promise.resolve(seats.configure({ aiFill: false })).catch(() => {}).finally(() => { filling = false; });
  }

  /** The lead's own member list loses people who leave a hidden table; their seats stay, so count those too. */
  const headcount = (snap) => (snap.hideOffline ? new Set([...snap.seatedMemberIds, ...room.members().map((m) => m.id)]).size : room.members().length);

  const hasAi = () => Boolean(typeof ai === 'function' ? ai() : ai);

  const aiStatus = () => (sdk.capabilities?.().roomAi === true && hasAi() ? sdk.room.ai?.status?.() ?? null : null);
  /** Whether AI has a part in this game, as far as everyone may know. At a table that hides who dropped, the
   * seats do not tell that one was taken over, so a full table of people stays silent: a bar would tell. */
  const aiPlays = (snap) => openSeats || (typeof ai === 'function' ? ai() : ai) === 'always' || snap.seats.some((s) => s.kind !== 'human' || s.takeover);

  const nameOf = (id, snap) => snap.seats.find((s) => s.memberId === id)?.name
    ?? room.members().find((m) => m.id === id)?.name ?? '';

  function stripView(info, snap) {
    if (downSince !== null) return past(downSince + SOFT_MS) ? { kind: 'off', key: 'reconnecting' } : null;
    // Coming back shows by itself, and a new host matters only to the one who can now do more.
    return notice?.host === info.self && !past(notice.until) ? { kind: 'note', key: 'hostSelf' } : null;
  }

  function seatView(s, info, snap) {
    const self = s.memberId === info.self;
    const watched = s.kind === 'human' && !self && !snap.hideOffline;
    const offline = watched && s.presence === 'offline';
    const dim = offline || (watched && s.awaySince !== null && past(s.awaySince + SOFT_MS));
    return { seatId: s.seatId, kind: s.kind, memberId: s.memberId, name: s.name, avatarUrl: s.avatarUrl, self, host: s.kind === 'human' && s.memberId === snap.hostId, dim, offline };
  }

  function lobbyView(info, snap, list) {
    const isHost = snap.hostId === info.self;
    const n = list.filter((s) => s.kind === 'human').length;
    const left = list.filter((s) => s.kind === 'empty').length;
    const alone = headcount(snap) < 2, fills = snap.aiFill && (!isHost || hasAi());
    const key = alone ? 'lobbyAlone' : !left ? 'lobbyFull' : openSeats ? 'lobbyOpen' : fills ? 'lobbyFill' : 'lobbyNeed';
    return {
      seats: list,
      status: { key, n, left },
      isHost,
      hostName: nameOf(snap.hostId, snap),
      canInvite: !info.locked,
      primary: !isHost ? null : alone && !info.locked ? 'invite' : 'start',
      canStart: isHost && n >= minPlayers && (!left || openSeats || fills),
      canSit: snap.canSit,
      canStand: !isHost && Boolean(snap.selfSeat) && snap.canSpectate,
      watching: snap.spectators.map((m) => m.name),
      sizes: isHost && sizes ? sizes.map((size) => ({ n: size, on: size === list.length, disabled: size < n })) : null,
      size: list.length,
      choices: choices.map((c) => {
        const { options, value } = settle(c, list.length);
        return { key: c.key, label: c.label, text: options.find((o) => o.value === value)?.label ?? '', options: isHost && options.length > 1 ? options.map((o) => ({ ...o, on: o.value === value })) : null };
      }),
      aiFill: openSeats || (isHost ? !hasAi() : !snap.aiFill) ? null : snap.aiFill,
      fill: isHost && !openSeats && hasAi() ? snap.aiFill : null,
    };
  }

  const watching = () => Boolean(room.members().find((m) => m.id === room.info()?.self)?.spectator);

  function holdView(info, snap) {
    if (!started() || over() || room.connection() !== 'online') return null;
    // Every player is away, so nobody runs the match; the platform tells the watchers. No clock leads
    // anywhere meanwhile, and no button here would be heard.
    if (info.leadPaused) return null;
    // Nobody played for a round: AI waits until somebody, anybody, says that they are here.
    const step = turns?.snapshot(), still = idle ? idle.read() : step && { status: step.idleStatus, promptDeadlineAt: step.idlePromptDeadlineAt };
    if (still?.status === 'paused') return { kind: 'paused', ai: hasAi() };
    if (still?.status === 'prompting') {
      const left = Math.max(0, still.promptDeadlineAt - now());
      wake(still.promptDeadlineAt - Math.floor((left - 1) / 1000) * 1000);
      return { kind: 'idle', seconds: Math.ceil(left / 1000) };
    }
    if (!step) return null;
    if (step.status !== 'open') return null;
    const canSkip = snap.hostId === info.self;
    const waited = step.mode === 'sequential' ? [step.activeActorId] : step.missing;
    if (!snap.hideOffline) {
      const away = snap.seats
        .filter((s) => waited.includes(s.seatId) && s.memberId !== info.self && !s.takeover && s.awaySince !== null && past(s.awaySince + SOFT_MS))
        .sort((a, b) => a.graceEndsAt - b.graceEndsAt)[0];
      if (away) {
        const left = Math.max(0, away.graceEndsAt - now());
        wake(away.graceEndsAt - Math.floor((left - 1) / 1000) * 1000);
        return { kind: 'away', seatId: away.seatId, name: away.name, seconds: Math.ceil(left / 1000), progress: 1 - left / (away.graceEndsAt - away.awaySince), canSkip, ai: hasAi() };
      }
    }
    if (step.deadlineAt !== null) {
      const left = step.remainingMs(now());
      wake(step.deadlineAt - Math.floor((left - 1) / 1000) * 1000);
      return { kind: 'deadline', seconds: Math.ceil(left / 1000), progress: 1 - left / (step.deadlineAt - step.startedAt) };
    }
    if (snap.hideOffline || step.mode !== 'sequential' || !canSkip) return null;
    const writer = snap.seats.find((s) => s.seatId === step.activeActorId);
    if (writer?.kind !== 'human' || writer.memberId === info.self || writer.takeover || writer.presence !== 'online') return null;
    return past(step.startedAt + SLOW_MS) ? { kind: 'slow', seatId: writer.seatId, name: writer.name, canSkip, ai: hasAi() } : null;
  }

  /** What stops the AI, and whose press gets it going. Nobody but the payer learns why credits ran short. */
  function aiView(info, snap, hold) {
    if (!started() || over() || room.connection() !== 'online' || info.leadPaused || ['idle', 'paused'].includes(hold?.kind)) return null;
    const status = aiStatus(), told = aiError ? { error: aiError } : {};
    if (!status || !aiPlays(snap)) return null;
    if (status === 'needs_payer' || status === 'payer_short') return { kind: 'pay', ...told };
    if (status !== 'ready') return { kind: 'off' };
    if (!failed?.read()) return null;
    const lead = room.lead.get();
    return { kind: 'failed', retry: Boolean(lead?.self), name: snap.hideOffline ? '' : nameOf(lead?.id, snap), ...told };
  }

  function recapView(snap) {
    if (!(missed ?? turns) || !started() || room.connection() !== 'online') return null;
    const items = missed ? missed.items() : turns.snapshot().myMissedSteps;
    return items.length ? { items, returning: snap.selfNotice === 'pending-return' } : null;
  }

  /** After the result: only the host opens the next room; the others tell the host, then follow. */
  function rematchView(info, snap) {
    if (!over()) return null;
    if (!info) return { step: endNext ? 'join' : 'gone' };
    const here = room.members(), isHost = snap.hostId === info.self;
    // Players tell the host; people who watch are on the list for a seat.
    const wants = [...snap.rematch.wishes, ...snap.nextRoundQueue];
    const asked = snap.rematch.selfWantsRematch || snap.nextRoundQueue.includes(info.self);
    return {
      step: info.next ? 'join' : isHost ? 'open' : asked ? 'asked' : 'ask',
      hostName: nameOf(snap.hostId, snap),
      wanted: isHost && !info.next ? here.filter((m) => m.id !== info.self && wants.includes(m.id)).map((m) => m.name) : [],
    };
  }

  /** For someone who watches: a seat now where the card allows it, or else one in the next room. */
  function watchView(info, snap) {
    if (over() || !watching()) return null;
    return { sit: openSeats && snap.canSit, asked: openSeats ? null : snap.nextRoundQueue.includes(info.self) };
  }

  function view() {
    wakeAt = Infinity;
    const info = room.info();
    const base = { phase: 'none', online: room.connection() === 'online', strip: null, lobby: null, hold: null, ai: null, recap: null, watch: null, rematch: null, busy, error, endReason };
    if (!info) return { ...base, rematch: rematchView(null) };
    if (room.connection() === 'replaced') return { ...base, phase: 'replaced' };
    const snap = seats.snapshot();
    const list = snap.seats.map((s) => seatView(s, info, snap));
    const playing = Boolean(started());
    const hold = holdView(info, snap);
    return {
      ...base,
      phase: playing ? 'play' : 'lobby',
      members: headcount(snap),
      host: snap.hostId,
      seats: list,
      strip: stripView(info, snap),
      lobby: playing ? null : lobbyView(info, snap, list),
      hold,
      ai: aiView(info, snap, hold),
      recap: recapView(snap),
      watch: playing ? watchView(info, snap) : null,
      rematch: playing ? rematchView(info, snap) : null,
    };
  }

  function refresh() {
    if (disposed) return;
    track();
    firstChoices();
    settleFill();
    let v = view();
    if (aiKind !== (v.ai?.kind ?? null)) {
      aiKind = v.ai?.kind ?? null;
      if (aiError) { aiError = null; v = view(); }
    }
    if (timer !== null) cancel(timer);
    timer = wakeAt === Infinity ? null : schedule(() => { timer = null; refresh(); }, Math.max(16, wakeAt - now()));
    for (const fn of listeners) fn(v);
  }

  /** Runs one press: the button waits for the answer, and a refusal is said in plain words. The way out
   * (now) does not wait for a press before it. */
  async function act(name, fn, { offline = false, now: atOnce = false } = {}) {
    if ((busy && (!atOnce || busy === name)) || disposed) return false;
    let ok = true;
    error = aiError = null;
    // sdk.room holds messages until the line is back. A press must not take effect minutes later.
    if (!offline && room.info() && room.connection() !== 'online') { error = 'errNetwork'; refresh(); return false; }
    busy = name;
    refresh();
    try { await fn(); } catch (e) { ok = false; error = ERROR_KEYS[e?.code] ?? 'errOther'; }
    if (busy === name) busy = null;
    refresh();
    return ok;
  }

  const pay = () => room.open('payment');
  const actAi = async (name, fn) => {
    const ok = await act(name, fn);
    if (!ok && error) { aiError = error; error = null; refresh(); }
    return ok;
  };

  /** The start takes effect on the lead's device; keep the button pressed until it shows here too. */
  const until = (ready) => new Promise((resolve) => {
    let t = null;
    const done = () => { listeners.delete(check); cancel(t); resolve(ready()); };
    const check = () => { if (ready()) done(); };
    t = schedule(done, START_MS);
    listeners.add(check);
    check();
  });

  const offs = [
    seats.subscribe(refresh),
    turns?.subscribe(refresh),
    sdk.on('room:message', onMessage),
    sdk.on('room:ai', refresh),
    sdk.on('room:data', ({ key }) => { if (key === CHOICES) refresh(); }),
    sdk.on('room:change', () => { endReason = null; endNext = null; refresh(); }),
    sdk.on('room:end', ({ reason, next }) => { endReason = reason; endNext = ['ended', 'expired'].includes(reason) ? next ?? null : null; refresh(); }),
  ];
  refresh();

  return {
    view,
    refresh,
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    invite: () => act('invite', () => room.open('invite')),
    members: () => act('members', () => room.open('members'), { offline: true }),
    member: (id) => act('member', () => room.open('member', id), { offline: true }),
    sit: () => act('sit', () => seats.sit()),
    stand: () => act('stand', () => seats.spectate()),
    leave: () => act('leave', () => room.leave(), { offline: true, now: true }),
    start: () => act('start', async () => {
      await onStart();
      await until(() => Boolean(started()));
      // AI waits for somebody to pay. The page asks the one who pressed; the game does not wait for it, and the bar stays.
      if (started() && aiStatus() === 'needs_payer' && aiPlays(seats.snapshot())) Promise.resolve(pay()).catch(() => {});
    }),
    /** Opens the platform's page where anyone in the room can pay for the AI. */
    pay: () => actAi('pay', pay),
    /** The device that runs the game asks the AI again. */
    askAgain: () => actAi('askAgain', () => failed.retry()),
    resize: (n) => act('resize', async () => {
      // Grow the room first and shrink it last, so that it always has a place for every seat.
      if (n > room.info().capacity) await room.update({ capacity: n });
      await seats.configure({ count: n });
      if (n < room.info().capacity) await room.update({ capacity: n });
    }),
    /** The host picks one of the card's own settings. */
    choose: (key, value) => act('choose', async () => {
      if (leading()) { await keepChoices({ [key]: value }); return; }
      await room.send({ to: 'lead', data: { $part: CHOICES, set: { key, value } }, keep: true });
      if (!await until(() => room.data.get(CHOICES)?.[key] === value)) throw Object.assign(new Error('No answer'), { code: 'NETWORK' });
    }),
    /** What was chosen, for the start of the game. */
    choice(key) { const c = choices.find((x) => x.key === key); return c && settle(c, seats.snapshot().seats.length).value; },
    fill: (on) => act('fill', () => seats.configure({ aiFill: on })),
    takeOver: () => act('takeOver', async () => { const seatId = view().hold?.seatId; if (seatId) await seats.setTakeover(seatId, true); }),
    /** Someone is here after all: the game goes on. Anyone in the room may say so. */
    resume: () => act('resume', () => (idle ?? turns).resume()),
    /** Asks for another match: the host is told. Someone who watches gets a seat in it. */
    wantNext: (on = true) => act('wantNext', () => (watching() ? seats.queueForNextRound(on) : seats.wantRematch(on))),
    /** The host opens the next room, the others go into the one that is open. Build seats, turns and
     * this again afterwards: they belong to the room that was left. */
    next: () => act('next', async () => {
      if (!room.info()) { await room.join({ code: endNext }); return; }
      const sit = watching() && seats.snapshot().nextRoundQueue.includes(room.info().self);
      await room.next();
      // A full room keeps them watching; the lobby there shows it.
      if (sit) await room.spectate(false).catch(() => {});
    }),
    closeRecap: () => act('closeRecap', () => (missed ?? { clear: () => turns.clearRecap() }).clear()),
    useHere: () => act('useHere', () => room.join(), { offline: true }),
    destroy() {
      disposed = true;
      if (timer !== null) cancel(timer);
      timer = null;
      listeners.clear();
      for (const off of offs) if (typeof off === 'function') off();
    },
  };
}
