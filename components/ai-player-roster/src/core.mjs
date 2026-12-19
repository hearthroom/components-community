// Headless core of official/ai-player-roster: lobby seats, bots, spectating, personas
// and per-seat models. Each AI seat is bound to one context the card declares
// (contexts/bot_1.json ...); a seat's model is that context's model, read with
// sdk.context.models(id) and changed with sdk.context.setModel(id, modelId). Each lane of a
// model is its own row (same name, its own id and lane code).
// The core never shows prices: model rows carry only id, name, lane and series.

const ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
const object = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
const fail = (msg) => { throw new TypeError('ai-player-roster: ' + msg); };

/** Groups model rows by series (or family), keeping the platform's order inside each group. */
export function groupModels(models, { requiresTools = false } = {}) {
  const groups = new Map();
  for (const m of Array.isArray(models) ? models : []) {
    if (!object(m) || typeof m.id !== 'string' || typeof m.name !== 'string') continue;
    const key = m.series || m.family || '';
    if (!groups.has(key)) groups.set(key, []);
    // Only a model the platform marks as unable to call tools is disabled; no mark means usable.
    const disabled = requiresTools && m.supportsTools === false;
    groups.get(key).push({ id: m.id, name: m.name, lane: typeof m.lane === 'string' ? m.lane : null, disabled, reason: disabled ? 'tools' : null });
  }
  return [...groups].map(([series, rows]) => ({ series, models: [...rows.filter((r) => !r.disabled), ...rows.filter((r) => r.disabled)] }));
}

/**
 * @param {{
 *   sdk?: {context?: {models(id: string): Promise<{models: object[], selected: string | null}>, setModel(id: string, modelId: string): Promise<{selected: string | null}>},
 *          model?: {get(): {name?: string}}, on?(event: string, cb: Function): void},
 *   slots: {seatId: string, contextId?: string, allowHuman?: boolean}[],
 *   minPlayers: number, maxPlayers: number, allowSpectate?: boolean, requiresTools?: boolean,
 *   personas: {id: string, label: string, hint?: string, promptVars?: object}[],
 *   defaultActiveBots?: number, botName?: (index: number, seat: object) => string, humanName?: string,
 *   onChange?: (state: object) => void,
 * }} config
 */
export function createRosterCore(config) {
  if (!object(config)) fail('config');
  const { sdk = null, slots, minPlayers, maxPlayers, allowSpectate = true, requiresTools = false, personas,
    defaultActiveBots = 1, onChange, humanName = 'You', botName = (i) => `AI ${i}` } = config;
  if (!Array.isArray(slots) || !slots.length) fail('slots must list at least one seat');
  const seen = new Set();
  slots.forEach((s, i) => {
    if (!object(s) || !ID.test(s.seatId) || seen.has(s.seatId)) fail(`slot ${i} needs a unique seatId`);
    if (s.contextId !== undefined && !ID.test(s.contextId)) fail(`slot ${s.seatId} contextId`);
    seen.add(s.seatId);
  });
  if (!Number.isInteger(minPlayers) || !Number.isInteger(maxPlayers) || minPlayers < 1 || maxPlayers < minPlayers || maxPlayers > slots.length) {
    fail('need 1 <= minPlayers <= maxPlayers <= number of slots');
  }
  if (!Array.isArray(personas) || !personas.every((p) => object(p) && ID.test(p.id) && typeof p.label === 'string')) fail('personas need id and label');
  const personaById = new Map(personas.map((p) => [p.id, p]));
  const humanSeat = slots.find((s, i) => (s.allowHuman ?? i === 0))?.seatId ?? null;

  let spectating = false, live = true;
  const seats = slots.map((s) => ({ seatId: s.seatId, contextId: s.contextId ?? null, kind: s.seatId === humanSeat ? 'human' : 'empty',
    personaId: null, modelId: null, modelName: null, modelLane: null, thinkingDepth: null, thinkingDepthLabel: null, modelKnown: !canRead(), error: null }));
  const seat = (id) => seats.find((s) => s.seatId === id);
  const active = () => seats.filter((s) => s.kind !== 'empty').length;
  const bots = () => seats.filter((s) => s.kind === 'bot').length;
  const nextPersona = () => {
    const used = new Set(seats.filter((s) => s.kind === 'bot').map((s) => s.personaId));
    return (personas.find((p) => !used.has(p.id)) || personas[0])?.id ?? null;
  };

  // Until the stage has answered for a seat, its choice is unknown; a host with nothing to read
  // has no per-seat choices, so its seats are known to follow.
  function canRead() { return typeof sdk?.context?.models === 'function'; }
  function hostModelName() {
    try { const n = sdk?.model?.get?.()?.name; return typeof n === 'string' && n ? n : null; } catch { return null; }
  }
  function view(s) {
    const index = seats.filter((x) => x.kind === 'bot').indexOf(s) + 1;
    return Object.freeze({
      seatId: s.seatId, kind: s.kind, contextId: s.kind === 'bot' ? s.contextId : null,
      name: s.kind === 'human' ? humanName : s.kind === 'bot' ? botName(index, s) : '',
      // False while the stage has not answered for this seat yet: show neither a model nor "follows".
      modelKnown: s.kind === 'bot' ? s.modelKnown : false,
      modelId: s.kind === 'bot' ? s.modelId : null,
      // A seat that follows the card shows the model the host resolves, so the label never lies.
      modelName: s.kind === 'bot' && s.modelKnown ? (s.modelId ? s.modelName || s.modelId : hostModelName()) : null,
      modelLane: s.kind === 'bot' && s.modelId ? s.modelLane : null,
      // The reasoning depth the player chose in the host's picker; null is the model's default.
      thinkingDepth: s.kind === 'bot' ? s.thinkingDepth : null,
      // The depth as the host names it to this player; show this, not the raw value.
      thinkingDepthLabel: s.kind === 'bot' && s.thinkingDepth ? s.thinkingDepthLabel || s.thinkingDepth : null,
      personaId: s.kind === 'bot' ? s.personaId : null,
      error: s.kind === 'bot' ? s.error : null,
    });
  }
  function getState() { return Object.freeze({ spectating, seats: Object.freeze(seats.map(view)) }); }
  function changed() { if (live && typeof onChange === 'function') { try { onChange(getState()); } catch { /* card bug */ } } }

  function placeBot(s) { s.kind = 'bot'; s.personaId = s.personaId && personaById.has(s.personaId) ? s.personaId : nextPersona(); s.error = null; }

  function addBot(seatId) {
    if (!live || active() >= maxPlayers) return false;
    const s = seatId ? seat(seatId) : seats.find((x) => x.kind === 'empty' && x.contextId);
    if (!s || s.kind !== 'empty' || !s.contextId) return false;
    placeBot(s);
    changed();
    return true;
  }
  function removeBot(seatId) {
    const s = seat(seatId);
    if (!live || !s || s.kind !== 'bot' || active() - 1 < minPlayers) return false;
    if (spectating && bots() - 1 < Math.max(minPlayers, 2)) return false;
    if (s.seatId === humanSeat) return false; // the human seat's bot leaves only when the player sits back down
    s.kind = 'empty'; s.error = null;
    changed();
    return true;
  }

  /** Spectating hands the player's seat to a bot when it has a context, then fills seats up to minPlayers. */
  function setSpectating(enabled) {
    if (!live || !allowSpectate || !!enabled === spectating) return false;
    const h = humanSeat ? seat(humanSeat) : null;
    if (enabled) {
      const empties = seats.filter((x) => x.kind === 'empty' && x.contextId);
      const fromHuman = h && h.contextId ? 1 : 0;
      const need = Math.max(minPlayers, 2) - bots() - fromHuman;
      if (need > empties.length) return false;
      spectating = true;
      if (h) {
        if (h.contextId) placeBot(h); else h.kind = 'empty';
      }
      for (const s of empties.slice(0, Math.max(0, need))) placeBot(s);
    } else {
      if (h && active() - (h.kind === 'bot' ? 1 : 0) + 1 > maxPlayers) return false;
      spectating = false;
      if (h) { h.kind = 'human'; h.error = null; }
    }
    changed();
    return true;
  }

  function setSeatPersona(seatId, personaId) {
    const s = seat(seatId);
    if (!live || !s || s.kind !== 'bot' || !personaById.has(personaId)) return false;
    s.personaId = personaId;
    changed();
    return true;
  }
  /** Vars a seat's context run should receive: the persona's promptVars plus the seat's identity. */
  function seatVars(seatId) {
    const s = seat(seatId);
    if (!s || s.kind !== 'bot') return null;
    const p = personaById.get(s.personaId);
    return { ...(object(p?.promptVars) ? p.promptVars : {}), seatId: s.seatId, persona: p ? p.label : null };
  }

  async function listModels(seatId) {
    const s = seat(seatId);
    if (!s || !s.contextId || typeof sdk?.context?.models !== 'function') return { ok: false, error: 'NOT_SUPPORTED', groups: [] };
    try {
      const r = await sdk.context.models(s.contextId);
      if (!object(r) || !Array.isArray(r.models)) {
        return { ok: false, error: (object(r) && typeof r.error === 'string' && r.error) || 'INVALID_RESPONSE', groups: [] };
      }
      return { ok: true, selected: r.selected ?? null, groups: groupModels(r.models, { requiresTools }) };
    } catch (e) { return { ok: false, error: e?.code || 'UNKNOWN', groups: [] }; }
  }

  /** null follows the card's model. Errors are kept on the seat so the lobby can point at it. */
  async function setSeatModel(seatId, modelId) {
    const s = seat(seatId);
    if (!live || !s || s.kind !== 'bot' || !s.contextId) return { ok: false, error: 'INVALID_ARGS' };
    if (modelId !== null && (typeof modelId !== 'string' || !modelId || modelId.length > 128)) return { ok: false, error: 'INVALID_ARGS' };
    if (typeof sdk?.context?.setModel !== 'function') return { ok: false, error: 'NOT_SUPPORTED' };
    try {
      const r = await sdk.context.setModel(s.contextId, modelId ?? '');
      s.modelId = r?.selected ?? null;
      const row = s.modelId ? await rowOf(s, s.modelId) : null;
      s.modelName = row ? row.name : null;
      s.modelLane = row ? row.lane : null;
      // setModel without a depth puts the seat back on the model's default depth.
      s.thinkingDepth = null;
      s.thinkingDepthLabel = null;
      s.modelKnown = true;
      s.error = null;
      changed();
      return { ok: true };
    } catch (e) {
      const error = e?.code || 'UNKNOWN';
      s.error = error === 'MODEL_UNSUPPORTED' ? 'MODEL_UNSUPPORTED' : s.error;
      changed();
      return { ok: false, error };
    }
  }
  const rowIn = (list, id) => {
    const m = (Array.isArray(list) ? list : []).find((x) => x?.id === id);
    return { name: (m && typeof m.name === 'string' && m.name) || id, lane: (m && typeof m.lane === 'string' && m.lane) || null };
  };
  async function rowOf(s, id) {
    try { return rowIn((await sdk.context.models(s.contextId))?.models, id); } catch { return { name: id, lane: null }; }
  }

  /** Takes in what the host's own picker already saved for a seat; nothing is written back. */
  function adoptSeatModel(seatId, picked) {
    const s = seat(seatId);
    if (!live || !s || s.kind !== 'bot' || !object(picked)) return false;
    const id = typeof picked.model === 'string' && picked.model ? picked.model : null;
    s.modelId = id;
    s.modelKnown = true;
    s.modelName = id ? (typeof picked.name === 'string' && picked.name) || id : null;
    s.modelLane = id && typeof picked.lane === 'string' && picked.lane ? picked.lane : null;
    s.thinkingDepth = typeof picked.thinkingDepth === 'string' && picked.thinkingDepth ? picked.thinkingDepth : null;
    s.thinkingDepthLabel = s.thinkingDepth && typeof picked.thinkingDepthLabel === 'string' && picked.thinkingDepthLabel ? picked.thinkingDepthLabel : null;
    s.error = null;
    changed();
    return true;
  }

  /**
   * Gives every AI seat a model at random: one model per series first, so neighbours differ as
   * much as the catalogue allows, and only models that can play (tools, when the card needs them).
   * A model with several lanes counts once and gets its first lane.
   */
  async function randomizeSeatModels(random = Math.random) {
    const bots = seats.filter((s) => s.kind === 'bot' && s.contextId);
    if (!live || !bots.length) return { ok: false, error: 'INVALID_ARGS' };
    const list = await listModels(bots[0].seatId);
    if (!list.ok) return { ok: false, error: list.error };
    const shuffle = (xs) => { const a = [...xs]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
    const series = shuffle(list.groups.map((g) => {
      const byName = new Map();
      for (const m of g.models) if (!m.disabled && !byName.has(m.name)) byName.set(m.name, m.id);
      return shuffle([...byName.values()]);
    }).filter((ids) => ids.length));
    const order = [];
    for (let round = 0; series.some((ids) => ids.length > round); round++) for (const ids of series) if (ids[round]) order.push(ids[round]);
    if (!order.length) return { ok: false, error: 'NO_MODELS' };
    const picks = [];
    for (const [i, s] of bots.entries()) {
      const r = await setSeatModel(s.seatId, order[i % order.length]);
      if (!r.ok) return { ok: false, error: r.error, picks };
      picks.push({ seatId: s.seatId, modelId: order[i % order.length] });
    }
    return { ok: true, picks };
  }

  /** Puts every AI seat back on the conversation's model. */
  async function clearSeatModels() {
    const bots = seats.filter((s) => s.kind === 'bot' && s.contextId);
    for (const s of bots) {
      const r = await setSeatModel(s.seatId, null);
      if (!r.ok) return { ok: false, error: r.error };
    }
    return { ok: true };
  }

  /** Marks a seat whose run came back MODEL_UNSUPPORTED (or clears it with null). */
  function markSeatError(seatId, code) {
    const s = seat(seatId);
    if (!s || s.kind !== 'bot') return false;
    s.error = code === null ? null : String(code);
    changed();
    return true;
  }

  /** Re-reads every AI seat's real selection, e.g. after the host's model picker cleared them. */
  // A page that has only just opened may ask before the stage can answer (its conversation is
  // not ready yet); those seats would keep showing "follows the chat model" over a choice the
  // player made. A read that fails is tried again, a little later each time.
  const SYNC_RETRY_MS = [400, 800, 1600, 3200, 6400, 12800];
  let syncTimer = null, syncTries = 0;
  async function syncFromHost() {
    if (!live || typeof sdk?.context?.models !== 'function') return { ok: false };
    let missed = 0;
    await Promise.all(seats.filter((s) => s.kind === 'bot' && s.contextId).map(async (s) => {
      try {
        const r = await sdk.context.models(s.contextId);
        s.modelId = r?.selected ?? null;
        const row = s.modelId ? rowIn(r?.models, s.modelId) : null;
        s.modelName = row ? row.name : null;
        s.modelLane = row ? row.lane : null;
        s.thinkingDepth = typeof r?.selectedThinkingDepth === 'string' && r.selectedThinkingDepth ? r.selectedThinkingDepth : null;
        s.thinkingDepthLabel = s.thinkingDepth && typeof r?.selectedThinkingDepthLabel === 'string' && r.selectedThinkingDepthLabel ? r.selectedThinkingDepthLabel : null;
        s.modelKnown = true;
      } catch { missed++; /* keep the last known label and read again below */ }
    }));
    if (!live) return { ok: !missed };
    changed();
    clearTimeout(syncTimer);
    syncTimer = null;
    if (!missed) syncTries = 0;
    else if (syncTries < SYNC_RETRY_MS.length) {
      syncTimer = setTimeout(() => { syncTimer = null; syncFromHost().catch(() => {}); }, SYNC_RETRY_MS[syncTries++]);
    }
    return { ok: !missed };
  }

  // The host's picker may clear per-context choices; re-read so the labels stay true.
  if (typeof sdk?.on === 'function') sdk.on('model:change', () => { if (live) syncFromHost().catch(() => {}); });
  // Another conversation may come with the stage ready where it was not: start the reads afresh.
  if (typeof sdk?.on === 'function') sdk.on('conversation:switch', () => { if (live) { syncTries = 0; syncFromHost().catch(() => {}); } });

  // Place the starting bots.
  for (let i = 0; i < Math.max(0, defaultActiveBots); i++) if (!addBot()) break;

  function dispose() { live = false; clearTimeout(syncTimer); syncTimer = null; }

  return Object.freeze({ getState, addBot, removeBot, setSpectating, setSeatPersona, seatVars, listModels, setSeatModel, adoptSeatModel, randomizeSeatModels, clearSeatModels, markSeatError, syncFromHost, dispose });
}
