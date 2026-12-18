// Model-proposes, code-validates operations bridge for official/rpg-sheet-kit.
// Provides:
// 1) applySheetOps / sheet.applyOps(ops, options): deterministic validation & batched apply
// 2) buildSheetToolSchema(sheet, options): Hearthroom card.json / sdk.message tool schema
// 3) parseSheetOpsBlock(text, tag?): text-block fallback for models without forced tool calls
//
// Aligned 1:1 with official/chat-state-sync (B1) `createRpgSheetAdapter` op names.
// Boundary: this module validates and applies proposed ops to a sheet instance;
// cross-rewind/fork/regenerate state synchronization belongs to official/chat-state-sync.

const UNSAFE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const TOOL_NAME_RE = /^[A-Za-z][A-Za-z0-9_]{0,63}$/;
const RESERVED_TOOL_NAMES = new Set([
  'submit_reply',
  'write_draft',
  'finish_preparation',
  'record_format_notes',
]);
const MAX_SCHEMA_BYTES = 32768;

// Canonical op names aligned with official/chat-state-sync `createRpgSheetAdapter`.
export const SHEET_OPS = Object.freeze([
  'item.add',
  'item.remove',
  'item.consume',
  'item.setQty',
  'item.equip',
  'item.unequip',
  'stat.adjust',
  'stat.set',
  'relation.adjust',
  'relation.set',
  'quest.add',
  'quest.advance',
  'quest.complete',
  'quest.fail',
  'quest.tick',
  'timeline.advance',
]);

const VALID_OPS = new Set(SHEET_OPS);
const OP_ALIASES = Object.freeze({
  'quest.advanceStep': 'quest.advance',
});

function cleanId(raw) {
  if (typeof raw !== 'string') return '';
  const id = raw.trim();
  if (!id || UNSAFE_KEYS.has(id)) return '';
  return id;
}

function normalizeOpName(raw) {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed || UNSAFE_KEYS.has(trimmed)) return '';
  return Object.prototype.hasOwnProperty.call(OP_ALIASES, trimmed) ? OP_ALIASES[trimmed] : trimmed;
}

function clampDelta(delta, cap) {
  if (typeof cap === 'number' && Number.isFinite(cap) && cap > 0) {
    return Math.max(-cap, Math.min(cap, delta));
  }
  return delta;
}

function utf8ByteLength(str) {
  return new TextEncoder().encode(str).length;
}

function truncateUtf8(str, maxBytes) {
  if (utf8ByteLength(str) <= maxBytes) return str;
  const chars = Array.from(str);
  let out = '';
  for (const ch of chars) {
    if (utf8ByteLength(out + ch + '…') > maxBytes) break;
    out += ch;
  }
  return out + '…';
}

/**
 * Internal runner executed inside sheet's batched notification scope.
 */
export function runSheetOps(sheet, ops, options = {}) {
  const opts = options && typeof options === 'object' ? options : {};
  const maxOps = Number.isInteger(opts.maxOps) && opts.maxOps > 0 ? opts.maxOps : 32;
  const maxStatDelta = opts.maxStatDelta;
  const maxRelationDelta = opts.maxRelationDelta;
  const allowNewStats = opts.allowNewStats === true;
  const allowedOps = Array.isArray(opts.allowedOps)
    ? new Set(opts.allowedOps.map(normalizeOpName).filter((o) => VALID_OPS.has(o)))
    : VALID_OPS;

  const applied = [];
  const rejected = [];

  if (!Array.isArray(ops)) {
    return {
      ok: false,
      applied,
      rejected: [{ index: -1, op: '', reason: 'invalid_ops' }],
      publicSummary: sheet.getPublicSummary(),
    };
  }

  for (let i = 0; i < ops.length; i++) {
    const entry = ops[i];
    const rawOp = typeof entry?.op === 'string' ? entry.op.trim() : '';
    const opName = normalizeOpName(rawOp);
    if (i >= maxOps) {
      rejected.push({ index: i, op: opName || rawOp, reason: 'too_many_ops' });
      continue;
    }
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      rejected.push({ index: i, op: '', reason: 'invalid_entry' });
      continue;
    }
    if (!VALID_OPS.has(opName)) {
      rejected.push({ index: i, op: rawOp, reason: 'unknown_op' });
      continue;
    }
    if (!allowedOps.has(opName)) {
      rejected.push({ index: i, op: opName, reason: 'op_not_allowed' });
      continue;
    }

    switch (opName) {
      case 'item.add': {
        const spec = entry.item && typeof entry.item === 'object' && !Array.isArray(entry.item) ? entry.item : entry;
        const r = sheet.inventory.add(spec);
        if (r.ok) applied.push({ index: i, op: opName, detail: { id: r.item.id, name: r.item.name, qty: r.item.qty } });
        else rejected.push({ index: i, op: opName, reason: r.reason });
        break;
      }
      case 'item.remove': {
        const qty = entry.qty === undefined ? 1 : entry.qty;
        const r = sheet.inventory.remove(entry.id, qty);
        if (r.ok) applied.push({ index: i, op: opName, detail: { id: r.id, remaining: r.remaining } });
        else rejected.push({ index: i, op: opName, reason: r.reason });
        break;
      }
      case 'item.consume': {
        const qty = entry.qty === undefined ? 1 : entry.qty;
        const r = sheet.inventory.consume(entry.id, qty);
        if (r.ok) applied.push({ index: i, op: opName, detail: { id: r.item.id, remaining: r.remaining } });
        else rejected.push({ index: i, op: opName, reason: r.reason });
        break;
      }
      case 'item.setQty': {
        const r = sheet.inventory.setQty(entry.id, entry.qty);
        if (r.ok) applied.push({ index: i, op: opName, detail: { id: r.id, qty: r.qty } });
        else rejected.push({ index: i, op: opName, reason: r.reason });
        break;
      }
      case 'item.equip': {
        const r = sheet.inventory.equip(entry.id, entry.slot);
        if (r.ok) applied.push({ index: i, op: opName, detail: { slot: r.slot, equippedId: r.equippedId, previousId: r.previousId } });
        else rejected.push({ index: i, op: opName, reason: r.reason });
        break;
      }
      case 'item.unequip': {
        const target = entry.slotOrId ?? entry.slot ?? entry.id;
        const r = sheet.inventory.unequip(target);
        if (r.ok) applied.push({ index: i, op: opName, detail: { slot: r.slot, previousId: r.previousId } });
        else rejected.push({ index: i, op: opName, reason: r.reason });
        break;
      }
      case 'stat.adjust': {
        const id = cleanId(entry.id);
        if (!id) { rejected.push({ index: i, op: opName, reason: 'invalid_id' }); break; }
        if (typeof entry.delta !== 'number' || !Number.isFinite(entry.delta)) {
          rejected.push({ index: i, op: opName, reason: 'invalid_value' });
          break;
        }
        const exists = sheet.getStats().some((s) => s.id === id);
        if (!exists) { rejected.push({ index: i, op: opName, reason: 'unknown_stat' }); break; }
        const delta = clampDelta(entry.delta, maxStatDelta);
        const r = sheet.adjustStat(id, delta);
        if (r.ok) applied.push({ index: i, op: opName, detail: { id, previous: r.previous, current: r.current } });
        else rejected.push({ index: i, op: opName, reason: r.reason });
        break;
      }
      case 'stat.set': {
        const id = cleanId(entry.id);
        if (!id) { rejected.push({ index: i, op: opName, reason: 'invalid_id' }); break; }
        if (typeof entry.value !== 'number' || !Number.isFinite(entry.value)) {
          rejected.push({ index: i, op: opName, reason: 'invalid_value' });
          break;
        }
        const existing = sheet.getStats().find((s) => s.id === id);
        if (!existing && !allowNewStats) { rejected.push({ index: i, op: opName, reason: 'unknown_stat' }); break; }
        const nextValue = existing
          ? existing.value + clampDelta(entry.value - existing.value, maxStatDelta)
          : entry.value;
        const r = sheet.setStat(id, nextValue);
        if (r.ok) applied.push({ index: i, op: opName, detail: { id, previous: r.previous, current: r.current } });
        else rejected.push({ index: i, op: opName, reason: r.reason });
        break;
      }
      case 'relation.adjust':
      case 'relation.set': {
        const charId = cleanId(entry.characterId);
        const axisId = cleanId(entry.axisId);
        if (!charId || !axisId) { rejected.push({ index: i, op: opName, reason: 'invalid_id' }); break; }
        const rawNum = opName === 'relation.adjust' ? entry.delta : entry.value;
        if (typeof rawNum !== 'number' || !Number.isFinite(rawNum)) {
          rejected.push({ index: i, op: opName, reason: 'invalid_value' });
          break;
        }
        const pubBefore = sheet.relations.getPublicView(charId);
        if (!pubBefore) { rejected.push({ index: i, op: opName, reason: 'unknown_character' }); break; }
        const axisBefore = pubBefore.axes.find((a) => a.axisId === axisId);
        if (!axisBefore) { rejected.push({ index: i, op: opName, reason: 'unknown_axis' }); break; }

        let r;
        if (opName === 'relation.adjust') {
          const delta = clampDelta(rawNum, maxRelationDelta);
          r = sheet.relations.adjust(charId, axisId, delta);
        } else {
          const curExact = sheet.relations.getExactValue(charId, axisId);
          const nextVal = typeof curExact === 'number'
            ? curExact + clampDelta(rawNum - curExact, maxRelationDelta)
            : rawNum;
          r = sheet.relations.setValue(charId, axisId, nextVal);
        }
        if (!r.ok) { rejected.push({ index: i, op: opName, reason: r.reason }); break; }
        const pubAfter = sheet.relations.getPublicView(charId);
        const axisAfter = pubAfter.axes.find((a) => a.axisId === axisId);
        // Derive crossedBand from public views for fuzzy/band axes so exact hidden boundaries never leak.
        const publicCrossedBand = axisAfter?.display === 'exact'
          ? r.crossedBand
          : axisBefore.bandLabel !== axisAfter.bandLabel;
        const detail = axisAfter?.display === 'exact'
          ? { characterId: charId, axisId, previous: r.previous, current: r.current, crossedBand: publicCrossedBand, axis: axisAfter }
          : { characterId: charId, axisId, crossedBand: publicCrossedBand, axis: axisAfter };
        applied.push({ index: i, op: opName, detail });
        break;
      }
      case 'quest.add': {
        const spec = entry.quest && typeof entry.quest === 'object' && !Array.isArray(entry.quest) ? entry.quest : entry;
        const existingId = cleanId(spec?.id);
        if (existingId && sheet.quests.getQuest(existingId)) {
          rejected.push({ index: i, op: opName, reason: 'already_exists' });
          break;
        }
        const r = sheet.quests.addQuest(spec);
        if (r.ok) applied.push({ index: i, op: opName, detail: { id: r.quest.id, title: r.quest.title } });
        else rejected.push({ index: i, op: opName, reason: r.reason });
        break;
      }
      case 'quest.advance': {
        const r = sheet.quests.advanceStep(entry.questId ?? entry.id, entry.stepId);
        if (r.ok) {
          applied.push({
            index: i,
            op: opName,
            detail: { questId: r.quest.id, completedStepId: r.completedStepId, nextStepId: r.nextStepId, questCompleted: r.questCompleted },
          });
        } else {
          rejected.push({ index: i, op: opName, reason: r.reason });
        }
        break;
      }
      case 'quest.complete': {
        const r = sheet.quests.completeQuest(entry.questId ?? entry.id);
        if (r.ok) applied.push({ index: i, op: opName, detail: { questId: r.quest.id } });
        else rejected.push({ index: i, op: opName, reason: r.reason });
        break;
      }
      case 'quest.fail': {
        const r = sheet.quests.failQuest(entry.questId ?? entry.id);
        if (r.ok) applied.push({ index: i, op: opName, detail: { questId: r.quest.id } });
        else rejected.push({ index: i, op: opName, reason: r.reason });
        break;
      }
      case 'quest.tick': {
        const amount = entry.amount === undefined ? 1 : entry.amount;
        const qidRaw = entry.questId !== undefined ? entry.questId : entry.id;
        let targetId = undefined;
        if (qidRaw !== undefined && qidRaw !== null) {
          const qid = cleanId(qidRaw);
          if (!qid) { rejected.push({ index: i, op: opName, reason: 'invalid_id' }); break; }
          if (!sheet.quests.getQuest(qid)) { rejected.push({ index: i, op: opName, reason: 'not_found' }); break; }
          targetId = qid;
        }
        const r = sheet.quests.tickCountdown(amount, targetId);
        if (r.ok) applied.push({ index: i, op: opName, detail: { ticked: r.ticked, expiredIds: r.expiredIds, failedIds: r.failedIds } });
        else rejected.push({ index: i, op: opName, reason: r.reason });
        break;
      }
      case 'timeline.advance': {
        const delta = entry.delta !== undefined ? entry.delta : (entry.step !== undefined ? entry.step : 1);
        if (!sheet.quests.getTimeline()) { rejected.push({ index: i, op: opName, reason: 'no_timeline' }); break; }
        if (typeof delta !== 'number' || !Number.isInteger(delta)) {
          rejected.push({ index: i, op: opName, reason: 'invalid_value' });
          break;
        }
        const tl = sheet.quests.advanceTimeline(delta);
        applied.push({ index: i, op: opName, detail: { currentIndex: tl.currentIndex } });
        break;
      }
    }
  }

  return {
    ok: rejected.length === 0,
    applied,
    rejected,
    publicSummary: sheet.getPublicSummary(),
  };
}

/**
 * Validate and apply a list of AI-proposed sheet operations to `sheet`.
 * Prefer `sheet.applyOps(ops, options)` so changes fire a single batched `onChange`.
 */
export function applySheetOps(sheet, ops, options = {}) {
  if (!sheet || typeof sheet !== 'object') {
    throw new TypeError('applySheetOps needs a sheet');
  }
  if (typeof sheet.applyOps === 'function') {
    return sheet.applyOps(ops, options);
  }
  return runSheetOps(sheet, ops, options);
}

/**
 * Build a Hearthroom card tool declaration (`{ name, description, schema }`) from the
 * sheet's public IDs so the model proposes structured ops and the program validates them.
 * Never includes hidden numeric values from `band` or `fuzzy` relation axes.
 *
 * @param {ReturnType<import('./sheet.mjs').createRpgSheet>} sheet
 * @param {{ name?: string, maxOps?: number, allowedOps?: string[], description?: string }} [options]
 */
export function buildSheetToolSchema(sheet, options = {}) {
  if (!sheet || typeof sheet.getPublicSummary !== 'function') {
    throw new TypeError('buildSheetToolSchema needs a sheet');
  }
  const opts = options && typeof options === 'object' ? options : {};
  const name = opts.name ?? 'update_rpg_sheet';
  if (typeof name !== 'string' || !TOOL_NAME_RE.test(name)) {
    throw new TypeError('Tool name must match ^[A-Za-z][A-Za-z0-9_]{0,63}$');
  }
  if (RESERVED_TOOL_NAMES.has(name)) {
    throw new TypeError(`Tool name "${name}" is reserved by the platform`);
  }
  const maxOps = Number.isInteger(opts.maxOps) && opts.maxOps > 0 && opts.maxOps <= 64 ? opts.maxOps : 32;
  const opEnum = Array.isArray(opts.allowedOps) && opts.allowedOps.length > 0
    ? [...new Set(opts.allowedOps.map(normalizeOpName).filter((o) => VALID_OPS.has(o)))]
    : [...SHEET_OPS];
  if (opEnum.length === 0) throw new TypeError('allowedOps must include at least one valid op');

  const pub = sheet.getPublicSummary();
  const statIds = pub.stats.map((s) => s.id);
  const charIds = pub.relations.characters.map((c) => c.id);
  const axisIds = [...new Set(pub.relations.characters.flatMap((c) => c.axes.map((a) => a.axisId)))];
  const questIds = pub.quests.map((q) => q.id);

  const hints = [];
  if (statIds.length) hints.push(`stats: ${statIds.join(', ')}`);
  if (charIds.length) hints.push(`characters: ${charIds.join(', ')}`);
  if (axisIds.length) hints.push(`axes: ${axisIds.join(', ')}`);
  if (questIds.length) hints.push(`active quests: ${questIds.join(', ')}`);

  const baseDesc = typeof opts.description === 'string' && opts.description.trim()
    ? opts.description.trim()
    : 'Propose structured RPG sheet updates (inventory, stats, relations, quests, timeline) caused by this turn. The program validates every op against real state and rejects invalid IDs or missing items.';
  const description = truncateUtf8(hints.length ? `${baseDesc} Known IDs — ${hints.join('; ')}.` : baseDesc, 2048);

  function makeSchema(useEnums) {
    return {
      type: 'object',
      additionalProperties: false,
      required: ['ops'],
      properties: {
        ops: {
          type: 'array',
          maxItems: maxOps,
          items: {
            type: 'object',
            additionalProperties: false,
            required: ['op'],
            properties: {
              op: { type: 'string', enum: opEnum },
              id: { type: 'string', minLength: 1, maxLength: 64 },
              qty: { type: 'integer', minimum: 0, maximum: 999 },
              slot: { type: 'string', minLength: 1, maxLength: 32 },
              slotOrId: { type: 'string', minLength: 1, maxLength: 64 },
              delta: { type: 'number', minimum: -1000, maximum: 1000 },
              value: { type: 'number', minimum: -100000, maximum: 100000 },
              characterId: useEnums && charIds.length
                ? { type: 'string', enum: charIds }
                : { type: 'string', minLength: 1, maxLength: 64 },
              axisId: useEnums && axisIds.length
                ? { type: 'string', enum: axisIds }
                : { type: 'string', minLength: 1, maxLength: 64 },
              questId: { type: 'string', minLength: 1, maxLength: 64 },
              stepId: { type: 'string', minLength: 1, maxLength: 64 },
              amount: { type: 'integer', minimum: 1, maximum: 100 },
              item: {
                type: 'object',
                additionalProperties: false,
                required: ['id'],
                properties: {
                  id: { type: 'string', minLength: 1, maxLength: 64 },
                  name: { type: 'string', minLength: 1, maxLength: 80 },
                  qty: { type: 'integer', minimum: 1, maximum: 999 },
                  category: { type: 'string', maxLength: 32 },
                  slot: { type: 'string', maxLength: 32 },
                  consumable: { type: 'boolean' },
                  modifiers: {
                    type: 'object',
                    additionalProperties: { type: 'number', minimum: -1000, maximum: 1000 },
                  },
                  description: { type: 'string', maxLength: 200 },
                  actionDraft: { type: 'string', maxLength: 160 },
                  icon: { type: 'string', maxLength: 8 },
                },
              },
              quest: {
                type: 'object',
                additionalProperties: false,
                required: ['id', 'title'],
                properties: {
                  id: { type: 'string', minLength: 1, maxLength: 64 },
                  title: { type: 'string', minLength: 1, maxLength: 100 },
                  summary: { type: 'string', maxLength: 240 },
                  priority: { type: 'string', enum: ['urgent', 'main', 'side'] },
                  giver: { type: 'string', maxLength: 64 },
                  rewardNote: { type: 'string', maxLength: 120 },
                  actionDraft: { type: 'string', maxLength: 160 },
                  steps: {
                    type: 'array',
                    maxItems: 12,
                    items: {
                      type: 'object',
                      additionalProperties: false,
                      required: ['id', 'label'],
                      properties: {
                        id: { type: 'string', minLength: 1, maxLength: 64 },
                        label: { type: 'string', minLength: 1, maxLength: 120 },
                        status: { type: 'string', enum: ['past', 'now', 'future', 'failed'] },
                      },
                    },
                  },
                  countdown: {
                    type: 'object',
                    additionalProperties: false,
                    required: ['remaining'],
                    properties: {
                      remaining: { type: 'integer', minimum: 1, maximum: 999 },
                      total: { type: 'integer', minimum: 1, maximum: 999 },
                      unit: { type: 'string', maxLength: 16 },
                      onExpire: { type: 'string', enum: ['fail', 'expire', 'keep'] },
                    },
                  },
                },
              },
            },
          },
        },
        summary: { type: 'string', maxLength: 200 },
      },
    };
  }

  let schema = makeSchema(true);
  if (utf8ByteLength(JSON.stringify(schema)) > MAX_SCHEMA_BYTES) {
    schema = makeSchema(false);
  }

  return { name, description, schema };
}

/**
 * Fallback parser for models without forced tool calls: extracts fenced
 * ```rpg-ops ... ``` blocks (single-line or multi-line, LF or CRLF) from prose
 * and strips all matched blocks from `cleanText`.
 *
 * @param {string} text
 * @param {string} [tag='rpg-ops']
 */
export function parseSheetOpsBlock(text, tag = 'rpg-ops') {
  const src = typeof text === 'string' ? text : '';
  const safeTag = typeof tag === 'string' && /^[a-z0-9_-]{1,32}$/i.test(tag) ? tag : 'rpg-ops';
  const re = new RegExp('```' + safeTag + '(?:[ \\t]*\\r?\\n|[ \\t]+)([\\s\\S]*?)```', 'gi');
  const matches = [];
  let m;
  while ((m = re.exec(src)) !== null) {
    matches.push({ index: m.index, length: m[0].length, body: m[1] });
  }
  if (matches.length === 0) {
    return { ok: false, ops: [], cleanText: src.trim(), reason: 'no_block' };
  }
  // Strip all matched ops blocks from prose while parsing the last one.
  let clean = '';
  let cursor = 0;
  for (const hit of matches) {
    clean += src.slice(cursor, hit.index);
    cursor = hit.index + hit.length;
  }
  clean += src.slice(cursor);
  const cleanText = clean.trim();

  const last = matches[matches.length - 1];
  let parsed;
  try {
    parsed = JSON.parse(last.body.trim());
  } catch {
    return { ok: false, ops: [], cleanText, reason: 'invalid_json' };
  }
  const ops = Array.isArray(parsed) ? parsed : (Array.isArray(parsed?.ops) ? parsed.ops : null);
  if (!ops) {
    return { ok: false, ops: [], cleanText, reason: 'missing_ops_array' };
  }
  return {
    ok: true,
    ops,
    summary: typeof parsed?.summary === 'string' ? parsed.summary : '',
    cleanText,
  };
}
