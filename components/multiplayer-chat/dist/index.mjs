/**
 * Headless multiplayer chat log, catch-up, unread divider, and personal `sdk.save`
 * archive component built strictly on public `sdk.room` (and optional `sdk.save`).
 *
 * Privacy & safety guarantees:
 * - Player-authored text always travels in `sdk.room.send({ text })` so platform
 *   moderation, reporting, and blocking apply.
 * - Messages addressed to `'lead'` (`to === 'lead'`) or belonging to other components'
 *   internal protocol namespaces (`data.$part`) are NEVER ingested or persisted — even
 *   when this client is currently the room lead.
 * - Personal `sdk.save` archives contain ONLY messages visible to this player.
 * - `post()` keeps the player's own lines in order in an outbox and never adds anything to `data`: the
 *   platform counts repeated lines only where there is no `data`.
 * - Lead-authored / AI-takeover messages are only trusted when server-verified `m.lead === true`,
 *   and carry `aiTakeover` + `reportableHuman: false` so UI/moderation never blames the human.
 */

export const DEFAULT_NAMESPACE = 'chat';
const SAVE_KEY_RE = /^[A-Za-z0-9_-]{1,64}$/;
const DEFAULT_MAX_MESSAGES = 500;
const DEFAULT_MAX_ARCHIVE_BYTES = 58 * 1024; // comfortably under 64 KiB save value cap

const encoder = new TextEncoder();
const jsonBytes = (v) => {
  try { return encoder.encode(JSON.stringify(v) ?? '').length; } catch { return Number.POSITIVE_INFINITY; }
};
const clone = (v) => (v === undefined ? v : JSON.parse(JSON.stringify(v)));

export function defaultChatSaveKey(roomCode) {
  const safe = String(roomCode ?? 'room').replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 48);
  return `room_chat_${safe || 'room'}`;
}

function resolveSaveKey(saveKeyOpt, roomCode) {
  const raw = typeof saveKeyOpt === 'function' ? saveKeyOpt(roomCode) : (saveKeyOpt || defaultChatSaveKey(roomCode));
  if (typeof raw !== 'string' || !SAVE_KEY_RE.test(raw)) {
    throw new TypeError(`Invalid saveKey "${raw}": must match ${SAVE_KEY_RE}`);
  }
  return raw;
}

/**
 * Reads a player's previously persisted room chat archive from `sdk.save`
 * (usable after the room has ended or in a fresh page reload).
 */
export function readRoomChatArchive(save, roomCode, { saveKey } = {}) {
  if (!save || typeof save.get !== 'function') return null;
  const key = resolveSaveKey(saveKey, roomCode);
  const raw = save.get(key);
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.messages)) return null;
  return clone(raw);
}

// ---------------------------------------------------------------------------
// Shared plain-text URL tokenizer matching the platform's link rules.
// ---------------------------------------------------------------------------

const isWhitespaceControlCode = (cp) => cp >= 0x09 && cp <= 0x0d;

const isStrippedInvisibleCode = (cp) =>
  (cp >= 0x00 && cp <= 0x08) ||
  (cp >= 0x0e && cp <= 0x1f) ||
  (cp >= 0x7f && cp <= 0x9f) ||
  cp === 0x00ad ||
  cp === 0x034f ||
  cp === 0x061c ||
  cp === 0x115f ||
  cp === 0x1160 ||
  cp === 0x17b4 ||
  cp === 0x17b5 ||
  cp === 0x180e ||
  (cp >= 0x200b && cp <= 0x200f) ||
  (cp >= 0x202a && cp <= 0x202e) ||
  (cp >= 0x2060 && cp <= 0x206f) ||
  cp === 0x3164 ||
  (cp >= 0xfe00 && cp <= 0xfe0f) ||
  cp === 0xfeff ||
  cp === 0xffa0;

export function toUrlScanCopy(rawText) {
  const chars = [];
  const origIndices = [];
  for (let i = 0; i < rawText.length; i++) {
    const code = rawText.charCodeAt(i);
    if (isWhitespaceControlCode(code)) {
      chars.push(' ');
      origIndices.push(i);
    } else if (!isStrippedInvisibleCode(code)) {
      chars.push(rawText[i]);
      origIndices.push(i);
    }
  }
  return { text: chars.join(''), origIndices };
}

const isUrlTerminator = (ch) => {
  if (!ch) return true;
  const code = ch.charCodeAt(0);
  if (/\s/.test(ch)) return true;
  if (
    ch === ',' ||
    ch === "'" ||
    ch === '"' ||
    ch === '`' ||
    ch === '<' ||
    ch === '>' ||
    ch === '(' ||
    ch === ')' ||
    ch === '[' ||
    ch === ']' ||
    ch === '{' ||
    ch === '}' ||
    ch === '|' ||
    ch === '\\'
  ) {
    return true;
  }
  return (
    (code >= 0x2018 && code <= 0x201d) ||
    (code >= 0x3000 && code <= 0x30ff) ||
    (code >= 0x3400 && code <= 0x9fff) ||
    (code >= 0xac00 && code <= 0xd7af) ||
    (code >= 0xf900 && code <= 0xfaff) ||
    (code >= 0xff00 && code <= 0xffef)
  );
};

const isTrailingSentencePunct = (ch) =>
  ch === '.' || ch === ';' || ch === ':' || ch === '!' || ch === '?';

const isAsciiWordOrDot = (ch) => {
  if (!ch) return false;
  const c = ch.charCodeAt(0);
  return (c >= 48 && c <= 57) || (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c === 95 || c === 46;
};

const matchUrlPrefixAt = (s, i) => {
  const slice8 = s.slice(i, i + 8).toLowerCase();
  if (slice8 === 'https://') return { kind: 'https', len: 8 };
  if (slice8.startsWith('http://')) return { kind: 'http', len: 7 };
  if (slice8.startsWith('www.')) {
    if (i > 0 && isAsciiWordOrDot(s[i - 1])) return null;
    return { kind: 'www', len: 4 };
  }
  return null;
};

const isOwnHost = (url, ownHosts) => {
  if (url.username !== '' || url.password !== '') return false;
  const host = url.hostname.toLowerCase().replace(/\.+$/, '');
  if (!host) return false;
  for (const raw of ownHosts) {
    const d = String(raw).toLowerCase().replace(/\.+$/, '');
    if (!d) continue;
    if (host === d || host.endsWith('.' + d)) return true;
  }
  return false;
};

const truncateExcerpt = (s, max = 120) => (s.length <= max ? s : s.slice(0, max - 1) + '…');

/**
 * Extracts http(s):// and www. URL spans using the exact same boundary rules as the
 * platform's room text guard. Never matches `javascript:`, `data:`, or bare domains;
 * `user@host` URLs and URLs containing invisible characters are marked `linkable: false`.
 */
export function extractUrlSpans(rawText, ownHosts = []) {
  if (typeof rawText !== 'string' || !rawText) return [];
  const hosts = Array.isArray(ownHosts) ? ownHosts : [];
  const { text: scan, origIndices } = toUrlScanCopy(rawText);
  const spans = [];
  let i = 0;

  while (i < scan.length) {
    const pref = matchUrlPrefixAt(scan, i);
    if (!pref) {
      i += 1;
      continue;
    }

    let j = i + pref.len;
    while (j < scan.length) {
      if (isUrlTerminator(scan[j])) break;
      const tail = scan.slice(j, j + 8).toLowerCase();
      if (tail === 'https://' || tail.startsWith('http://')) break;
      j += 1;
    }

    let endScan = j;
    while (endScan > i + pref.len && isTrailingSentencePunct(scan[endScan - 1])) {
      endScan -= 1;
    }

    if (endScan <= i + pref.len) {
      i = Math.max(i + 1, j);
      continue;
    }

    const scanned = scan.slice(i, endScan);
    const rawStart = origIndices[i];
    const rawEnd = origIndices[endScan - 1] + 1;
    const raw = rawText.slice(rawStart, rawEnd);
    const hadInvisibleInside = raw.length !== scanned.length;

    const candidate = pref.kind === 'www' ? `https://${scanned}` : scanned;
    let parsed = null;
    try {
      const u = new URL(candidate);
      if ((u.protocol === 'http:' || u.protocol === 'https:') && u.hostname.length > 0) {
        parsed = u;
      }
    } catch {
      parsed = null;
    }

    const hasUserInfo = Boolean(parsed && (parsed.username !== '' || parsed.password !== ''));
    const own = Boolean(parsed && !hasUserInfo && isOwnHost(parsed, hosts));
    const external = !own;
    const linkable = Boolean(parsed && !hasUserInfo && !hadInvisibleInside);

    spans.push({
      raw,
      scanned,
      href: linkable && parsed ? parsed.href : null,
      start: rawStart,
      end: rawEnd,
      own,
      external,
      hasUserInfo,
      linkable,
      excerpt: truncateExcerpt(scanned),
    });

    i = j;
  }

  return spans;
}

/**
 * Splits plain text into `{ kind: 'text', text }` and `{ kind: 'link', text, href, own }`
 * segments whose link boundaries match `extractUrlSpans` verbatim.
 */
export function tokenizePlainTextLinks(rawText, ownHosts = []) {
  if (typeof rawText !== 'string' || !rawText) return [];
  const spans = extractUrlSpans(rawText, ownHosts).filter((s) => s.linkable && s.href !== null);
  if (spans.length === 0) return [{ kind: 'text', text: rawText }];

  const out = [];
  let cursor = 0;
  for (const s of spans) {
    if (s.start > cursor) out.push({ kind: 'text', text: rawText.slice(cursor, s.start) });
    out.push({ kind: 'link', text: rawText.slice(s.start, s.end), href: s.href, own: s.own });
    cursor = s.end;
  }
  if (cursor < rawText.length) out.push({ kind: 'text', text: rawText.slice(cursor) });
  return out;
}

export function createRoomChat(options = {}) {
  const {
    sdk,
    namespace = DEFAULT_NAMESPACE,
    save: explicitSave,
    persist: explicitPersist,
    saveKey,
    maxMessages = DEFAULT_MAX_MESSAGES,
    maxArchiveBytes: explicitMaxBytes,
    hideOffline = false,
    isBlocked = null,
    filter = null,
    saveDebounceMs = 0,
  } = options;

  if (!sdk || !sdk.room || typeof sdk.on !== 'function') {
    throw new TypeError('createRoomChat requires { sdk: { room, on } }');
  }

  const { room } = sdk;
  const saveStore = explicitSave ?? sdk.save ?? null;
  const persistEnabled = explicitPersist ?? Boolean(saveStore && typeof saveStore.set === 'function');

  let disposed = false;
  let roomCode = null;
  let hydratedCode = null;
  let selfId = null;
  let roomEnded = false;
  let lastSeq = 0;
  let readSeq = 0;
  let firstUnreadSeq = null; // Strictly first message seq received across a disconnect/catch-up gap
  let disconnectGap = false;
  let preGapSeq = 0;
  let archivedAt = null;
  let saving = false;
  let saveQueued = false;
  let activeSavePromise = null;
  let saveTimer = null;
  let catchingUp = false;
  let outboxId = 0;
  let outboxTimer = null;
  const outbox = [];
  const bySeq = new Map();
  let ordered = [];
  const listeners = new Set();

  function safeRoomInfo() {
    try { return room.info(); } catch { return null; }
  }

  function safeRoomMembers() {
    try { return room.members(); } catch { return []; }
  }

  function safeRoomLead() {
    try { return room.lead.get(); } catch { return { id: null, term: 0, self: false }; }
  }

  function refreshIdentity() {
    const info = safeRoomInfo();
    if (info) {
      if (!roomCode) roomCode = info.code;
      if (!selfId) selfId = info.self;
      if (roomCode && hydratedCode !== roomCode) {
        hydratedCode = roomCode;
        hydrateFromSave(roomCode);
      }
    }
  }

  function computeMaxBytes() {
    const lim = saveStore?.limits?.();
    const storeCap = lim && typeof lim.maxValueBytes === 'number' && lim.maxValueBytes > 0
      ? Math.max(256, Math.floor(lim.maxValueBytes * 0.9))
      : null;
    if (typeof explicitMaxBytes === 'number' && explicitMaxBytes > 0) {
      return storeCap !== null ? Math.min(explicitMaxBytes, lim.maxValueBytes) : explicitMaxBytes;
    }
    return storeCap ?? DEFAULT_MAX_ARCHIVE_BYTES;
  }

  function emitChange() {
    if (disposed || listeners.size === 0) return;
    const snap = snapshot();
    for (const fn of [...listeners]) {
      try { fn(snap); } catch { /* listener errors do not break chat log */ }
    }
  }

  function isVisibleChatMessage(m) {
    if (!m || m.seq === null || m.seq === undefined) return false;
    // CRITICAL privacy rule: NEVER ingest `to === 'lead'` messages (even if this client is lead!).
    if (m.to === 'lead') return false;
    const me = selfId ?? safeRoomInfo()?.self ?? null;
    if (m.to !== 'everyone') {
      if (!Array.isArray(m.to)) return false;
      if (!me || (!m.to.includes(me) && m.from !== me)) return false;
    }
    // Ignore other components' internal control frames
    const part = m.data && typeof m.data === 'object' ? m.data.$part : undefined;
    if (part !== undefined && part !== namespace) return false;
    if (typeof filter === 'function') return Boolean(filter(m));
    return typeof m.text === 'string' && m.text.length > 0;
  }

  function normalizeMessage(m) {
    const me = selfId ?? safeRoomInfo()?.self ?? null;
    const rawData = m.data && typeof m.data === 'object' ? m.data : null;
    const meta = rawData?.$chat && typeof rawData.$chat === 'object' ? rawData.$chat : null;

    // Only trust lead/ai/system/aiTakeover flags when server-verified m.lead === true!
    const trustedLeadMeta = Boolean(m.lead && meta);
    // The room's own AI: only the platform sends a message from nobody with `ai` beside the text.
    const roomAi = m.from === null && m.ai ? clone(m.ai) : null;
    const kind = roomAi ? 'ai' : trustedLeadMeta && ['lead', 'ai', 'system'].includes(meta.kind) ? meta.kind : 'player';
    const rawAiTakeover = Boolean(trustedLeadMeta && meta.aiTakeover === true);
    const seatId = typeof meta?.seatId === 'string' && meta.seatId ? meta.seatId : null;
    const speaker = trustedLeadMeta && typeof meta.speaker === 'string' && meta.speaker ? meta.speaker : m.name;

    // Strip internal wrapper fields when exposing user payload
    let userData = null;
    if (rawData) {
      const rest = { ...rawData };
      delete rest.$chat;
      delete rest.$part;
      if (Object.keys(rest).length > 0) userData = clone(rest);
    }

    const mutedByEngine = Boolean(m.muted);
    const aiTakeover = hideOffline ? null : rawAiTakeover;
    const authorKind = hideOffline ? kind : (rawAiTakeover ? 'ai-takeover' : kind);

    return {
      seq: m.seq,
      from: m.from,
      name: m.name,
      speaker,
      seatId,
      kind,
      authorKind,
      aiTakeover,
      reportableHuman: kind === 'player' && !rawAiTakeover,
      lead: Boolean(m.lead),
      to: Array.isArray(m.to) ? [...m.to] : m.to,
      text: m.text,
      ai: roomAi,
      data: userData,
      at: m.at,
      by: m.by ?? null,
      self: Boolean(me && m.from === me && kind === 'player' && !rawAiTakeover),
      mutedByEngine,
    };
  }

  function ingest(rawList, { fromGap = false } = {}) {
    refreshIdentity();
    let added = 0;
    let firstAddedSeq = null;
    for (const m of rawList) {
      if (!isVisibleChatMessage(m)) continue;
      if (bySeq.has(m.seq)) continue;
      const entry = normalizeMessage(m);
      bySeq.set(m.seq, entry);
      if (m.seq > lastSeq) lastSeq = m.seq;
      if (firstAddedSeq === null || m.seq < firstAddedSeq) firstAddedSeq = m.seq;
      added += 1;
      // Now in the log: not shown a second time while its answer is still on the way.
      if (entry.self) { const o = outbox.find((e) => e.state === 'sending' && e.text === entry.text); if (o) o.arrived = true; }
    }
    if (added === 0) return 0;

    ordered = [...bySeq.values()].sort((a, b) => a.seq - b.seq);
    if (ordered.length > maxMessages) {
      const drop = ordered.splice(0, ordered.length - maxMessages);
      for (const d of drop) bySeq.delete(d.seq);
    }

    if ((fromGap || disconnectGap) && firstAddedSeq !== null) {
      const candidate = ordered.find((m) => m.seq > preGapSeq && m.seq > readSeq && !m.self);
      if (candidate && firstUnreadSeq === null) {
        firstUnreadSeq = candidate.seq;
      }
    }

    scheduleSave();
    emitChange();
    return added;
  }

  function buildArchivePayload() {
    const budget = computeMaxBytes();
    const list = ordered.map(({ mutedByEngine: _m, ...entry }) => clone(entry));
    const payload = {
      v: 1,
      roomCode,
      selfId,
      lastSeq,
      readSeq,
      savedAt: Date.now(),
      messages: list,
    };
    while (payload.messages.length > 0 && jsonBytes(payload) > budget) {
      // Trim oldest entries first so archive always fits within sdk.save limits
      const dropCount = Math.max(1, Math.ceil(payload.messages.length * 0.1));
      payload.messages.splice(0, dropCount);
    }
    return payload;
  }

  async function flushSave() {
    if (!persistEnabled || !saveStore || !roomCode) return false;
    if (saving) {
      saveQueued = true;
      return activeSavePromise ?? false;
    }
    saving = true;
    activeSavePromise = (async () => {
      let ok = false;
      try {
        do {
          saveQueued = false;
          const key = resolveSaveKey(saveKey, roomCode);
          const useGuard = Boolean(sdk.capabilities?.().saveGuard && typeof saveStore.version === 'function');
          let written = false;
          for (let attempt = 0; attempt < 3; attempt++) {
            const payload = buildArchivePayload();
            try {
              if (useGuard) {
                await saveStore.set(key, payload, { ifVersion: saveStore.version(key) });
              } else {
                await saveStore.set(key, payload);
              }
              archivedAt = payload.savedAt;
              written = true;
              ok = true;
              break;
            } catch (err) {
              if (err?.code === 'OUTDATED' && useGuard) continue;
              ok = false;
              break;
            }
          }
          if (written) emitChange();
        } while (saveQueued && !disposed);
        return ok;
      } finally {
        saving = false;
        activeSavePromise = null;
      }
    })();
    return activeSavePromise;
  }

  function scheduleSave() {
    if (!persistEnabled || !saveStore || !roomCode) return;
    if (saveDebounceMs <= 0) {
      void flushSave();
      return;
    }
    if (saveTimer !== null) return;
    saveTimer = setTimeout(() => {
      saveTimer = null;
      if (!disposed) void flushSave();
    }, saveDebounceMs);
    saveTimer?.unref?.();
  }

  async function catchUp({ markGap = false } = {}) {
    if (disposed || catchingUp) return 0;
    const info = safeRoomInfo();
    if (!info) return 0;
    refreshIdentity();
    catchingUp = true;
    try {
      let cursor = lastSeq;
      const fetched = [];
      for (;;) {
        const res = await room.messages({ after: cursor, limit: 200 });
        for (const m of res.items) {
          if (m.seq !== null && m.seq > cursor) cursor = m.seq;
          fetched.push(m);
        }
        if (!res.more || res.items.length === 0) break;
      }
      const added = ingest(fetched, { fromGap: markGap || disconnectGap });
      disconnectGap = false;
      return added;
    } catch {
      return 0;
    } finally {
      catchingUp = false;
    }
  }

  function hydrateFromSave(code) {
    if (!persistEnabled || !saveStore || !code) return false;
    const saved = readRoomChatArchive(saveStore, code, { saveKey });
    if (!saved) return false;
    let changed = false;
    for (const m of saved.messages) {
      if (typeof m.seq !== 'number' || bySeq.has(m.seq)) continue;
      if (m.to === 'lead') continue; // defense in depth
      bySeq.set(m.seq, { ...clone(m), mutedByEngine: false });
      if (m.seq > lastSeq) lastSeq = m.seq;
      changed = true;
    }
    if (typeof saved.readSeq === 'number' && saved.readSeq > readSeq) {
      readSeq = saved.readSeq;
    }
    if (typeof saved.savedAt === 'number') archivedAt = saved.savedAt;
    if (changed) {
      ordered = [...bySeq.values()].sort((a, b) => a.seq - b.seq);
      preGapSeq = lastSeq;
      disconnectGap = true;
      emitChange();
    }
    return changed;
  }

  const refuse = (code, message = code) => Object.assign(new Error(message), { code });

  function checkLine(text, to) {
    if (typeof text !== 'string' || !text.trim()) throw refuse('INVALID_ARGS', 'INVALID_ARGS: text must be a non-empty string');
    if (to === 'lead') throw refuse('INVALID_ARGS', 'INVALID_ARGS: chat messages cannot target "lead"; use "everyone" or member ids');
  }

  async function sendLine(text, { to, seatId, data }) {
    const payload = {};
    if (data && typeof data === 'object') Object.assign(payload, data);
    delete payload.$chat;
    delete payload.$part;
    if (seatId) payload.$chat = { kind: 'player', seatId };
    const hasData = Object.keys(payload).length > 0;
    const res = await room.send({
      text,
      to,
      ...(hasData ? { data: { $part: namespace, ...payload } } : {}),
      keep: true,
    });
    if (res?.seq !== null && res?.seq !== undefined) {
      if (res.seq > readSeq) readSeq = res.seq;
      if (firstUnreadSeq !== null && readSeq >= firstUnreadSeq) firstUnreadSeq = null;
      scheduleSave();
    }
    return res;
  }

  // ---- outbox: only the first line is ever on its way, so nothing overtakes a line that waits
  const online = () => Boolean(safeRoomInfo()) && (typeof room.connection !== 'function' || room.connection() === 'online');
  const lineOf = ({ text, to, seatId, data }) => ({ text, to: Array.isArray(to) ? [...to] : to, seatId, data: data ? clone(data) : null });

  /** Sends the first line when it may go. Offline it is not handed over: the platform would keep it
   *  for later, and then it could not be taken back. */
  function pump() {
    clearTimeout(outboxTimer);
    outboxTimer = null;
    const o = outbox.find((e) => e.state !== 'blocked');
    if (disposed || roomEnded || !o || o.state === 'sending' || o.state === 'failed' || !online()) return;
    const left = o.state === 'waiting' ? o.sendAt - Date.now() : 0;
    if (left > 0) {
      outboxTimer = setTimeout(pump, left);
      return;
    }
    Object.assign(o, { state: 'sending', sendAt: null, code: null, detail: null });
    sendLine(o.text, o).then((res) => {
      drop(o);
      o.resolve(res);
    }, (e) => {
      if (!outbox.includes(o)) return;
      o.code = e?.code ?? 'NETWORK';
      o.detail = e?.data ? clone(e.data) : null;
      const ms = Number(e?.data?.retryAfterMs);
      if (o.code === 'RATE_LIMITED' && ms > 0 && !o.again) {
        Object.assign(o, { state: 'waiting', again: true, sendAt: Date.now() + ms });
      } else {
        o.state = o.code === 'CONTENT_BLOCKED' ? 'blocked' : 'failed';
        o.reject(e);
      }
    }).then(() => {
      pump();
      emitChange();
    });
  }

  function drop(o) {
    const at = outbox.indexOf(o);
    if (at >= 0) outbox.splice(at, 1);
  }

  function waitFor(o) {
    return new Promise((resolve, reject) => Object.assign(o, { resolve, reject }));
  }

  function emptyOutbox() {
    clearTimeout(outboxTimer);
    outboxTimer = null;
    for (const o of outbox.splice(0)) o.reject(refuse('CANCELLED'));
  }

  function snapshot() {
    refreshIdentity();
    const members = safeRoomMembers();
    const mutedIds = new Set(members.filter((m) => m.muted).map((m) => m.id));

    const messages = ordered.map((entry) => {
      const blocked = Boolean(
        entry.mutedByEngine ||
        mutedIds.has(entry.from) ||
        (typeof isBlocked === 'function' && isBlocked(entry.from, entry))
      );
      const { mutedByEngine: _m, ...rest } = entry;
      return { ...clone(rest), blocked };
    });

    const unreadCount = ordered.filter((m) => m.seq > readSeq && !m.self).length;
    return {
      roomCode,
      selfId,
      messages,
      lastSeq,
      readSeq,
      unreadCount,
      firstUnreadSeq,
      archivedAt,
      roomEnded,
      saving,
      outbox: outbox.filter((o) => !o.arrived).map((o) => ({ id: o.id, ...lineOf(o), state: o.state, sendAt: o.sendAt, code: o.code, detail: o.detail ? clone(o.detail) : null })),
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

  sub('room:message', (m) => {
    ingest([m], { fromGap: disconnectGap });
  });

  sub('room:change', (ev) => {
    refreshIdentity();
    if (ev?.connection === 'reconnecting') {
      disconnectGap = true;
      preGapSeq = lastSeq;
    } else if (ev?.connection === 'online') {
      if (roomCode && ordered.length === 0) hydrateFromSave(roomCode);
      void catchUp({ markGap: disconnectGap });
    }
    pump();
    emitChange();
  });

  sub('room:end', () => {
    roomEnded = true;
    emptyOutbox();
    if (saveTimer !== null) {
      clearTimeout(saveTimer);
      saveTimer = null;
    }
    void flushSave();
    emitChange();
  });

  // Initial hydration if already in a room when mounted (supports late mounting after join!)
  const initialInfo = safeRoomInfo();
  if (initialInfo) {
    refreshIdentity();
    void catchUp({ markGap: ordered.length > 0 });
  }

  return {
    namespace,
    snapshot,
    messages: () => snapshot().messages,
    catchUp: () => catchUp({ markGap: disconnectGap }),
    saveNow: () => flushSave(),

    subscribe(fn) {
      if (typeof fn !== 'function') throw new TypeError('subscribe listener must be a function');
      listeners.add(fn);
      return () => { listeners.delete(fn); };
    },

    /**
     * Sends a player-authored chat message. Text always goes in `sdk.room.send({ text })`
     * so platform moderation, reporting, and blocking apply.
     */
    async send(text, { to = 'everyone', seatId = null, data = null } = {}) {
      checkLine(text, to);
      return await sendLine(text, { to, seatId, data });
    },

    /**
     * Sends a player-authored line through the outbox (`snapshot().outbox`): lines leave in the order
     * they were posted, and a line refused with `RATE_LIMITED` and `retryAfterMs` goes out by itself
     * once. Settles when the line was sent, or when it needs the player: blocked, failed or taken back.
     */
    async post(text, { to = 'everyone', seatId = null, data = null } = {}) {
      checkLine(text, to);
      if (disposed || roomEnded) throw refuse('CANCELLED');
      const o = { id: ++outboxId, text, to, seatId, data: data ? clone(data) : null, state: 'queued', sendAt: null, code: null, detail: null, again: false, arrived: false };
      const done = waitFor(o);
      outbox.push(o);
      pump();
      emitChange();
      return await done;
    },

    /** Takes a line out of the outbox and returns it, or `null` when it is already on its way. */
    cancel(id) {
      const o = outbox.find((e) => e.id === id);
      if (!o || o.state === 'sending') return null;
      drop(o);
      o.reject(refuse('CANCELLED'));
      pump();
      emitChange();
      return lineOf(o);
    },

    /** Sends a line in state `failed` again, in its old place. */
    async resend(id) {
      const o = outbox.find((e) => e.id === id && e.state === 'failed');
      if (!o) throw refuse('INVALID_ARGS', 'INVALID_ARGS: no failed line with this id');
      Object.assign(o, { state: 'queued', again: false });
      const done = waitFor(o);
      pump();
      emitChange();
      return await done;
    },

    /**
     * Lead sends an AI character, AI-takeover, or system message (verified by server `m.lead === true`).
     * `aiTakeover: true` marks `reportableHuman: false` so moderation never blames the offline human.
     */
    async sendAsLead(text, { kind = 'lead', speaker = null, seatId = null, aiTakeover = false, to = 'everyone', data = null } = {}) {
      if (!safeRoomLead().self) {
        const e = new Error('NOT_ALLOWED');
        e.code = 'NOT_ALLOWED';
        throw e;
      }
      if (typeof text !== 'string' || !text.trim()) {
        const e = new Error('INVALID_ARGS: text must be a non-empty string');
        e.code = 'INVALID_ARGS';
        throw e;
      }
      if (to === 'lead') {
        const e = new Error('INVALID_ARGS: chat messages cannot target "lead"');
        e.code = 'INVALID_ARGS';
        throw e;
      }
      const chatMeta = {
        kind: ['lead', 'ai', 'system'].includes(kind) ? kind : 'lead',
        ...(speaker ? { speaker } : {}),
        ...(seatId ? { seatId } : {}),
        ...(aiTakeover && !hideOffline ? { aiTakeover: true } : {}),
      };
      const payload = {
        ...(data && typeof data === 'object' ? data : {}),
        $part: namespace,
        $chat: chatMeta,
      };
      return await room.send({ text, to, data: payload, keep: true, asLead: true });
    },

    /** Lead forwards a message sent to 'lead' while preserving original author attribution. */
    async forward(seq, to = 'everyone') {
      if (!safeRoomLead().self) {
        const e = new Error('NOT_ALLOWED');
        e.code = 'NOT_ALLOWED';
        throw e;
      }
      return await room.forward(seq, to);
    },

    /** Advances `readSeq` and clears the reconnect unread divider (`firstUnreadSeq`). */
    markRead(seq = lastSeq) {
      if (typeof seq === 'number' && seq > readSeq) readSeq = seq;
      if (firstUnreadSeq !== null && readSeq >= firstUnreadSeq) {
        firstUnreadSeq = null;
      }
      scheduleSave();
      emitChange();
    },

    /** Loads the persisted archive for the current or specified room from `sdk.save`. */
    loadArchive(code = roomCode) {
      return readRoomChatArchive(saveStore, code, { saveKey });
    },

    destroy() {
      disposed = true;
      emptyOutbox();
      if (saveTimer !== null) {
        clearTimeout(saveTimer);
        saveTimer = null;
      }
      listeners.clear();
      for (const u of unsubs) {
        try { u(); } catch { /* ignore */ }
      }
      unsubs.length = 0;
    },
  };
}
