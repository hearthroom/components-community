const FORBIDDEN_KEYS = new Set([
  'truth',
  'secretTruth',
  'groundTruth',
  'systemPrompt',
  'worldbook',
  'lorebook',
  'preset',
  'definition',
  'regex',
  'regexes',
  '__proto__',
  'constructor',
  'prototype',
]);

const FORBIDDEN_ACTORS = new Set([
  '__proto__',
  'constructor',
  'prototype',
  'toString',
  'valueOf',
  'hasOwnProperty',
]);

const MAX_META_BYTES = 512;
const encoder = new TextEncoder();

function isPlainObject(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function assertNoForbiddenKeys(obj, context) {
  if (!obj || typeof obj !== 'object') return;
  for (const key of Object.keys(obj)) {
    if (FORBIDDEN_KEYS.has(key)) {
      throw new TypeError(`Forbidden key "${key}" in ${context}`);
    }
  }
}

function validateActor(actor, field = 'actor') {
  if (typeof actor !== 'string' || actor.trim().length === 0 || FORBIDDEN_ACTORS.has(actor)) {
    throw new TypeError(`Invalid ${field}: expected a non-empty safe actor string`);
  }
  return actor;
}

function validateOptionalActor(actor, field) {
  if (actor === undefined || actor === null) return null;
  return validateActor(actor, field);
}

function normalizeRecipients(to, field = 'to') {
  if (to === undefined || to === null) return [];
  const raw = Array.isArray(to) ? to : [to];
  const seen = new Set();
  const out = [];
  for (const item of raw) {
    const id = validateActor(item, field);
    if (!seen.has(id)) {
      seen.add(id);
      out.push(id);
    }
  }
  return out;
}

function validateOptionalWith(value, field = 'with') {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (!Array.isArray(value)) {
    throw new TypeError(`Invalid ${field}: expected an array of actor IDs or null`);
  }
  return normalizeRecipients(value, field);
}

function validateText(value, field = 'text') {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new TypeError(`Invalid ${field}: expected a non-empty string`);
  }
  return value;
}

function validateOptionalText(value, field) {
  if (value === undefined || value === null) return null;
  return validateText(value, field);
}

function validateNumber(value, field) {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new RangeError(`Invalid ${field}: expected a finite number`);
  }
  return value;
}

function validateTags(tags, field = 'tags') {
  if (tags === undefined) return undefined;
  const raw = Array.isArray(tags) ? tags : [tags];
  const seen = new Set();
  const out = [];
  for (const t of raw) {
    if (typeof t !== 'string' || t.trim().length === 0) {
      throw new TypeError(`Invalid entry in ${field}: expected non-empty strings`);
    }
    if (!seen.has(t)) {
      seen.add(t);
      out.push(t);
    }
  }
  return out;
}

function validateStance(value, field = 'stance') {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new TypeError(`Invalid ${field}: expected a non-empty string`);
  }
  return value;
}

function validateVia(value) {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new TypeError('Invalid via: expected a non-empty string');
  }
  return value;
}

function cloneAndValidateJson(value, seen, context) {
  if (value === null || typeof value === 'boolean' || typeof value === 'string') return value;
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new TypeError(`Non-finite number in ${context}`);
    return value;
  }
  if (typeof value !== 'object') {
    throw new TypeError(`Unsupported value type "${typeof value}" in ${context}`);
  }
  if (seen.has(value)) throw new TypeError(`Circular reference in ${context}`);
  seen.add(value);
  if (Array.isArray(value)) {
    const arr = value.map(item => cloneAndValidateJson(item, seen, context));
    seen.delete(value);
    return arr;
  }
  if (!isPlainObject(value)) {
    throw new TypeError(`Expected plain JSON object in ${context}`);
  }
  assertNoForbiddenKeys(value, context);
  const out = {};
  for (const key of Object.keys(value)) {
    if (value[key] === undefined) continue;
    out[key] = cloneAndValidateJson(value[key], seen, context);
  }
  seen.delete(value);
  return out;
}

function validateMeta(meta, field = 'meta') {
  if (meta === undefined) return undefined;
  if (meta === null) return null;
  if (!isPlainObject(meta)) {
    throw new TypeError(`Invalid ${field}: expected a plain JSON object`);
  }
  const cloned = cloneAndValidateJson(meta, new Set(), field);
  const bytes = encoder.encode(JSON.stringify(cloned)).length;
  if (bytes > MAX_META_BYTES) {
    throw new RangeError(`${field} exceeds ${MAX_META_BYTES} UTF-8 bytes (${bytes})`);
  }
  return cloned;
}

function cloneJson(value) {
  if (value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map(cloneJson);
  const out = {};
  for (const key of Object.keys(value)) out[key] = cloneJson(value[key]);
  return out;
}

function runAtomic(state, enabled, fn) {
  if (!enabled) return fn();
  const saved = cloneJson(state);
  try {
    return fn();
  } catch (err) {
    // Restore fields in-place so callers keep the exact same state object reference.
    state.v = saved.v;
    state.nextId = saved.nextId;
    state.seq = saved.seq;
    state.limits = saved.limits;
    state.claims = saved.claims;
    state.notes = saved.notes;
    state.pending = saved.pending;
    throw err;
  }
}

function validateLimits(limits, fallback = { maxNotes: null, maxAge: null }) {
  if (limits === undefined) return { ...fallback };
  if (!isPlainObject(limits)) throw new TypeError('Invalid limits: expected an object');
  let maxNotes = fallback.maxNotes;
  let maxAge = fallback.maxAge;
  if (Object.hasOwn(limits, 'maxNotes')) {
    const v = limits.maxNotes;
    if (v !== null && (!Number.isSafeInteger(v) || v < 1)) {
      throw new RangeError('Invalid limits.maxNotes: expected null or positive integer');
    }
    maxNotes = v;
  }
  if (Object.hasOwn(limits, 'maxAge')) {
    const v = limits.maxAge;
    if (v !== null && (typeof v !== 'number' || !Number.isFinite(v) || v <= 0)) {
      throw new RangeError('Invalid limits.maxAge: expected null or positive number');
    }
    maxAge = v;
  }
  return { maxNotes, maxAge };
}

function validateState(state) {
  if (!isPlainObject(state) || state.v !== 1) {
    throw new TypeError('Invalid knowledge state: expected plain object with v: 1');
  }
  if (!Number.isSafeInteger(state.nextId) || state.nextId < 1) {
    throw new TypeError('Invalid knowledge state: bad nextId');
  }
  if (!Number.isSafeInteger(state.seq) || state.seq < 0) {
    throw new TypeError('Invalid knowledge state: bad seq');
  }
  if (!isPlainObject(state.claims) || !isPlainObject(state.notes) || !Array.isArray(state.pending)) {
    throw new TypeError('Invalid knowledge state: missing claims, notes, or pending');
  }
  state.limits = validateLimits(state.limits);
  return state;
}

function effectiveTags(claim, note) {
  // Fail-closed #1: a misheard note NEVER falls back to claim.tags.
  if (note.perceived !== undefined) {
    return note.tags ?? [];
  }
  return note.tags ?? claim.tags ?? [];
}

function effectiveMeta(claim, note) {
  // Fail-closed #2: a misheard note NEVER falls back to claim.meta.
  if (note.perceived !== undefined) {
    return note.meta !== undefined ? cloneJson(note.meta) : undefined;
  }
  if (note.meta !== undefined) return cloneJson(note.meta);
  if (claim.meta !== undefined) return cloneJson(claim.meta);
  return undefined;
}

function snapshotClaimForHook(claim) {
  const out = {
    id: claim.id,
    by: claim.by,
    at: claim.at,
    text: claim.text,
    tags: claim.tags ? [...claim.tags] : [],
    derivedFrom: claim.derivedFrom ?? null,
    ref: claim.ref ?? null,
  };
  if (claim.meta !== undefined) out.meta = cloneJson(claim.meta);
  return out;
}

function snapshotNoteForHook(note) {
  const out = {
    at: note.at,
    from: note.from ?? null,
    origin: note.origin ?? null,
    via: note.via ?? null,
    stance: note.stance,
    read: Boolean(note.read),
    pinned: Boolean(note.pinned),
  };
  if (note.perceived !== undefined) out.perceived = note.perceived;
  if (note.tags !== undefined) out.tags = [...note.tags];
  if (note.meta !== undefined) out.meta = cloneJson(note.meta);
  if (note.with !== undefined) out.with = [...note.with];
  return out;
}

function ensureActorBucket(state, actor) {
  if (!Object.hasOwn(state.notes, actor)) {
    state.notes[actor] = {};
  }
  return state.notes[actor];
}

function enforceMaxNotes(state, actor) {
  const maxNotes = state.limits.maxNotes;
  if (maxNotes === null || !Object.hasOwn(state.notes, actor)) return false;
  const bucket = state.notes[actor];
  const keys = Object.keys(bucket);
  if (keys.length <= maxNotes) return false;

  const evictable = [];
  for (const key of keys) {
    const note = bucket[key];
    if (!note.pinned) evictable.push({ key, id: Number(key), note });
  }
  if (evictable.length === 0) return false;

  evictable.sort((a, b) =>
    Number(Boolean(b.note.read)) - Number(Boolean(a.note.read)) ||
    a.note.at - b.note.at ||
    a.id - b.id,
  );

  let evicted = false;
  let remaining = keys.length;
  for (const item of evictable) {
    if (remaining <= maxNotes) break;
    delete bucket[item.key];
    remaining--;
    evicted = true;
  }
  return evicted;
}

function expireOldNotes(state, now, onlyActor = null) {
  const maxAge = state.limits.maxAge;
  if (maxAge === null) return false;
  let removed = false;
  const actors = onlyActor !== null
    ? (Object.hasOwn(state.notes, onlyActor) ? [onlyActor] : [])
    : Object.keys(state.notes);

  for (const actor of actors) {
    const bucket = state.notes[actor];
    const keys = Object.keys(bucket);
    for (const key of keys) {
      const note = bucket[key];
      if (!note.pinned && now - note.at >= maxAge) {
        delete bucket[key];
        removed = true;
      }
    }
    if (Object.keys(bucket).length === 0) {
      delete state.notes[actor];
    }
  }
  return removed;
}

function gcClaims(state) {
  const live = new Set();
  for (const actor of Object.keys(state.notes)) {
    for (const key of Object.keys(state.notes[actor])) {
      live.add(key);
    }
  }
  for (const entry of state.pending) {
    live.add(String(entry.id));
  }

  const queue = [...live];
  while (queue.length > 0) {
    const key = queue.pop();
    const claim = Object.hasOwn(state.claims, key) ? state.claims[key] : null;
    if (!claim) continue;
    if (claim.derivedFrom !== undefined) {
      const parentKey = String(claim.derivedFrom);
      if (!live.has(parentKey)) {
        live.add(parentKey);
        queue.push(parentKey);
      }
    }
    if (claim.ref !== undefined) {
      const refKey = String(claim.ref);
      if (!live.has(refKey)) {
        live.add(refKey);
        queue.push(refKey);
      }
    }
  }

  for (const key of Object.keys(state.claims)) {
    if (!live.has(key)) delete state.claims[key];
  }
}

function resolveWithForActor(actor, explicitWith, revealAudience, allPresent) {
  if (explicitWith !== undefined) {
    return explicitWith === null ? undefined : explicitWith.filter(a => a !== actor);
  }
  if (revealAudience === true && Array.isArray(allPresent)) {
    return allPresent.filter(a => a !== actor);
  }
  return undefined;
}

function resolveIncomingNote(claim, actor, defaults, hook) {
  let stance = defaults.stance ?? 'heard';
  let origin = defaults.origin ?? null;
  let perceived = defaults.perceived;
  let tags = defaults.perceivedTags;
  let meta = defaults.perceivedMeta;
  let pinned = Boolean(defaults.pinned);
  let withList = resolveWithForActor(actor, defaults.with, defaults.revealAudience, defaults.allPresent);

  if (typeof hook === 'function') {
    const res = hook({
      actor,
      claim: snapshotClaimForHook(claim),
      from: defaults.from,
      origin,
      via: defaults.via ?? null,
      at: defaults.at,
    });
    if (res !== undefined && res !== null) {
      if (!isPlainObject(res)) throw new TypeError('onReceive must return a plain object or void');
      assertNoForbiddenKeys(res, 'onReceive result');
      if (res.stance !== undefined) stance = validateStance(res.stance, 'onReceive.stance');
      if (res.origin !== undefined) origin = validateOptionalActor(res.origin, 'onReceive.origin');
      if (res.perceived !== undefined) perceived = validateOptionalText(res.perceived, 'onReceive.perceived');
      if (res.perceivedTags !== undefined) tags = validateTags(res.perceivedTags, 'onReceive.perceivedTags');
      else if (res.tags !== undefined) tags = validateTags(res.tags, 'onReceive.tags');
      if (res.perceivedMeta !== undefined) meta = validateMeta(res.perceivedMeta, 'onReceive.perceivedMeta');
      else if (res.meta !== undefined) meta = validateMeta(res.meta, 'onReceive.meta');
      if (res.pinned !== undefined) pinned = Boolean(res.pinned);
      if (Object.hasOwn(res, 'with')) {
        const w = validateOptionalWith(res.with, 'onReceive.with');
        withList = w === null ? undefined : w.filter(a => a !== actor);
      }
    }
  }

  const note = {
    at: defaults.at,
    from: defaults.from,
    stance,
  };
  if (origin !== null) note.origin = origin;
  if (defaults.via !== undefined) note.via = defaults.via;
  if (perceived !== undefined && perceived !== null) note.perceived = perceived;
  if (tags !== undefined) note.tags = [...tags];
  if (meta !== undefined && meta !== null) note.meta = cloneJson(meta);
  if (withList !== undefined) note.with = [...withList];
  if (pinned) note.pinned = true;
  return note;
}

function applyNotePatch(note, actor, patch, context) {
  if (!isPlainObject(patch)) throw new TypeError(`${context} patch must be a plain object`);
  assertNoForbiddenKeys(patch, context);

  // Validate everything before mutating
  const nextAt = patch.at !== undefined ? validateNumber(patch.at, `${context}.at`) : undefined;
  const hasFrom = Object.hasOwn(patch, 'from');
  const nextFrom = hasFrom ? validateOptionalActor(patch.from, `${context}.from`) : undefined;
  const hasOrigin = Object.hasOwn(patch, 'origin');
  const nextOrigin = hasOrigin ? validateOptionalActor(patch.origin, `${context}.origin`) : undefined;
  const hasVia = Object.hasOwn(patch, 'via');
  const nextVia = hasVia ? validateVia(patch.via) : undefined;
  const nextStance = patch.stance !== undefined ? validateStance(patch.stance, `${context}.stance`) : undefined;
  const hasPerceived = Object.hasOwn(patch, 'perceived');
  const nextPerceived = hasPerceived ? validateOptionalText(patch.perceived, `${context}.perceived`) : undefined;
  const hasTags = Object.hasOwn(patch, 'perceivedTags') || Object.hasOwn(patch, 'tags');
  const rawTags = Object.hasOwn(patch, 'perceivedTags') ? patch.perceivedTags : patch.tags;
  const nextTags = hasTags ? (rawTags === null ? null : validateTags(rawTags, `${context}.tags`)) : undefined;
  const hasMeta = Object.hasOwn(patch, 'perceivedMeta') || Object.hasOwn(patch, 'meta');
  const rawMeta = Object.hasOwn(patch, 'perceivedMeta') ? patch.perceivedMeta : patch.meta;
  const nextMeta = hasMeta ? validateMeta(rawMeta, `${context}.meta`) : undefined;
  const hasWith = Object.hasOwn(patch, 'with');
  const nextWith = hasWith ? validateOptionalWith(patch.with, `${context}.with`) : undefined;

  if (nextAt !== undefined) note.at = nextAt;
  if (hasFrom) note.from = nextFrom;
  if (hasOrigin) {
    if (nextOrigin === null) delete note.origin;
    else note.origin = nextOrigin;
  }
  if (hasVia) {
    if (nextVia === undefined) delete note.via;
    else note.via = nextVia;
  }
  if (nextStance !== undefined) note.stance = nextStance;
  if (patch.read !== undefined) {
    if (patch.read) note.read = true;
    else delete note.read;
  }
  if (patch.pinned !== undefined) {
    if (patch.pinned) note.pinned = true;
    else delete note.pinned;
  }
  if (hasPerceived) {
    if (nextPerceived === null) delete note.perceived;
    else note.perceived = nextPerceived;
  }
  if (hasTags) {
    if (nextTags === null) delete note.tags;
    else note.tags = nextTags;
  }
  if (hasMeta) {
    if (nextMeta === null) delete note.meta;
    else note.meta = nextMeta;
  }
  if (hasWith) {
    if (nextWith === null) delete note.with;
    else note.with = nextWith.filter(a => a !== actor);
  }
}

export function createKnowledge(options = {}) {
  if (!isPlainObject(options)) {
    throw new TypeError('createKnowledge options must be a plain object');
  }
  const defaultOnReceive = options.onReceive;
  if (defaultOnReceive !== undefined && typeof defaultOnReceive !== 'function') {
    throw new TypeError('options.onReceive must be a function');
  }
  const defaultOnRehear = options.onRehear;
  if (defaultOnRehear !== undefined && typeof defaultOnRehear !== 'function') {
    throw new TypeError('options.onRehear must be a function');
  }

  let state;
  if (options.state !== undefined) {
    state = validateState(options.state);
    if (options.limits !== undefined) {
      state.limits = validateLimits(options.limits, state.limits);
    }
  } else {
    state = {
      v: 1,
      nextId: 1,
      seq: 0,
      limits: validateLimits(options.limits),
      claims: {},
      notes: {},
      pending: [],
    };
  }

  function deliverNow(claim, recipients, defaults, receiveHook, rehearHook) {
    const delivered = [];
    const updated = [];
    const skipped = [];
    let evictedAny = false;
    const key = String(claim.id);

    for (const actor of recipients) {
      const bucket = ensureActorBucket(state, actor);
      if (Object.hasOwn(bucket, key)) {
        if (typeof rehearHook === 'function') {
          const patch = rehearHook({
            actor,
            claim: snapshotClaimForHook(claim),
            note: snapshotNoteForHook(bucket[key]),
            from: defaults.from,
            origin: defaults.origin ?? null,
            via: defaults.via ?? null,
            at: defaults.at,
          });
          if (patch !== undefined && patch !== null) {
            applyNotePatch(bucket[key], actor, patch, 'onRehear');
            updated.push(actor);
            continue;
          }
        }
        skipped.push(actor);
        continue;
      }
      bucket[key] = resolveIncomingNote(claim, actor, defaults, receiveHook);
      delivered.push(actor);
      if (enforceMaxNotes(state, actor)) evictedAny = true;
    }
    if (evictedAny) gcClaims(state);
    return { delivered, updated, skipped };
  }

  function record(input) {
    if (!isPlainObject(input)) throw new TypeError('record(input) expects a plain object');
    assertNoForbiddenKeys(input, 'record');

    const by = validateOptionalActor(input.by, 'by');
    const text = validateText(input.text, 'text');
    const recipients = normalizeRecipients(input.to);
    const tags = validateTags(input.tags, 'tags');
    const meta = validateMeta(input.meta, 'meta');
    const via = validateVia(input.via);
    const byStance = input.byStance !== undefined ? validateStance(input.byStance, 'byStance') : 'know';
    const stance = input.stance !== undefined ? validateStance(input.stance, 'stance') : 'heard';
    const perceived = input.perceived !== undefined ? validateOptionalText(input.perceived, 'perceived') : undefined;
    const perceivedTags = input.perceivedTags !== undefined ? validateTags(input.perceivedTags, 'perceivedTags') : undefined;
    const perceivedMeta = input.perceivedMeta !== undefined ? validateMeta(input.perceivedMeta, 'perceivedMeta') : undefined;
    const pinned = Boolean(input.pinned);
    const byPinned = input.byPinned !== undefined ? Boolean(input.byPinned) : pinned;
    const revealAudience = Boolean(input.revealAudience);
    const explicitWith = validateOptionalWith(input.with, 'with');
    const due = input.due !== undefined ? validateNumber(input.due, 'due') : undefined;
    const explicitAt = input.at !== undefined ? validateNumber(input.at, 'at') : undefined;

    if (due !== undefined) {
      if (input.onReceive !== undefined || input.onRehear !== undefined) {
        throw new TypeError('Hooks (onReceive/onRehear) cannot be persisted with due; pass them to createKnowledge() or deliver(now, opts)');
      }
    }

    const receiveHook = input.onReceive !== undefined ? input.onReceive : defaultOnReceive;
    if (receiveHook !== undefined && typeof receiveHook !== 'function') {
      throw new TypeError('onReceive must be a function');
    }
    const rehearHook = input.onRehear !== undefined ? input.onRehear : defaultOnRehear;
    if (rehearHook !== undefined && typeof rehearHook !== 'function') {
      throw new TypeError('onRehear must be a function');
    }

    let derivedFrom;
    if (input.derivedFrom !== undefined && input.derivedFrom !== null) {
      if (!Number.isSafeInteger(input.derivedFrom) || !Object.hasOwn(state.claims, String(input.derivedFrom))) {
        throw new RangeError(`Unknown derivedFrom claim: ${input.derivedFrom}`);
      }
      derivedFrom = input.derivedFrom;
    }

    let ref;
    if (input.ref !== undefined && input.ref !== null) {
      if (!Number.isSafeInteger(input.ref) || !Object.hasOwn(state.claims, String(input.ref))) {
        throw new RangeError(`Unknown ref claim: ${input.ref}`);
      }
      ref = input.ref;
    }

    // Fail-closed #3 (P0-1): origin lives per-note; derivedFrom relays default to null unless explicitly passed.
    let noteOrigin;
    if (input.origin !== undefined) {
      noteOrigin = validateOptionalActor(input.origin, 'origin');
    } else if (derivedFrom !== undefined) {
      noteOrigin = null;
    } else {
      noteOrigin = by;
    }

    const otherRecipients = by !== null ? recipients.filter(a => a !== by) : recipients;
    const allPresent = by !== null ? [by, ...otherRecipients] : [...otherRecipients];
    const hasHook = due === undefined && otherRecipients.length > 0 &&
      (typeof receiveHook === 'function' || typeof rehearHook === 'function');

    // Commit atomically after full validation; roll back in-place if a hook throws or returns invalid data.
    return runAtomic(state, hasHook, () => {
      const id = state.nextId++;
      state.seq++;
      const at = explicitAt !== undefined ? explicitAt : state.seq;

      const claim = { id, by, at, text };
      if (tags !== undefined && tags.length > 0) claim.tags = tags;
      if (derivedFrom !== undefined) claim.derivedFrom = derivedFrom;
      if (ref !== undefined) claim.ref = ref;
      if (meta !== undefined && meta !== null) claim.meta = meta;
      state.claims[String(id)] = claim;

      let evictedAny = false;
      if (by !== null) {
        const bucket = ensureActorBucket(state, by);
        const selfNote = { at, from: by, stance: byStance };
        if (noteOrigin !== null) selfNote.origin = noteOrigin;
        if (via !== undefined) selfNote.via = via;
        if (byPinned) selfNote.pinned = true;
        const selfWith = resolveWithForActor(by, explicitWith, revealAudience && due === undefined, allPresent);
        if (selfWith !== undefined) selfNote.with = selfWith;
        bucket[String(id)] = selfNote;
        if (enforceMaxNotes(state, by)) evictedAny = true;
      }

      if (otherRecipients.length > 0) {
        if (due !== undefined) {
          const entry = {
            seq: ++state.seq,
            id,
            to: otherRecipients,
            from: by,
            due,
          };
          if (noteOrigin !== null) entry.origin = noteOrigin;
          if (via !== undefined) entry.via = via;
          if (input.stance !== undefined) entry.stance = stance;
          if (pinned) entry.pinned = true;
          if (perceived !== undefined && perceived !== null) entry.perceived = perceived;
          if (perceivedTags !== undefined) entry.perceivedTags = perceivedTags;
          if (perceivedMeta !== undefined && perceivedMeta !== null) entry.perceivedMeta = perceivedMeta;
          if (revealAudience) entry.revealAudience = true;
          if (explicitWith !== undefined && explicitWith !== null) entry.with = explicitWith;
          state.pending.push(entry);
        } else {
          deliverNow(
            claim,
            otherRecipients,
            {
              at,
              from: by,
              origin: noteOrigin,
              via,
              stance,
              pinned,
              perceived,
              perceivedTags,
              perceivedMeta,
              revealAudience,
              with: explicitWith,
              allPresent,
            },
            receiveHook,
            rehearHook,
          );
        }
      }

      if (evictedAny) gcClaims(state);
      return id;
    });
  }

  function share(claimId, to, opts = {}) {
    if (!Number.isSafeInteger(claimId) || !Object.hasOwn(state.claims, String(claimId))) {
      throw new RangeError(`Unknown claimId: ${claimId}`);
    }
    if (!isPlainObject(opts)) throw new TypeError('share opts must be a plain object');
    assertNoForbiddenKeys(opts, 'share');

    const recipients = normalizeRecipients(to);
    const from = validateOptionalActor(opts.from, 'from');
    const via = validateVia(opts.via);
    const stance = opts.stance !== undefined ? validateStance(opts.stance, 'stance') : 'heard';
    const pinned = Boolean(opts.pinned);
    const perceived = opts.perceived !== undefined ? validateOptionalText(opts.perceived, 'perceived') : undefined;
    const rawTags = opts.perceivedTags !== undefined ? opts.perceivedTags : opts.tags;
    const perceivedTags = rawTags !== undefined ? validateTags(rawTags, 'perceivedTags') : undefined;
    const rawMeta = opts.perceivedMeta !== undefined ? opts.perceivedMeta : opts.meta;
    const perceivedMeta = rawMeta !== undefined ? validateMeta(rawMeta, 'perceivedMeta') : undefined;
    const revealAudience = Boolean(opts.revealAudience);
    const explicitWith = validateOptionalWith(opts.with, 'with');
    const due = opts.due !== undefined ? validateNumber(opts.due, 'due') : undefined;
    const explicitAt = opts.at !== undefined ? validateNumber(opts.at, 'at') : undefined;

    if (due !== undefined) {
      if (opts.onReceive !== undefined || opts.onRehear !== undefined) {
        throw new TypeError('Hooks (onReceive/onRehear) cannot be persisted with due; pass them to createKnowledge() or deliver(now, opts)');
      }
      if (explicitAt !== undefined) {
        throw new TypeError('Cannot combine "at" with "due" in share(); delivery occurs at "due"');
      }
    }

    const receiveHook = opts.onReceive !== undefined ? opts.onReceive : defaultOnReceive;
    if (receiveHook !== undefined && typeof receiveHook !== 'function') {
      throw new TypeError('onReceive must be a function');
    }
    const rehearHook = opts.onRehear !== undefined ? opts.onRehear : defaultOnRehear;
    if (rehearHook !== undefined && typeof rehearHook !== 'function') {
      throw new TypeError('onRehear must be a function');
    }

    const claim = state.claims[String(claimId)];

    // P0-1 fail-closed: first-hand share (from === claim.by && no derivedFrom) defaults to claim.by;
    // any second-hand relay (from !== claim.by or derivedFrom present) defaults to null unless explicitly passed!
    let noteOrigin;
    if (opts.origin !== undefined) {
      noteOrigin = validateOptionalActor(opts.origin, 'origin');
    } else if (from !== null && from === claim.by && claim.derivedFrom === undefined) {
      noteOrigin = claim.by;
    } else {
      noteOrigin = null;
    }

    if (recipients.length === 0) {
      return { delivered: [], updated: [], skipped: [], scheduled: due !== undefined, pendingSeq: null };
    }

    if (due !== undefined) {
      const seq = ++state.seq;
      const entry = {
        seq,
        id: claimId,
        to: recipients,
        from,
        due,
      };
      if (noteOrigin !== null) entry.origin = noteOrigin;
      if (via !== undefined) entry.via = via;
      if (opts.stance !== undefined) entry.stance = stance;
      if (pinned) entry.pinned = true;
      if (perceived !== undefined && perceived !== null) entry.perceived = perceived;
      if (perceivedTags !== undefined) entry.perceivedTags = perceivedTags;
      if (perceivedMeta !== undefined && perceivedMeta !== null) entry.perceivedMeta = perceivedMeta;
      if (revealAudience) entry.revealAudience = true;
      if (explicitWith !== undefined && explicitWith !== null) entry.with = explicitWith;
      state.pending.push(entry);
      return { delivered: [], updated: [], skipped: [], scheduled: true, pendingSeq: seq };
    }

    const hasHook = typeof receiveHook === 'function' || typeof rehearHook === 'function';
    return runAtomic(state, hasHook, () => {
      const at = explicitAt !== undefined ? explicitAt : ++state.seq;
      const allPresent = from !== null ? [from, ...recipients.filter(a => a !== from)] : [...recipients];
      const { delivered, updated, skipped } = deliverNow(
        claim,
        recipients,
        {
          at,
          from,
          origin: noteOrigin,
          via,
          stance,
          pinned,
          perceived,
          perceivedTags,
          perceivedMeta,
          revealAudience,
          with: explicitWith,
          allPresent,
        },
        receiveHook,
        rehearHook,
      );
      return { delivered, updated, skipped, scheduled: false, pendingSeq: null };
    });
  }

  function deliver(now, opts = {}) {
    validateNumber(now, 'now');
    if (!isPlainObject(opts)) throw new TypeError('deliver opts must be a plain object');
    const receiveHook = opts.onReceive !== undefined ? opts.onReceive : defaultOnReceive;
    if (receiveHook !== undefined && typeof receiveHook !== 'function') {
      throw new TypeError('onReceive must be a function');
    }
    const rehearHook = opts.onRehear !== undefined ? opts.onRehear : defaultOnRehear;
    if (rehearHook !== undefined && typeof rehearHook !== 'function') {
      throw new TypeError('onRehear must be a function');
    }

    const ready = [];
    const remaining = [];
    for (const entry of state.pending) {
      if (entry.due <= now) ready.push(entry);
      else remaining.push(entry);
    }

    const hasHook = ready.length > 0 &&
      (typeof receiveHook === 'function' || typeof rehearHook === 'function');

    return runAtomic(state, hasHook, () => {
      state.pending = remaining;
      ready.sort((a, b) => a.due - b.due || a.id - b.id || a.seq - b.seq);

      const events = [];
      let needsGc = false;

      for (const entry of ready) {
        const key = String(entry.id);
        if (!Object.hasOwn(state.claims, key)) continue;
        const claim = state.claims[key];
        const allPresent = entry.from !== null && entry.from !== undefined
          ? [entry.from, ...entry.to.filter(a => a !== entry.from)]
          : [...entry.to];
        const defaults = {
          at: entry.due,
          from: entry.from ?? null,
          origin: entry.origin ?? null,
          via: entry.via,
          stance: entry.stance ?? 'heard',
          pinned: Boolean(entry.pinned),
          perceived: entry.perceived,
          perceivedTags: entry.perceivedTags,
          perceivedMeta: entry.perceivedMeta,
          revealAudience: Boolean(entry.revealAudience),
          with: entry.with,
          allPresent,
        };

        for (const actor of entry.to) {
          if (expireOldNotes(state, entry.due, actor)) needsGc = true;
          const bucket = ensureActorBucket(state, actor);
          if (Object.hasOwn(bucket, key)) {
            if (typeof rehearHook === 'function') {
              const patch = rehearHook({
                actor,
                claim: snapshotClaimForHook(claim),
                note: snapshotNoteForHook(bucket[key]),
                from: defaults.from,
                origin: defaults.origin,
                via: defaults.via ?? null,
                at: entry.due,
              });
              if (patch !== undefined && patch !== null) {
                applyNotePatch(bucket[key], actor, patch, 'onRehear');
                events.push({
                  actor,
                  claimId: entry.id,
                  from: defaults.from,
                  via: defaults.via ?? null,
                  at: entry.due,
                  reheard: true,
                });
              }
            }
            continue;
          }
          bucket[key] = resolveIncomingNote(claim, actor, defaults, receiveHook);
          events.push({
            actor,
            claimId: entry.id,
            from: defaults.from,
            via: defaults.via ?? null,
            at: entry.due,
            reheard: false,
          });
          if (enforceMaxNotes(state, actor)) needsGc = true;
        }
      }

      if (expireOldNotes(state, now)) needsGc = true;
      if (needsGc) gcClaims(state);
      return events;
    });
  }

  function cancelPending(filter = {}) {
    if (filter === undefined || filter === null) filter = {};
    if (!isPlainObject(filter)) throw new TypeError('cancelPending filter must be a plain object');

    const hasSeq = filter.seq !== undefined;
    const seq = hasSeq ? validateNumber(filter.seq, 'filter.seq') : null;
    const hasClaimId = filter.claimId !== undefined;
    const claimId = hasClaimId ? validateNumber(filter.claimId, 'filter.claimId') : null;
    const hasTo = filter.to !== undefined;
    const toActor = hasTo ? validateActor(filter.to, 'filter.to') : null;
    const hasVia = filter.via !== undefined;
    const via = hasVia ? validateVia(filter.via) : undefined;
    const hasFrom = Object.hasOwn(filter, 'from');
    const fromActor = hasFrom ? validateOptionalActor(filter.from, 'filter.from') : undefined;

    let count = 0;
    const kept = [];
    for (const entry of state.pending) {
      const matches =
        (!hasSeq || entry.seq === seq) &&
        (!hasClaimId || entry.id === claimId) &&
        (!hasVia || entry.via === via) &&
        (!hasFrom || (entry.from ?? null) === fromActor);

      if (!matches) {
        kept.push(entry);
        continue;
      }

      if (hasTo) {
        if (!entry.to.includes(toActor)) {
          kept.push(entry);
          continue;
        }
        entry.to = entry.to.filter(a => a !== toActor);
        count++;
        if (entry.to.length > 0) kept.push(entry);
      } else {
        count++;
      }
    }

    if (count > 0) {
      state.pending = kept;
      gcClaims(state);
    }
    return count;
  }

  function updateNote(actor, claimId, patch) {
    validateActor(actor, 'actor');
    if (!isPlainObject(patch)) throw new TypeError('updateNote patch must be a plain object');
    assertNoForbiddenKeys(patch, 'updateNote');

    if (!Number.isSafeInteger(claimId)) return false;
    if (!Object.hasOwn(state.notes, actor)) return false;
    const bucket = state.notes[actor];
    const key = String(claimId);
    if (!Object.hasOwn(bucket, key)) return false;

    applyNotePatch(bucket[key], actor, patch, 'updateNote');
    return true;
  }

  function forget(actor, claimId) {
    validateActor(actor, 'actor');
    if (claimId !== undefined) {
      if (!Number.isSafeInteger(claimId)) return 0;
      if (!Object.hasOwn(state.notes, actor)) return 0;
      const bucket = state.notes[actor];
      const key = String(claimId);
      if (!Object.hasOwn(bucket, key)) return 0;
      delete bucket[key];
      if (Object.keys(bucket).length === 0) delete state.notes[actor];
      gcClaims(state);
      return 1;
    }

    let removed = 0;
    if (Object.hasOwn(state.notes, actor)) {
      removed = Object.keys(state.notes[actor]).length;
      delete state.notes[actor];
    }

    let pendingChanged = false;
    const kept = [];
    for (const entry of state.pending) {
      if (entry.to.includes(actor)) {
        entry.to = entry.to.filter(a => a !== actor);
        pendingChanged = true;
      }
      if (entry.to.length > 0) kept.push(entry);
    }
    if (pendingChanged) state.pending = kept;
    if (removed > 0 || pendingChanged) gcClaims(state);
    return removed;
  }

  function knownBy(actor, query = {}) {
    validateActor(actor, 'actor');
    if (query === undefined || query === null) query = {};
    if (!isPlainObject(query)) throw new TypeError('knownBy query must be a plain object');

    const sort = query.sort ?? 'recent';
    if (sort !== 'recent' && sort !== 'unread-first') {
      throw new RangeError(`Unsupported sort "${String(sort)}": expected "recent" or "unread-first"`);
    }

    const tagSet = query.tags !== undefined ? new Set(validateTags(query.tags, 'query.tags')) : null;
    const allTagList = query.allTags !== undefined ? validateTags(query.allTags, 'query.allTags') : null;
    const stanceSet = query.stances !== undefined
      ? new Set((Array.isArray(query.stances) ? query.stances : [query.stances]).map(s => validateStance(s, 'query.stances')))
      : null;
    const excludeSet = query.excludeStances !== undefined
      ? new Set((Array.isArray(query.excludeStances) ? query.excludeStances : [query.excludeStances]).map(s => validateStance(s, 'query.excludeStances')))
      : null;
    const unreadOnly = Boolean(query.unreadOnly);
    const limit = query.limit;
    if (limit !== undefined && (!Number.isSafeInteger(limit) || limit < 0)) {
      throw new RangeError('Invalid query.limit: expected a non-negative integer');
    }
    if (limit === 0 || !Object.hasOwn(state.notes, actor)) return [];

    // AI-facing boundary: ONLY reads state.notes[actor]. Never scans state.claims, state.pending, or other actors.
    const bucket = state.notes[actor];
    const items = [];

    for (const key of Object.keys(bucket)) {
      const note = bucket[key];
      if (!Object.hasOwn(state.claims, key)) continue;
      const claim = state.claims[key];

      if (unreadOnly && note.read) continue;
      if (stanceSet && !stanceSet.has(note.stance)) continue;
      if (excludeSet && excludeSet.has(note.stance)) continue;

      const tags = effectiveTags(claim, note);
      if (tagSet && !tags.some(t => tagSet.has(t))) continue;
      if (allTagList && allTagList.length > 0) {
        const effSet = new Set(tags);
        if (!allTagList.every(t => effSet.has(t))) continue;
      }

      const refKnown = claim.ref !== undefined && Object.hasOwn(bucket, String(claim.ref)) && Object.hasOwn(state.claims, String(claim.ref));

      const projected = {
        id: claim.id,
        text: note.perceived !== undefined ? note.perceived : claim.text,
        from: note.from ?? null,
        origin: note.origin ?? null,
        via: note.via ?? null,
        at: note.at,
        stance: note.stance,
        tags: [...tags],
        read: Boolean(note.read),
        pinned: Boolean(note.pinned),
        ref: refKnown ? claim.ref : null,
      };
      const meta = effectiveMeta(claim, note);
      if (meta !== undefined) projected.meta = meta;
      if (note.with !== undefined) projected.with = [...note.with];
      items.push(projected);
    }

    if (sort === 'unread-first') {
      items.sort((a, b) => Number(a.read) - Number(b.read) || b.at - a.at || b.id - a.id);
    } else {
      items.sort((a, b) => b.at - a.at || b.id - a.id);
    }

    return limit !== undefined ? items.slice(0, limit) : items;
  }

  function whoKnows(claimId, filter = {}) {
    if (!Number.isSafeInteger(claimId)) return [];
    if (filter === undefined || filter === null) filter = {};
    if (!isPlainObject(filter)) throw new TypeError('whoKnows filter must be a plain object');

    const key = String(claimId);
    if (!Object.hasOwn(state.claims, key)) return [];

    const stanceFilter = filter.stance !== undefined ? validateStance(filter.stance, 'filter.stance') : null;
    const out = [];
    for (const actor of Object.keys(state.notes)) {
      const bucket = state.notes[actor];
      if (!Object.hasOwn(bucket, key)) continue;
      const note = bucket[key];
      if (stanceFilter !== null && note.stance !== stanceFilter) continue;
      out.push({
        actor,
        from: note.from ?? null,
        origin: note.origin ?? null,
        via: note.via ?? null,
        at: note.at,
        stance: note.stance,
        read: Boolean(note.read),
        pinned: Boolean(note.pinned),
      });
    }
    out.sort((a, b) => a.at - b.at || (a.actor < b.actor ? -1 : a.actor > b.actor ? 1 : 0));
    return out;
  }

  function trace(claimId) {
    if (!Number.isSafeInteger(claimId)) return [];
    const chain = [];
    const visited = new Set();
    let current = claimId;

    while (current !== undefined && current !== null && !visited.has(current)) {
      const key = String(current);
      if (!Object.hasOwn(state.claims, key)) break;
      visited.add(current);
      const claim = state.claims[key];
      chain.push({
        id: claim.id,
        by: claim.by,
        derivedFrom: claim.derivedFrom ?? null,
        ref: claim.ref ?? null,
        at: claim.at,
        text: claim.text,
        tags: claim.tags ? [...claim.tags] : [],
      });
      current = claim.derivedFrom;
    }

    chain.reverse();
    return chain;
  }

  return {
    get state() {
      return state;
    },
    record,
    share,
    deliver,
    cancelPending,
    updateNote,
    forget,
    knownBy,
    whoKnows,
    trace,
  };
}
