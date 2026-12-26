/**
 * Headless multiplayer seat, AI-fill, offline takeover, next-turn handback,
 * privacy isolation, and rematch carryover logic on top of public `sdk.room`.
 *
 * Known platform boundary: the current room lead executes authoritative state
 * transitions on their device and therefore receives lead-only keys
 * (`<prefix>.lead`). `snapshot()` always returns the player-safe view (even on
 * the lead's device when `hideOffline` is enabled); authoritative game code
 * should read `leadState()` when `sdk.room.lead.get().self` is true.
 */

export const DEFAULT_KEY_PREFIX = 'seats';

const KEY_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,32}$/;

const clone = (v) => (v === undefined ? v : JSON.parse(JSON.stringify(v)));
const sameJson = (a, b) => JSON.stringify(a) === JSON.stringify(b);

function assertPrefix(prefix) {
  if (typeof prefix !== 'string' || !KEY_RE.test(prefix)) {
    throw new TypeError(`Invalid keyPrefix "${prefix}": must match ${KEY_RE}`);
  }
  return prefix;
}

function makeSeatIds(count, seatIds) {
  if (Array.isArray(seatIds) && seatIds.length > 0) {
    const out = [];
    const seen = new Set();
    for (const id of seatIds) {
      if (typeof id !== 'string' || !id || seen.has(id)) {
        throw new TypeError(`Invalid or duplicate seatId: ${String(id)}`);
      }
      seen.add(id);
      out.push(id);
    }
    return out;
  }
  const n = Number.isInteger(count) && count >= 1 ? count : 6;
  return Array.from({ length: n }, (_, i) => `seat_${i + 1}`);
}

function emptySeat(seatId) {
  return {
    seatId,
    kind: 'empty',
    memberId: null,
    name: '',
    avatarUrl: '',
    control: 'none',
    takeover: false,
    pendingReturn: false,
    awaySince: null,
    aiLabel: null,
    reservedFor: null,
  };
}

function aiSeat(seatId, label = null) {
  const clean = typeof label === 'string' && label.trim() ? label.trim() : null;
  return {
    seatId,
    kind: 'ai',
    memberId: null,
    name: clean ?? '',
    avatarUrl: '',
    control: 'ai',
    takeover: false,
    pendingReturn: false,
    awaySince: null,
    aiLabel: clean,
    reservedFor: null,
  };
}

function humanSeat(seatId, member) {
  return {
    seatId,
    kind: 'human',
    memberId: member.id,
    name: member.name ?? '',
    avatarUrl: member.avatarUrl ?? '',
    control: 'human',
    takeover: false,
    pendingReturn: false,
    awaySince: null,
    aiLabel: null,
    reservedFor: null,
  };
}

function projectPublic(state) {
  const hide = Boolean(state.hideOffline);
  return {
    v: 1,
    seatIds: [...state.seatIds],
    locked: Boolean(state.locked),
    aiFill: Boolean(state.aiFill),
    hideOffline: hide,
    hostId: state.displayedHostId ?? null,
    nextRoundQueue: [...state.nextRoundQueue],
    rematch: {
      initiatedBy: state.rematch.initiatedBy ?? null,
      requestedBy: [...state.rematch.requestedBy],
      nextRoomCode: state.rematch.nextRoomCode ?? null,
      carryover: state.rematch.carryover ? clone(state.rematch.carryover) : null,
      joinedNext: [...state.rematch.joinedNext],
      fundingReset: true,
    },
    seats: state.seatIds.map((id) => {
      const s = state.seats[id] ?? emptySeat(id);
      if (hide) {
        return {
          seatId: s.seatId,
          kind: s.kind,
          memberId: s.memberId,
          name: s.name,
          avatarUrl: s.avatarUrl,
          control: s.kind === 'human' ? 'human' : s.control,
          takeover: null,
          pendingReturn: null,
          awaySince: null,
          reservedFor: s.reservedFor ?? null,
        };
      }
      return {
        seatId: s.seatId,
        kind: s.kind,
        memberId: s.memberId,
        name: s.name,
        avatarUrl: s.avatarUrl,
        control: s.control,
        takeover: Boolean(s.takeover),
        pendingReturn: Boolean(s.pendingReturn),
        awaySince: s.awaySince ?? null,
        reservedFor: s.reservedFor ?? null,
      };
    }),
  };
}

function noticeOfSeat(seat) {
  if (!seat || seat.kind !== 'human') {
    return { takeover: false, pendingReturn: false, notice: null };
  }
  const notice = seat.pendingReturn ? 'pending-return' : seat.takeover ? 'takeover' : null;
  return {
    takeover: Boolean(seat.takeover),
    pendingReturn: Boolean(seat.pendingReturn),
    notice,
  };
}

function isBenignLeadError(err) {
  const code = err?.code;
  return code === 'NOT_ALLOWED' || code === 'OUTDATED' || code === 'NETWORK' || code === 'ROOM_UNAVAILABLE' || code === 'NOT_IN_ROOM';
}

export function createRoomSeats(options = {}) {
  const {
    sdk,
    keyPrefix = DEFAULT_KEY_PREFIX,
    seatIds: initialSeatIds,
    count: initialCount,
    hiddenInfo = false,
    hideOffline: explicitHideOffline,
    aiFill: defaultAiFill = true,
    takeoverOnOffline = true,
    handback = 'next-turn',
    autoSeat = true,
    carryover = null,
    missingPolicy: defaultMissingPolicy = 'empty',
    openNextRoom: defaultOpenNextRoom = null,
    restorePresenceOnRoundEnd: defaultRestorePresenceOnRoundEnd = true,
    now: nowFn,
  } = options;

  if (!sdk || !sdk.room || typeof sdk.on !== 'function') {
    throw new TypeError('createRoomSeats requires { sdk: { room, on } }');
  }
  if (handback !== 'next-turn' && handback !== 'immediate') {
    throw new TypeError('handback must be "next-turn" or "immediate"');
  }

  const prefix = assertPrefix(keyPrefix);
  const { room } = sdk;
  const leadKey = `${prefix}.lead`;
  const publicKey = `${prefix}.public`;
  const selfKeyOf = (memberId) => `${prefix}.self.${memberId}`;
  const getNow = () => (typeof nowFn === 'function' ? nowFn() : typeof room.now === 'function' ? room.now() : Date.now());

  const defaultHideOffline = () => {
    if (typeof explicitHideOffline === 'boolean') return explicitHideOffline;
    if (hiddenInfo === true) return true;
    return room.info()?.presence === 'lead';
  };

  let disposed = false;
  let ended = false;
  let endedNextCode = null;
  let lastKnownSelfId = null;
  let lastKnownCarryover = null;
  let localWantRematch = false;
  let localWantSentToHost = null;
  const hostWishes = new Set();
  let lastWishScanSeq = 0;
  let running = false;
  let again = false;
  let retryTimer = null;
  let consecutivePumpFailures = 0;
  let pendingCallbacks = [];
  const listeners = new Set();

  function clearRetryTimer() {
    if (retryTimer !== null) {
      clearTimeout(retryTimer);
      retryTimer = null;
    }
  }

  function schedulePumpRetry(minDelayMs = 0) {
    if (disposed || ended || retryTimer !== null) return;
    const backoff = consecutivePumpFailures > 0
      ? Math.min(2000, 80 * (2 ** Math.min(5, consecutivePumpFailures - 1)))
      : 0;
    const delay = Math.max(minDelayMs, backoff);
    if (delay <= 0) {
      queueMicrotask(() => {
        if (!disposed && !ended) void pump();
      });
      return;
    }
    retryTimer = setTimeout(() => {
      retryTimer = null;
      if (!disposed && !ended) void pump();
    }, delay);
    retryTimer?.unref?.();
  }

  async function syncHostWishes() {
    if (disposed || ended) return;
    const info = safeRoomInfo();
    if (!info || info.host !== info.self || room.connection() !== 'online') return;
    try {
      let cursor = lastWishScanSeq;
      let changed = false;
      for (;;) {
        const res = await room.messages({ after: cursor, limit: 200 });
        for (const m of res.items) {
          if (m.seq !== null && m.seq > cursor) cursor = m.seq;
          if (m.data?.$part === prefix && m.data?.t === 'rematchWish' && m.from && m.from !== info.self) {
            if (m.data.on === false) {
              if (hostWishes.delete(m.from)) changed = true;
            } else if (!hostWishes.has(m.from)) {
              hostWishes.add(m.from);
              changed = true;
            }
          }
        }
        if (!res.more || res.items.length === 0) break;
      }
      lastWishScanSeq = cursor;
      if (changed) emitChange();
    } catch { /* ignore transient offline/network errors */ }
  }

  function maybeResendRematchWish() {
    if (disposed || ended || !localWantRematch) return;
    const info = safeRoomInfo();
    if (!info || room.connection() !== 'online') return;
    if (info.next) {
      localWantRematch = false;
      localWantSentToHost = null;
      return;
    }
    if (!info.host || info.host === info.self) {
      // We became host ourselves — no need to send a wish to ourselves!
      localWantRematch = false;
      localWantSentToHost = null;
      return;
    }
    const me = safeRoomMembers().find((m) => m.id === info.self);
    if (me?.spectator) {
      localWantRematch = false;
      localWantSentToHost = null;
      return;
    }
    if (localWantSentToHost === info.host) return;
    const targetHost = info.host;
    localWantSentToHost = targetHost;
    room.send({
      to: [targetHost],
      data: { $part: prefix, t: 'rematchWish', on: true },
      keep: true,
    }).catch(() => {
      if (localWantSentToHost === targetHost) localWantSentToHost = null;
    });
  }

  function emitChange() {
    if (disposed || listeners.size === 0) return;
    const snap = snapshot();
    for (const fn of [...listeners]) {
      try { fn(snap); } catch { /* listener errors do not break state sync */ }
    }
  }

  function safeRoomInfo() {
    try { return room.info(); } catch { return null; }
  }

  function safeRoomMembers() {
    try { return room.members(); } catch { return []; }
  }

  function safeRoomLead() {
    try { return room.lead.get(); } catch { return { id: null, term: 0, self: false }; }
  }

  function safeDataGet(key) {
    try { return room.data.get(key); } catch { return undefined; }
  }

  function safeDataVersion(key) {
    try { return room.data.version(key); } catch { return null; }
  }

  function ensurePresenceMatches(hide) {
    const info = safeRoomInfo();
    if (!info) return;
    const desired = hide ? 'lead' : 'everyone';
    if (info.presence === desired) return;
    // Per sdk.room contract, only current lead may change `presence`.
    if (!safeRoomLead().self) return;
    room.update({ presence: desired }).catch(() => {});
  }

  function buildInitialState() {
    const info = safeRoomInfo();
    const members = safeRoomMembers();
    const hide = defaultHideOffline();
    const ids = carryover?.seatIds?.length
      ? makeSeatIds(undefined, carryover.seatIds)
      : makeSeatIds(initialCount ?? info?.capacity ?? 6, initialSeatIds);

    const seats = {};
    for (const id of ids) seats[id] = emptySeat(id);

    if (carryover && Array.isArray(carryover.seats)) {
      for (const prev of carryover.seats) {
        if (!seats[prev.seatId]) continue;
        if (prev.kind === 'ai') {
          seats[prev.seatId] = aiSeat(prev.seatId, prev.aiLabel ?? prev.name ?? null);
        } else if (prev.kind === 'human' && prev.memberId) {
          seats[prev.seatId] = {
            ...emptySeat(prev.seatId),
            reservedFor: prev.memberId,
          };
        }
      }
    }

    const state = {
      v: 1,
      seatIds: ids,
      locked: false,
      aiFill: Boolean(defaultAiFill),
      hideOffline: hide,
      displayedHostId: info?.host ?? null,
      doneSeq: 0,
      seats,
      nextRoundQueue: [],
      carryoverQueue: Array.isArray(carryover?.nextRoundQueue) ? [...carryover.nextRoundQueue] : [],
      pendingCarryoverMembers: [],
      carryoverPolicy: carryover?.missingPolicy ?? defaultMissingPolicy,
      selfNotices: {},
      rematch: {
        initiatedBy: null,
        requestedBy: [],
        nextRoomCode: null,
        carryover: null,
        joinedNext: [],
        fundingReset: true,
      },
    };

    reconcileMembers(state, members, info);
    return state;
  }

  function seatOfMember(state, memberId) {
    for (const id of state.seatIds) {
      const s = state.seats[id];
      if (s && s.kind === 'human' && s.memberId === memberId) return s;
    }
    return null;
  }

  function firstOpenSeat(state, allowReserved = false) {
    for (const id of state.seatIds) {
      const s = state.seats[id];
      if (s && s.kind === 'empty' && (allowReserved || !s.reservedFor)) return s;
    }
    return null;
  }

  function sitMember(state, member, preferredSeatId = null) {
    if (!member || member.spectator) return false;
    if (state.locked) return false;
    const current = seatOfMember(state, member.id);
    if (preferredSeatId) {
      const target = state.seats[preferredSeatId];
      if (!target) return false;
      if (target.seatId === current?.seatId) return false;
      if (target.kind !== 'empty') return false;
      if (target.reservedFor && target.reservedFor !== member.id) return false;
      if (current) state.seats[current.seatId] = emptySeat(current.seatId);
      state.seats[target.seatId] = humanSeat(target.seatId, member);
      state.nextRoundQueue = state.nextRoundQueue.filter((id) => id !== member.id);
      return true;
    }
    if (current) return false;
    const reservedForMe = state.seatIds
      .map((id) => state.seats[id])
      .find((s) => s && s.kind === 'empty' && s.reservedFor === member.id);
    const slot = reservedForMe ?? firstOpenSeat(state, false);
    if (!slot) return false;
    state.seats[slot.seatId] = humanSeat(slot.seatId, member);
    state.nextRoundQueue = state.nextRoundQueue.filter((id) => id !== member.id);
    return true;
  }

  function reconcileMembers(state, members, info) {
    let changed = false;
    const byId = new Map(members.map((m) => [m.id, m]));
    const now = getNow();

    if (!state.hideOffline && info?.host && state.displayedHostId !== info.host) {
      state.displayedHostId = info.host;
      changed = true;
    } else if (!state.displayedHostId && info?.host) {
      state.displayedHostId = info.host;
      changed = true;
    }

    // Prune nextRoundQueue: under hideOffline, never prune missing (!m) members (could be quietExit -> side-channel leak!)
    const nextQ = state.nextRoundQueue.filter((id) => {
      const m = byId.get(id);
      if (!m) return Boolean(state.hideOffline);
      return m.spectator;
    });
    if (!sameJson(nextQ, state.nextRoundQueue)) {
      state.nextRoundQueue = nextQ;
      changed = true;
    }

    // Reconcile each seated human against live member presence
    for (const seatId of state.seatIds) {
      const s = state.seats[seatId];
      if (!s || s.kind !== 'human' || !s.memberId) continue;
      const m = byId.get(s.memberId);

      if (!m) {
        // Member left or was removed from room
        if (!state.locked && !state.hideOffline) {
          state.seats[seatId] = emptySeat(seatId);
          changed = true;
        } else if (takeoverOnOffline) {
          if (s.control !== 'ai' || !s.takeover || s.pendingReturn || s.awaySince !== null) {
            s.control = 'ai';
            s.takeover = true;
            s.pendingReturn = false;
            s.awaySince = null;
            changed = true;
          }
        }
        continue;
      }

      if (s.name !== m.name || s.avatarUrl !== m.avatarUrl) {
        s.name = m.name;
        s.avatarUrl = m.avatarUrl;
        changed = true;
      }

      if (m.spectator) {
        if (!state.locked && !state.hideOffline) {
          state.seats[seatId] = emptySeat(seatId);
          changed = true;
        } else if (takeoverOnOffline) {
          if (s.control !== 'ai' || !s.takeover || s.pendingReturn || s.awaySince !== null) {
            s.control = 'ai';
            s.takeover = true;
            s.pendingReturn = false;
            s.awaySince = null;
            changed = true;
          }
        }
        continue;
      }

      if (m.presence === 'away') {
        const expectedAway = typeof m.awayAt === 'number' ? m.awayAt : (s.awaySince ?? now);
        if (s.awaySince !== expectedAway) {
          s.awaySince = expectedAway;
          changed = true;
        }
        if (s.pendingReturn) {
          s.pendingReturn = false;
          changed = true;
        }
      } else if (m.presence === 'offline') {
        if (s.awaySince !== null) {
          s.awaySince = null;
          changed = true;
        }
        if (s.pendingReturn) {
          s.pendingReturn = false;
          changed = true;
        }
        // Only trigger AI takeover once seats are locked (match in progress), never in unlocked lobby.
        if (state.locked && takeoverOnOffline && (s.control !== 'ai' || !s.takeover)) {
          s.control = 'ai';
          s.takeover = true;
          changed = true;
        }
      } else if (m.presence === 'online') {
        if (s.awaySince !== null) {
          s.awaySince = null;
          changed = true;
        }
        if (s.takeover) {
          if (!state.locked || handback === 'immediate') {
            s.control = 'human';
            s.takeover = false;
            s.pendingReturn = false;
            changed = true;
          } else if (!s.pendingReturn) {
            s.pendingReturn = true;
            changed = true;
          }
        }
      }
    }

    // Auto-seat newly joined non-spectator members in unlocked lobby
    if (autoSeat && !state.locked) {
      const ordered = [...members]
        .filter((m) => !m.spectator)
        .sort((a, b) => a.joinedAt - b.joinedAt || (a.id < b.id ? -1 : 1));
      for (const m of ordered) {
        if (!seatOfMember(state, m.id)) {
          if (sitMember(state, m, null)) changed = true;
        }
      }
    }

    return changed;
  }

  function applyCommand(state, msg, members, info) {
    const d = msg.data;
    if (!d || typeof d !== 'object' || d.$part !== prefix) return false;
    const byId = new Map(members.map((m) => [m.id, m]));
    const sender = byId.get(msg.from);
    const isAdmin = Boolean(msg.lead || (info && msg.from === info.host));

    switch (d.t) {
      case 'sit': {
        if (!sender || sender.spectator || state.locked) return false;
        const targetId = typeof d.seatId === 'string' && d.seatId ? d.seatId : null;
        return sitMember(state, sender, targetId);
      }
      case 'stand': {
        if (!sender || state.locked) return false;
        const cur = seatOfMember(state, sender.id);
        if (!cur) return false;
        state.seats[cur.seatId] = emptySeat(cur.seatId);
        return true;
      }
      case 'claimCarryover': {
        if (!sender || state.locked) return false;
        const prevId = typeof d.previousMemberId === 'string' ? d.previousMemberId : '';
        if (!prevId) return false;
        // 1. Check reserved seat from previous room (requires non-spectator)
        const reservedSeatId = state.seatIds.find((id) => state.seats[id]?.reservedFor === prevId);
        if (reservedSeatId) {
          if (sender.spectator) return false;
          const cur = seatOfMember(state, sender.id);
          if (cur && cur.seatId !== reservedSeatId) state.seats[cur.seatId] = emptySeat(cur.seatId);
          state.seats[reservedSeatId] = humanSeat(reservedSeatId, sender);
          return true;
        }
        // 2. Check carried-over nextRoundQueue spectator (only take unreserved open seats until finalizeCarryover)
        if (state.carryoverQueue.includes(prevId)) {
          state.carryoverQueue = state.carryoverQueue.filter((id) => id !== prevId);
          if (!seatOfMember(state, sender.id)) {
            const open = !sender.spectator ? firstOpenSeat(state, false) : null;
            if (open) {
              state.seats[open.seatId] = humanSeat(open.seatId, sender);
              state.nextRoundQueue = state.nextRoundQueue.filter((id) => id !== sender.id);
            } else if (!state.pendingCarryoverMembers.includes(sender.id)) {
              state.pendingCarryoverMembers.push(sender.id);
            }
            return true;
          }
          return true;
        }
        return false;
      }
      case 'finalizeCarryover': {
        if (!isAdmin || state.locked) return false;
        const policy = d.missingPolicy === 'ai' || d.missingPolicy === 'empty' ? d.missingPolicy : state.carryoverPolicy;
        let changed = false;
        // First release unfollowed reserved seats, promoting any waiting queued spectators in FIFO order
        const queue = Array.isArray(state.pendingCarryoverMembers) ? [...state.pendingCarryoverMembers] : [];
        for (const id of state.seatIds) {
          const s = state.seats[id];
          if (s && s.kind === 'empty' && s.reservedFor) {
            let promoted = false;
            while (queue.length > 0) {
              const nextMemberId = queue.shift();
              const nextMember = byId.get(nextMemberId);
              if (nextMember && !seatOfMember(state, nextMemberId)) {
                if (!nextMember.spectator) {
                  state.seats[id] = humanSeat(id, nextMember);
                } else {
                  state.seats[id] = { ...emptySeat(id), reservedFor: nextMemberId };
                }
                promoted = true;
                changed = true;
                break;
              }
            }
            if (!promoted) {
              state.seats[id] = policy === 'ai' ? aiSeat(id) : emptySeat(id);
              changed = true;
            }
          }
        }
        if (state.carryoverQueue.length > 0 || (state.pendingCarryoverMembers?.length ?? 0) > 0) {
          state.carryoverQueue = [];
          state.pendingCarryoverMembers = [];
          changed = true;
        }
        return changed;
      }
      case 'setAi': {
        if (!isAdmin || state.locked) return false;
        const target = state.seats[d.seatId];
        if (!target || target.kind === 'human') return false;
        if (d.enabled) {
          state.seats[d.seatId] = aiSeat(d.seatId, typeof d.label === 'string' ? d.label : null);
        } else {
          state.seats[d.seatId] = emptySeat(d.seatId);
        }
        return true;
      }
      case 'assignSeat': {
        if (!isAdmin || state.locked) return false;
        const member = byId.get(d.memberId);
        if (!member || member.spectator) return false;
        const target = state.seats[d.seatId];
        if (!target) return false;
        const cur = seatOfMember(state, member.id);
        if (cur) state.seats[cur.seatId] = emptySeat(cur.seatId);
        state.seats[d.seatId] = humanSeat(d.seatId, member);
        state.nextRoundQueue = state.nextRoundQueue.filter((id) => id !== member.id);
        return true;
      }
      case 'configure': {
        if (!isAdmin) return false;
        let changed = false;
        if (!state.locked && typeof d.aiFill === 'boolean' && state.aiFill !== d.aiFill) {
          state.aiFill = d.aiFill;
          changed = true;
        }
        if (!state.locked && (Array.isArray(d.seatIds) || Number.isInteger(d.count))) {
          const nextIds = makeSeatIds(d.count, d.seatIds);
          const nextSet = new Set(nextIds);
          // Never drop currently seated humans when shrinking: relocate if space permits, else refuse shrink.
          const seatedHumans = state.seatIds
            .map((id) => state.seats[id])
            .filter((s) => s && s.kind === 'human');
          if (nextIds.length >= seatedHumans.length) {
            const nextSeats = {};
            for (const id of nextIds) nextSeats[id] = state.seats[id] ? clone(state.seats[id]) : emptySeat(id);
            const displaced = seatedHumans.filter((s) => !nextSet.has(s.seatId));
            for (const h of displaced) {
              const targetId = nextIds.find((id) => nextSeats[id].kind === 'empty')
                ?? nextIds.find((id) => nextSeats[id].kind === 'ai');
              if (targetId) {
                nextSeats[targetId] = { ...clone(h), seatId: targetId };
              }
            }
            state.seatIds = nextIds;
            state.seats = nextSeats;
            changed = true;
          }
        }
        if (typeof d.hideOffline === 'boolean' && state.hideOffline !== d.hideOffline) {
          state.hideOffline = d.hideOffline;
          if (!d.hideOffline && info?.host) state.displayedHostId = info.host;
          changed = true;
        }
        return changed;
      }
      case 'setHideOffline': {
        if (!isAdmin || typeof d.on !== 'boolean') return false;
        if (state.hideOffline === d.on) return false;
        state.hideOffline = d.on;
        if (!d.on && info?.host) state.displayedHostId = info.host;
        return true;
      }
      case 'lock': {
        if (!isAdmin) return false;
        const fill = typeof d.aiFill === 'boolean' ? d.aiFill : Boolean(state.aiFill);
        let changed = !state.locked;
        state.locked = true;
        for (const id of state.seatIds) {
          const s = state.seats[id];
          if (s.kind === 'empty') {
            if (fill) {
              state.seats[id] = aiSeat(id);
              changed = true;
            } else if (s.reservedFor) {
              s.reservedFor = null;
              changed = true;
            }
          } else if (s.kind === 'human') {
            const m = byId.get(s.memberId);
            if (m && !m.spectator && m.presence === 'online') {
              if (s.control !== 'human' || s.takeover || s.pendingReturn) {
                s.control = 'human';
                s.takeover = false;
                s.pendingReturn = false;
                changed = true;
              }
            } else if (takeoverOnOffline && (!m || m.spectator || m.presence === 'offline')) {
              if (s.control !== 'ai' || !s.takeover || s.pendingReturn) {
                s.control = 'ai';
                s.takeover = true;
                s.pendingReturn = false;
                changed = true;
              }
            }
          }
        }
        return changed;
      }
      case 'unlock':
      case 'finishRound': {
        if (!isAdmin) return false;
        let changed = Boolean(state.locked);
        state.locked = false;
        const shouldRestore = d.t === 'finishRound'
          ? (typeof d.restorePresence === 'boolean' ? d.restorePresence : Boolean(defaultRestorePresenceOnRoundEnd))
          : Boolean(d.restorePresence);
        if (shouldRestore && state.hideOffline) {
          state.hideOffline = false;
          if (info?.host) state.displayedHostId = info.host;
          changed = true;
        }
        if (d.clearTakeover !== false) {
          for (const id of state.seatIds) {
            const s = state.seats[id];
            if (s.kind === 'human') {
              const m = byId.get(s.memberId);
              if (!m || m.spectator) {
                state.seats[id] = emptySeat(id);
                changed = true;
              } else if (s.takeover || s.pendingReturn || s.control !== 'human') {
                s.control = 'human';
                s.takeover = false;
                s.pendingReturn = false;
                changed = true;
              }
            }
          }
        }
        return changed;
      }
      case 'setTakeover': {
        if (!isAdmin) return false;
        const s = state.seats[d.seatId];
        if (!s || s.kind !== 'human') return false;
        const on = Boolean(d.on);
        if (on) {
          if (s.control === 'ai' && s.takeover) return false;
          s.control = 'ai';
          s.takeover = true;
          s.pendingReturn = false;
          return true;
        }
        const m = byId.get(s.memberId);
        if (!m || m.spectator || m.presence !== 'online') return false;
        if (s.control === 'human' && !s.takeover && !s.pendingReturn) return false;
        s.control = 'human';
        s.takeover = false;
        s.pendingReturn = false;
        return true;
      }
      case 'queueNext': {
        const targetId = isAdmin && typeof d.memberId === 'string' && d.memberId ? d.memberId : sender?.id;
        const target = targetId ? byId.get(targetId) : null;
        if (!target || !target.spectator) return false;
        const on = d.on !== false;
        const has = state.nextRoundQueue.includes(target.id);
        if (on && !has) {
          state.nextRoundQueue.push(target.id);
          return true;
        }
        if (!on && has) {
          state.nextRoundQueue = state.nextRoundQueue.filter((id) => id !== target.id);
          return true;
        }
        return false;
      }
      case 'wantRematch': {
        if (!sender) return false;
        const on = d.on !== false;
        const has = state.rematch.requestedBy.includes(sender.id);
        if (on && !has) {
          state.rematch.requestedBy.push(sender.id);
          return true;
        }
        if (!on && has) {
          state.rematch.requestedBy = state.rematch.requestedBy.filter((id) => id !== sender.id);
          return true;
        }
        return false;
      }
      case 'recordRematchRoom': {
        if (!sender) return false;
        if (typeof d.code !== 'string' || !d.code) return false;
        // Only the current host may open or replace the next room entry;
        // non-hosts calling after nextRoomCode exists are counted as following!
        if (state.rematch.nextRoomCode && info?.host !== sender.id) {
          let changed = false;
          if (!state.rematch.requestedBy.includes(sender.id)) {
            state.rematch.requestedBy.push(sender.id);
            changed = true;
          }
          if (!state.rematch.joinedNext.includes(sender.id)) {
            state.rematch.joinedNext.push(sender.id);
            changed = true;
          }
          return changed;
        }
        if (info?.host && info.host !== sender.id) return false;
        const policy = d.missingPolicy === 'ai' ? 'ai' : 'empty';
        state.rematch.initiatedBy = sender.id;
        state.rematch.nextRoomCode = d.code;
        state.rematch.fundingReset = true;
        state.rematch.carryover = {
          seatIds: [...state.seatIds],
          seats: state.seatIds.map((id) => {
            const s = state.seats[id];
            return {
              seatId: s.seatId,
              kind: s.kind,
              memberId: s.memberId,
              name: s.name,
              aiLabel: s.aiLabel ?? null,
            };
          }),
          nextRoundQueue: [...state.nextRoundQueue],
          missingPolicy: policy,
        };
        if (!state.rematch.requestedBy.includes(sender.id)) {
          state.rematch.requestedBy.push(sender.id);
        }
        if (!state.rematch.joinedNext.includes(sender.id)) {
          state.rematch.joinedNext.push(sender.id);
        }
        return true;
      }
      case 'markJoinedNext': {
        if (!sender || !state.rematch.nextRoomCode) return false;
        if (state.rematch.joinedNext.includes(sender.id)) return false;
        state.rematch.joinedNext.push(sender.id);
        return true;
      }
      default:
        return false;
    }
  }

  async function commitState(state, leadVersion, forcePublic = false) {
    const changes = [
      { key: leadKey, value: state, readers: 'lead', ifVersion: leadVersion },
    ];

    const nextPublic = projectPublic(state);
    const existingPublic = safeDataGet(publicKey);
    if (forcePublic || !sameJson(existingPublic, nextPublic)) {
      changes.push({ key: publicKey, value: nextPublic, readers: 'everyone' });
    }

    // Per-member private takeover/handback notices — ONLY written when changed!
    const currentMemberIds = new Set();
    for (const id of state.seatIds) {
      const s = state.seats[id];
      if (s && s.kind === 'human' && s.memberId) {
        currentMemberIds.add(s.memberId);
        const nextNotice = noticeOfSeat(s);
        const prevNotice = state.selfNotices[s.memberId];
        if (!sameJson(prevNotice, nextNotice)) {
          state.selfNotices[s.memberId] = nextNotice;
          changes.push({ key: selfKeyOf(s.memberId), value: nextNotice, readers: [s.memberId] });
        }
      }
    }
    for (const memberId of Object.keys(state.selfNotices)) {
      if (!currentMemberIds.has(memberId)) {
        const cleared = { takeover: false, pendingReturn: false, notice: null };
        if (!sameJson(state.selfNotices[memberId], cleared)) {
          changes.push({ key: selfKeyOf(memberId), value: cleared, readers: [memberId] });
        }
        delete state.selfNotices[memberId];
      }
    }

    await room.data.write(changes);
    ensurePresenceMatches(state.hideOffline);
  }

  async function readAllLeadMessages(afterSeq) {
    const collected = [];
    let cursor = afterSeq;
    for (;;) {
      const res = await room.messages({ after: cursor, limit: 200 });
      for (const m of res.items) {
        if (m.seq !== null && m.seq > cursor) cursor = m.seq;
        collected.push(m);
      }
      if (!res.more || res.items.length === 0) break;
    }
    return { items: collected, lastSeq: cursor };
  }

  async function pump() {
    if (disposed || ended) return;
    if (running) {
      again = true;
      return;
    }
    clearRetryTimer();
    running = true;
    let outdatedRetries = 0;
    let failedBenign = false;
    let rateLimited = false;
    try {
      do {
        again = false;
        if (disposed || ended) return;
        const info = safeRoomInfo();
        if (!info || room.connection() !== 'online' || !safeRoomLead().self) return;

        const leadVersion = safeDataVersion(leadKey);
        const raw = safeDataGet(leadKey);
        const isInit = !raw;
        const state = isInit ? buildInitialState() : clone(raw);
        let dirty = isInit;

        const members = safeRoomMembers();
        const { items } = await readAllLeadMessages(state.doneSeq);
        for (const m of items) {
          if (m.seq !== null && m.seq > state.doneSeq) {
            state.doneSeq = m.seq;
            dirty = true;
          }
          if (m.to === 'lead') {
            if (applyCommand(state, m, members, info)) dirty = true;
          }
        }

        if (reconcileMembers(state, members, info)) dirty = true;

        if (dirty) {
          try {
            await commitState(state, leadVersion, isInit);
            outdatedRetries = 0;
          } catch (err) {
            if (err?.code === 'OUTDATED' && outdatedRetries < 5) {
              outdatedRetries += 1;
              again = true;
              continue;
            }
            throw err;
          }
        } else {
          ensurePresenceMatches(state.hideOffline);
        }
      } while (again && !disposed && !ended);
      consecutivePumpFailures = 0;
    } catch (err) {
      if (err?.code === 'RATE_LIMITED') {
        failedBenign = true;
        rateLimited = true;
        consecutivePumpFailures += 1;
      } else if (isBenignLeadError(err)) {
        failedBenign = true;
        consecutivePumpFailures += 1;
      } else {
        throw err;
      }
    } finally {
      const needAgain = again;
      again = false;
      running = false;
      const cbs = pendingCallbacks;
      pendingCallbacks = [];
      for (const fn of cbs) fn();
      if (!disposed && !ended && room.connection() === 'online' && safeRoomLead().self) {
        if (rateLimited) schedulePumpRetry(250);
        else if (failedBenign) schedulePumpRetry();
        else if (needAgain) schedulePumpRetry(0);
      }
    }
  }

  async function waitForPump() {
    await pump();
    while (running && !disposed) {
      await new Promise((resolve) => pendingCallbacks.push(resolve));
    }
  }

  async function sendLeadCmd(payload, { asLead = false } = {}) {
    const info = safeRoomInfo();
    if (!info) {
      const e = new Error('NOT_IN_ROOM');
      e.code = 'NOT_IN_ROOM';
      throw e;
    }
    const useAsLead = Boolean(asLead && safeRoomLead().self);
    const res = await room.send({ to: 'lead', data: { $part: prefix, ...payload }, keep: true, ...(useAsLead ? { asLead: true } : {}) });
    if (safeRoomLead().self) await waitForPump();
    return res;
  }

  function snapshot() {
    const info = safeRoomInfo();
    const members = safeRoomMembers();
    const lead = safeRoomLead();
    const pub = safeDataGet(publicKey);
    const selfId = info?.self ?? null;
    const selfMember = selfId ? members.find((m) => m.id === selfId) ?? null : null;
    const selfPrivate = selfId ? safeDataGet(selfKeyOf(selfId)) ?? null : null;
    const byId = new Map(members.map((m) => [m.id, m]));

    const hideOffline = pub ? Boolean(pub.hideOffline) : defaultHideOffline();
    const locked = pub ? Boolean(pub.locked) : false;
    const seatList = pub ? pub.seats : [];
    const seatedIds = new Set(seatList.filter((s) => s.kind === 'human' && s.memberId).map((s) => s.memberId));
    const graceMs = (info?.graceSeconds ?? 45) * 1000;

    // Player-safe view: even on the lead's device, when hideOffline is true,
    // other players' presence/takeover/away fields stay null so the lead's UI never leaks secrets.
    const seats = seatList.map((s) => {
      const m = s.memberId ? byId.get(s.memberId) : null;
      const isSelf = Boolean(selfId && s.memberId === selfId);
      if (hideOffline) {
        return {
          seatId: s.seatId,
          kind: s.kind,
          memberId: s.memberId,
          name: s.name,
          avatarUrl: s.avatarUrl,
          control: s.kind === 'human' ? 'human' : s.control,
          takeover: null,
          pendingReturn: null,
          presence: isSelf ? (m?.presence ?? null) : null,
          awaySince: null,
          graceEndsAt: null,
          reservedFor: s.reservedFor ?? null,
        };
      }
      const awaySince = s.awaySince ?? null;
      return {
        seatId: s.seatId,
        kind: s.kind,
        memberId: s.memberId,
        name: s.name,
        avatarUrl: s.avatarUrl,
        control: s.control,
        takeover: Boolean(s.takeover),
        pendingReturn: Boolean(s.pendingReturn),
        presence: m?.presence ?? (s.kind === 'human' ? 'offline' : null),
        awaySince,
        graceEndsAt: awaySince !== null ? awaySince + graceMs : null,
        reservedFor: s.reservedFor ?? null,
      };
    });

    const spectators = members
      .filter((m) => m.spectator)
      .map((m) => ({
        id: m.id,
        name: m.name,
        avatarUrl: m.avatarUrl,
        presence: hideOffline && m.id !== selfId ? null : m.presence,
      }));

    const selfSeat = selfId ? seats.find((s) => s.memberId === selfId) ?? null : null;
    const hasOpenSeat = seats.some((s) => s.kind === 'empty' && (!s.reservedFor || s.reservedFor === selfId));
    const nonSpectatorCount = members.filter((m) => !m.spectator).length;
    const roomHasPlayerSlot = !info || !selfMember?.spectator || nonSpectatorCount < info.capacity;

    // Derived purely from public view so hideOffline never leaks via canSit.
    const canSit = Boolean(info && !locked && !selfSeat && hasOpenSeat && roomHasPlayerSlot);
    const canSpectate = Boolean(
      info &&
      selfMember &&
      !selfMember.spectator &&
      info.spectators > 0 &&
      members.filter((m) => m.spectator).length < info.spectators
    );

    const nextRoundQueue = pub ? [...pub.nextRoundQueue] : [];
    // Always trust latest `info.next` first, then `room:end.next`, then legacy pub.
    const latestNextCode = info?.next ?? endedNextCode ?? pub?.rematch?.nextRoomCode ?? null;
    const isHost = Boolean(info && !ended && info.host === selfId);
    const activeNonSpecIds = new Set(members.filter((m) => !m.spectator).map((m) => m.id));
    const wishes = isHost ? [...hostWishes].filter((id) => activeNonSpecIds.has(id) && id !== selfId) : [];

    const rematchBase = pub?.rematch
      ? clone(pub.rematch)
      : {
          initiatedBy: null,
          requestedBy: [],
          nextRoomCode: null,
          carryover: null,
          joinedNext: [],
          fundingReset: true,
        };
    const rematch = {
      ...rematchBase,
      nextRoomCode: latestNextCode,
      selfJoinedNext: Boolean(selfId && rematchBase.joinedNext.includes(selfId)),
      canStartRematch: isHost,
      canFollowRematch: Boolean(latestNextCode),
      canRequestRematch: Boolean(info && !ended && !isHost && !selfMember?.spectator && !latestNextCode),
      wishes,
      selfWantsRematch: Boolean(localWantRematch && !latestNextCode && !isHost),
    };

    const selfNotice = selfPrivate?.notice ?? (selfSeat && !hideOffline
      ? (selfSeat.pendingReturn ? 'pending-return' : selfSeat.takeover ? 'takeover' : null)
      : null);

    return {
      ready: Boolean(pub),
      locked,
      aiFill: pub ? Boolean(pub.aiFill) : Boolean(defaultAiFill),
      hideOffline,
      capacity: info?.capacity ?? seats.length,
      seats,
      spectators,
      seatedMemberIds: [...seatedIds],
      selfSeat: selfSeat ? { ...selfSeat } : null,
      selfNotice,
      selfTakeover: Boolean(selfPrivate?.takeover ?? (!hideOffline && selfSeat?.takeover)),
      selfPendingReturn: Boolean(selfPrivate?.pendingReturn ?? (!hideOffline && selfSeat?.pendingReturn)),
      canSit,
      canSpectate,
      nextRoundQueue,
      selfQueuedNext: Boolean(selfId && nextRoundQueue.includes(selfId)),
      hostId: pub ? pub.hostId : (info?.host ?? null),
      lead,
      rematch,
    };
  }

  /**
   * Authoritative state for game logic running on the current lead's device.
   * Returns `null` on non-lead clients.
   */
  function leadState() {
    if (!safeRoomLead().self) return null;
    const raw = safeDataGet(leadKey);
    if (!raw) return null;
    const info = safeRoomInfo();
    const members = safeRoomMembers();
    const byId = new Map(members.map((m) => [m.id, m]));
    return {
      locked: Boolean(raw.locked),
      hideOffline: Boolean(raw.hideOffline),
      actualHostId: info?.host ?? null,
      displayedHostId: raw.displayedHostId ?? null,
      seatIds: [...raw.seatIds],
      seats: raw.seatIds.map((id) => {
        const s = raw.seats[id];
        const m = s.memberId ? byId.get(s.memberId) : null;
        return {
          ...clone(s),
          presence: m?.presence ?? (s.kind === 'human' ? 'offline' : null),
          inRoom: Boolean(m),
          spectator: Boolean(m?.spectator),
        };
      }),
      nextRoundQueue: [...raw.nextRoundQueue],
      rematch: clone(raw.rematch),
    };
  }

  // Subscribe to sdk.room events
  const unsubs = [];
  const sub = (ev, handler) => {
    const maybeUnsub = sdk.on(ev, (payload) => {
      if (disposed) return;
      handler(payload);
    });
    if (typeof maybeUnsub === 'function') unsubs.push(maybeUnsub);
  };

  sub('room:lead', () => {
    void pump();
    emitChange();
  });
  sub('room:change', () => {
    const info = safeRoomInfo();
    if (info?.self) lastKnownSelfId = info.self;
    if (info?.next) {
      localWantRematch = false;
      localWantSentToHost = null;
      hostWishes.clear();
    } else {
      maybeResendRematchWish();
      if (info && info.host === info.self) void syncHostWishes();
    }
    void pump();
    emitChange();
  });
  sub('room:message', (m) => {
    if (m.data?.$part !== prefix) return;
    if (m.to === 'lead') {
      void pump();
    }
    if (m.data?.t === 'rematchWish' && m.from) {
      const info = safeRoomInfo();
      if (info && info.host === info.self && m.from !== info.self) {
        if (m.data.on === false) hostWishes.delete(m.from);
        else hostWishes.add(m.from);
        if (m.seq !== null && m.seq > lastWishScanSeq) lastWishScanSeq = m.seq;
        emitChange();
      }
    }
  });
  sub('room:data', (ev) => {
    if (ev.key === publicKey || ev.key === leadKey || ev.key.startsWith(`${prefix}.self.`)) {
      emitChange();
    }
  });
  sub('room:end', (ev) => {
    clearRetryTimer();
    const info = safeRoomInfo();
    if (info?.self) lastKnownSelfId = info.self;
    try {
      const pub = safeDataGet(publicKey);
      if (pub?.seats) {
        lastKnownCarryover = {
          seatIds: pub.seats.map((s) => s.seatId),
          seats: pub.seats.map((s) => ({
            seatId: s.seatId,
            kind: s.kind,
            memberId: s.memberId,
            name: s.name,
            aiLabel: s.kind === 'ai' ? (s.name || null) : null,
          })),
          nextRoundQueue: [...(pub.nextRoundQueue ?? [])],
          missingPolicy: defaultMissingPolicy === 'ai' ? 'ai' : 'empty',
          fundingReset: true,
        };
      }
    } catch { /* ignore */ }
    if (typeof ev?.next === 'string' && ev.next) {
      endedNextCode = ev.next;
    }
    ended = true;
    localWantRematch = false;
    localWantSentToHost = null;
    hostWishes.clear();
    emitChange();
  });

  // Trigger initial sync if already inside a room
  if (safeRoomInfo()) {
    void pump();
  }

  return {
    keyPrefix: prefix,
    snapshot,
    leadState,
    list: () => snapshot().seats,
    sync: () => waitForPump(),

    subscribe(fn) {
      if (typeof fn !== 'function') throw new TypeError('subscribe listener must be a function');
      listeners.add(fn);
      return () => { listeners.delete(fn); };
    },

    async sit(seatId = null) {
      const info = safeRoomInfo();
      if (!info) {
        const e = new Error('NOT_IN_ROOM');
        e.code = 'NOT_IN_ROOM';
        throw e;
      }
      if (snapshot().locked) {
        const e = new Error('NOT_ALLOWED: seats are locked');
        e.code = 'NOT_ALLOWED';
        throw e;
      }
      const me = safeRoomMembers().find((m) => m.id === info.self);
      if (me?.spectator) {
        await room.spectate(false);
      }
      await sendLeadCmd({ t: 'sit', seatId });
    },

    async stand() {
      await sendLeadCmd({ t: 'stand' });
    },

    async spectate() {
      const snap = snapshot();
      if (!snap.locked && snap.selfSeat) {
        await sendLeadCmd({ t: 'stand' });
      }
      await room.spectate(true);
      if (safeRoomLead().self) await waitForPump();
    },

    async configure({ seatIds, count, aiFill, hideOffline } = {}) {
      await sendLeadCmd({
        t: 'configure',
        ...(seatIds ? { seatIds } : {}),
        ...(count !== undefined ? { count } : {}),
        ...(typeof aiFill === 'boolean' ? { aiFill } : {}),
        ...(typeof hideOffline === 'boolean' ? { hideOffline } : {}),
      }, { asLead: true });
    },

    async setAi(seatId, enabled = true, { label } = {}) {
      await sendLeadCmd({ t: 'setAi', seatId, enabled: Boolean(enabled), ...(label !== undefined ? { label } : {}) }, { asLead: true });
    },

    async assignSeat(seatId, memberId) {
      await sendLeadCmd({ t: 'assignSeat', seatId, memberId }, { asLead: true });
    },

    async lock({ aiFill } = {}) {
      await sendLeadCmd({ t: 'lock', ...(typeof aiFill === 'boolean' ? { aiFill } : {}) }, { asLead: true });
    },

    async unlock({ clearTakeover = true, restorePresence = false } = {}) {
      if (restorePresence) {
        const info = safeRoomInfo();
        if (info && safeRoomLead().self && info.presence !== 'everyone') {
          try { await room.update({ presence: 'everyone' }); } catch { /* lead reconciles */ }
        }
      }
      await sendLeadCmd({ t: 'unlock', clearTakeover: Boolean(clearTakeover), restorePresence: Boolean(restorePresence) }, { asLead: true });
    },

    /**
     * Marks end of round: unlocks seats and restores `presence: 'everyone'`
     * by default so host disconnect at the result screen hands over normally instead of waiting 10 min.
     * Pass `{ restorePresence: false }` (or option `restorePresenceOnRoundEnd: false`) to opt out.
     */
    async finishRound({ restorePresence = defaultRestorePresenceOnRoundEnd, clearTakeover = true } = {}) {
      if (restorePresence) {
        const info = safeRoomInfo();
        if (info && safeRoomLead().self && info.presence !== 'everyone') {
          try { await room.update({ presence: 'everyone' }); } catch { /* lead reconciles */ }
        }
      }
      await sendLeadCmd({ t: 'finishRound', restorePresence: Boolean(restorePresence), clearTakeover: Boolean(clearTakeover) }, { asLead: true });
    },

    async setHideOffline(on) {
      if (typeof on !== 'boolean') throw new TypeError('setHideOffline expects a boolean');
      const info = safeRoomInfo();
      if (info && safeRoomLead().self) {
        const desired = on ? 'lead' : 'everyone';
        if (info.presence !== desired) {
          try { await room.update({ presence: desired }); } catch { /* lead will also reconcile */ }
        }
      }
      await sendLeadCmd({ t: 'setHideOffline', on }, { asLead: true });
    },

    /** Host or lead can trigger immediate AI takeover or manual handback for a seat. */
    async setTakeover(seatId, on = true) {
      await sendLeadCmd({ t: 'setTakeover', seatId, on: Boolean(on) }, { asLead: true });
    },

    /**
     * Lead-only turn-boundary handback: restores human control for pending-return seats
     * whose members are currently online and seated. Returns the list of seatIds handed back.
     */
    async applyReturns(eligibleSeatIds = null) {
      if (!safeRoomLead().self) {
        const e = new Error('NOT_ALLOWED');
        e.code = 'NOT_ALLOWED';
        throw e;
      }
      await waitForPump();
      const filter = Array.isArray(eligibleSeatIds) ? new Set(eligibleSeatIds) : null;

      for (let attempt = 0; attempt < 3; attempt++) {
        if (!safeRoomLead().self) return [];
        const leadVersion = safeDataVersion(leadKey);
        const raw = safeDataGet(leadKey);
        if (!raw) return [];
        const state = clone(raw);
        const members = safeRoomMembers();
        const byId = new Map(members.map((m) => [m.id, m]));
        const handedBack = [];

        for (const id of state.seatIds) {
          if (filter && !filter.has(id)) continue;
          const s = state.seats[id];
          if (!s || s.kind !== 'human' || !s.pendingReturn) continue;
          const m = byId.get(s.memberId);
          if (!m || m.spectator || m.presence !== 'online') continue;
          s.control = 'human';
          s.takeover = false;
          s.pendingReturn = false;
          handedBack.push(id);
        }

        if (handedBack.length === 0) return [];
        try {
          await commitState(state, leadVersion, false);
          return handedBack;
        } catch (err) {
          if (err?.code === 'OUTDATED') continue;
          if (isBenignLeadError(err)) return [];
          throw err;
        }
      }
      return [];
    },

    async queueForNextRound(on = true, { memberId } = {}) {
      await sendLeadCmd({ t: 'queueNext', on: Boolean(on), ...(memberId ? { memberId } : {}) });
    },

    /**
     * Non-host player sends "我想再來一局" directly to the current host (`to: [room.info().host]`).
     * Automatically re-sent if the host changes before a next room opens.
     * Spectators cannot use this button (they can only send to `'lead'`, returns `NOT_ALLOWED`).
     */
    async wantRematch(on = true) {
      const info = safeRoomInfo();
      if (!info || ended) {
        const e = new Error('NOT_IN_ROOM');
        e.code = 'NOT_IN_ROOM';
        throw e;
      }
      const me = safeRoomMembers().find((m) => m.id === info.self);
      if (me?.spectator) {
        const e = new Error('NOT_ALLOWED: spectators cannot request rematch');
        e.code = 'NOT_ALLOWED';
        throw e;
      }
      if (info.host === info.self) {
        localWantRematch = false;
        localWantSentToHost = null;
        return { sent: false };
      }
      const nextOn = Boolean(on);
      localWantRematch = nextOn;
      localWantSentToHost = nextOn ? info.host : null;
      emitChange();
      await room.send({
        to: [info.host],
        data: { $part: prefix, t: 'rematchWish', on: nextOn },
        keep: true,
      });
      return { sent: true, toHost: info.host, on: nextOn };
    },

    /**
     * Captures a rematch carryover snapshot from the current room (before calling `room.next()`).
     * Funding/billing consent is NEVER included (`fundingReset: true`).
     */
    buildCarryover({ missingPolicy = defaultMissingPolicy } = {}) {
      const snap = snapshot();
      return {
        seatIds: snap.seats.map((s) => s.seatId),
        seats: snap.seats.map((s) => ({
          seatId: s.seatId,
          kind: s.kind,
          memberId: s.memberId,
          name: s.name,
          aiLabel: s.kind === 'ai' ? (s.name || null) : null,
        })),
        nextRoundQueue: [...snap.nextRoundQueue],
        missingPolicy: missingPolicy === 'ai' ? 'ai' : 'empty',
        fundingReset: true,
      };
    },

    /**
     * Opens (host-only) or follows (once `info.next` / `room:end.next` exists)
     * the next room for a rematch.
     * - Host calling `startRematch({ nextOptions })` opens the next room via `sdk.room.next(nextOptions)`
     *   (and can call again to open a fresh room if the prior `info.next` became full/locked).
     * - Non-host calling before host opens throws `NOT_ALLOWED` (use `wantRematch(true)` instead).
     * - Non-host calling after `info.next` exists follows via `sdk.room.next()` (without options).
     * - Disconnected player returning after `room:end { next }` follows via `sdk.room.join({ code })`.
     * Funding/billing consent is NEVER carried over (`fundingReset: true`).
     */
    async startRematch({ missingPolicy = defaultMissingPolicy, openNextRoom = defaultOpenNextRoom, nextOptions } = {}) {
      const info = safeRoomInfo();
      const previousMemberId = info?.self ?? lastKnownSelfId;
      const carryoverSnapshot = info ? this.buildCarryover({ missingPolicy }) : (lastKnownCarryover ?? null);

      if (ended && endedNextCode && !openNextRoom) {
        const nextRoom = await room.join({ code: endedNextCode });
        ended = false;
        return {
          nextRoomCode: nextRoom.code,
          nextRoom,
          carryover: carryoverSnapshot,
          previousMemberId,
          fundingReset: true,
        };
      }

      if (!info) {
        const e = new Error('NOT_IN_ROOM');
        e.code = 'NOT_IN_ROOM';
        throw e;
      }

      const isHost = info.host === info.self;
      if (typeof openNextRoom === 'function') {
        const existing = snapshot().rematch;
        if (existing.nextRoomCode && !isHost) {
          await sendLeadCmd({ t: 'markJoinedNext' });
          return { ...snapshot().rematch, previousMemberId };
        }
        if (!isHost) {
          const e = new Error('NOT_ALLOWED: only host can open next room');
          e.code = 'NOT_ALLOWED';
          throw e;
        }
        const opened = await openNextRoom({
          fromCode: info.code,
          capacity: info.capacity,
          spectators: info.spectators,
          presence: info.presence,
          fundingReset: true,
        });
        const code = typeof opened === 'string' ? opened : opened?.code;
        if (!code) {
          const e = new Error('INVALID_ARGS: openNextRoom must return { code }');
          e.code = 'INVALID_ARGS';
          throw e;
        }
        await sendLeadCmd({ t: 'recordRematchRoom', code, missingPolicy });
        if (!snapshot().rematch.nextRoomCode && !safeRoomLead().self) {
          await new Promise((resolve) => {
            const t = setTimeout(() => { off(); resolve(); }, 1000);
            t.unref?.();
            const off = (() => {
              const fn = (s) => {
                if (s.rematch.nextRoomCode) {
                  clearTimeout(t);
                  listeners.delete(fn);
                  resolve();
                }
              };
              listeners.add(fn);
              return () => listeners.delete(fn);
            })();
            if (snapshot().rematch.nextRoomCode) {
              clearTimeout(t);
              off();
              resolve();
            }
          });
        }
        return { ...snapshot().rematch, previousMemberId };
      }

      if (typeof room.next !== 'function') {
        const e = new Error('NOT_SUPPORTED: provide openNextRoom adapter or upgrade to sdk.room with next()');
        e.code = 'NOT_SUPPORTED';
        throw e;
      }

      if (!isHost && !info.next) {
        const e = new Error('NOT_ALLOWED: only host can open next room');
        e.code = 'NOT_ALLOWED';
        throw e;
      }

      // Host passes nextOptions; followers call room.next() without options.
      const nextRoom = isHost ? await room.next(nextOptions) : await room.next();
      return {
        nextRoomCode: nextRoom.code,
        nextRoom,
        carryover: carryoverSnapshot,
        previousMemberId,
        fundingReset: true,
      };
    },

    /** Convenience helper for following an already-opened next room (or joining `room:end.next`). */
    async joinRematch({ missingPolicy = defaultMissingPolicy } = {}) {
      return this.startRematch({ missingPolicy });
    },

    async markJoinedNext() {
      await sendLeadCmd({ t: 'markJoinedNext' });
    },

    async followRematch({ previousMemberId } = {}) {
      if (typeof previousMemberId !== 'string' || !previousMemberId) {
        throw new TypeError('followRematch requires { previousMemberId }');
      }
      const info = safeRoomInfo();
      if (!info) {
        const e = new Error('NOT_IN_ROOM');
        e.code = 'NOT_IN_ROOM';
        throw e;
      }
      const snap = snapshot();
      const members = safeRoomMembers();
      const me = members.find((m) => m.id === info.self);
      const hasReserved = snap.seats.some((s) => s.reservedFor === previousMemberId);
      const hasUnreservedOpen = snap.seats.some((s) => s.kind === 'empty' && !s.reservedFor);
      const nonSpecCount = members.filter((m) => !m.spectator).length;
      const freeSlotForQueue = nonSpecCount + snap.seats.filter((s) => s.reservedFor && s.kind === 'empty').length < info.capacity;
      if (me?.spectator && (hasReserved || hasUnreservedOpen || freeSlotForQueue || !snap.ready)) {
        await room.spectate(false);
      }
      await sendLeadCmd({ t: 'claimCarryover', previousMemberId });
    },

    async finalizeCarryover({ missingPolicy = defaultMissingPolicy } = {}) {
      await sendLeadCmd({ t: 'finalizeCarryover', missingPolicy }, { asLead: true });
    },

    destroy() {
      disposed = true;
      clearRetryTimer();
      listeners.clear();
      for (const u of unsubs) {
        try { u(); } catch { /* ignore */ }
      }
      unsubs.length = 0;
    },
  };
}
