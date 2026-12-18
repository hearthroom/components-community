// Deterministic TRPG / text-adventure check engine built on official/game-rng-kit.
// Enforces the Information Firewall: hidden DC, opponent stats, custom tables, and
// untriggered branches remain inside `internal` and never leak into `publicResult` or `promptText`.
import { createSeededRng, rollDice, parseDiceExpr } from '../../game-rng-kit/src/index.mjs';
import { CHECK_ROLL_TEXT, checkRollLocale } from './copy.mjs';

export const CHECK_SYSTEMS = Object.freeze(['d20', 'd100', '2d6', 'opposed']);
export const CHECK_TIERS = Object.freeze(['critSuccess', 'success', 'partial', 'failure', 'critFailure']);
export const CHECK_STANCES = Object.freeze(['normal', 'advantage', 'disadvantage']);

const MAX_LABEL_CHARS = 80;
const MAX_EFFECT_CHARS = 120;
const MAX_EFFECTS = 6;
const MAX_MODIFIERS = 16;

function sanitizeText(raw, maxLen) {
  if (raw == null) return '';
  return String(raw)
    .replace(/[\r\n\t\x00-\x1f\x7f]+/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim()
    .slice(0, maxLen);
}

function assertFiniteInt(value, name) {
  if (!Number.isSafeInteger(value)) {
    throw new RangeError(`chat-check-roll: ${name} must be a safe integer`);
  }
}

const VALID_MARGIN_MODES = Object.freeze(['exact', 'band', 'none']);

function assertOptionalInt(value, name, min = null) {
  if (value === undefined || value === null) return;
  if (!Number.isSafeInteger(value) || (min !== null && value < min)) {
    throw new RangeError(`chat-check-roll: ${name} must be a safe integer${min !== null ? ` >= ${min}` : ''} or null`);
  }
}

function normalizeModifiers(rawList, name = 'modifiers') {
  if (rawList == null) return [];
  if (!Array.isArray(rawList)) {
    throw new TypeError(`chat-check-roll: ${name} must be an array`);
  }
  if (rawList.length > MAX_MODIFIERS) {
    throw new RangeError(`chat-check-roll: ${name} cannot exceed ${MAX_MODIFIERS} entries`);
  }
  return rawList.map((entry, idx) => {
    if (!entry || typeof entry !== 'object') {
      throw new TypeError(`chat-check-roll: ${name}[${idx}] must be an object`);
    }
    assertFiniteInt(entry.value, `${name}[${idx}].value`);
    return Object.freeze({
      label: sanitizeText(entry.label || `#${idx + 1}`, 40),
      value: entry.value,
    });
  });
}

function sumModifiers(mods) {
  let total = 0;
  for (const m of mods) total += m.value;
  return total;
}

function computeMarginBand(margin) {
  const abs = Math.abs(margin);
  if (abs === 0) return 'exact';
  if (abs <= 2) return 'narrow';
  if (abs <= 6) return 'clear';
  return 'wide';
}

function resolveRng(options) {
  if (options?.rng) {
    if (typeof options.rng.next !== 'function' || typeof options.rng.int !== 'function') {
      throw new TypeError('chat-check-roll: rng must provide next() and int(maxExclusive)');
    }
    return options.rng;
  }
  if (typeof options?.seed === 'string') {
    return createSeededRng(options.seed);
  }
  throw new TypeError('chat-check-roll: resolveCheck requires options.rng (preferred) or options.seed');
}

function rollD100(rng, stance, bonusDice, penaltyDice) {
  const bonus = bonusDice ?? (stance === 'advantage' ? 1 : 0);
  const penalty = penaltyDice ?? (stance === 'disadvantage' ? 1 : 0);
  if (!Number.isSafeInteger(bonus) || bonus < 0 || bonus > 3 || !Number.isSafeInteger(penalty) || penalty < 0 || penalty > 3) {
    throw new RangeError('chat-check-roll: d100 bonusDice/penaltyDice must be integers in 0..3');
  }
  const net = bonus - penalty;
  if (net === 0) {
    const r = rollDice(rng, '1d100');
    return { rolls: r.rolls, kept: [r.total], dropped: [], value: r.total };
  }
  const extra = Math.abs(net);
  const units = rng.int(10); // 0..9
  const tensList = [];
  for (let i = 0; i < extra + 1; i++) {
    tensList.push(rng.int(10)); // 0..9
  }
  const candidates = tensList.map((t) => {
    const combined = t * 10 + units;
    return combined === 0 ? 100 : combined;
  });
  let chosenIdx = 0;
  for (let i = 1; i < candidates.length; i++) {
    if (net > 0 ? candidates[i] < candidates[chosenIdx] : candidates[i] > candidates[chosenIdx]) {
      chosenIdx = i;
    }
  }
  const value = candidates[chosenIdx];
  const dropped = candidates.filter((_, idx) => idx !== chosenIdx);
  return { rolls: candidates, kept: [value], dropped, value };
}

function tierTextKey(tier) {
  switch (tier) {
    case 'critSuccess': return 'tierCritSuccess';
    case 'success': return 'tierSuccess';
    case 'partial': return 'tierPartial';
    case 'failure': return 'tierFailure';
    case 'critFailure': return 'tierCritFailure';
    default: return 'tierFailure';
  }
}

/**
 * Format a check resolution into a concise, prompt-safe single line ready for `sdk.message.send`
 * or `sdk.input.set`. When `firewall` is true, hidden DC, raw player totals paired with exact
 * margins, opponent stats, and untriggered branches are never included.
 * @param {object} resolution
 * @param {{ locale?: string, copy?: Record<string, string>, marginMode?: 'exact'|'band'|'none' }} [opts]
 * @returns {string}
 */
export function formatCheckPrompt(resolution, opts = {}) {
  const pub = resolution?.publicResult || resolution;
  if (!pub || typeof pub !== 'object' || !pub.tier) {
    throw new TypeError('chat-check-roll: formatCheckPrompt expects a check resolution or publicResult');
  }
  const lang = checkRollLocale(opts.locale ?? resolution?.locale ?? 'zh-Hant');
  const t = { ...CHECK_ROLL_TEXT[lang], ...(opts.copy || {}) };
  const marginMode = opts.marginMode ?? resolution?.marginMode ?? (pub.firewall === false ? 'exact' : 'band');
  if (!VALID_MARGIN_MODES.includes(marginMode)) {
    throw new RangeError(`chat-check-roll: unsupported marginMode "${marginMode}"`);
  }
  const firewall = pub.firewall !== false;
  const label = sanitizeText(pub.label, MAX_LABEL_CHARS);
  const tierLabel = t[tierTextKey(pub.tier)] || pub.tier;

  const details = [];

  if (!firewall && pub.dc != null) {
    const sysTag = pub.system;
    const vs = t.vsLabel.replace('{dc}', String(pub.dc));
    details.push(`${sysTag}: ${pub.total} ${vs} → ${tierLabel}`);
  } else {
    details.push(tierLabel);
  }

  if (pub.system === 'd100' && pub.degree && pub.degree !== 'fail' && pub.tier === 'success') {
    const degKey = pub.degree === 'extreme' ? 'degreeExtreme' : pub.degree === 'hard' ? 'degreeHard' : 'degreeRegular';
    if (pub.degree !== 'regular' && t[degKey]) {
      details.push(t[degKey]);
    }
  }

  // Information Firewall: when firewall is active, formatCheckPrompt only emits exact numeric
  // margin if explicitly opted in via marginMode: 'exact'; default 'band' never exposes numbers
  // that could combine with publicResult.total to reconstruct hidden dc/threshold/opponentTotal.
  const rawMargin = (!firewall || opts.marginMode === 'exact' || resolution?.marginMode === 'exact')
    ? (pub.margin ?? resolution?.internal?.margin)
    : undefined;
  const isContradictoryCrit =
    (pub.tier === 'critSuccess' && typeof rawMargin === 'number' && rawMargin < 0) ||
    (pub.tier === 'critFailure' && typeof rawMargin === 'number' && rawMargin > 0);

  if (marginMode === 'exact' && typeof rawMargin === 'number' && Number.isFinite(rawMargin) && !isContradictoryCrit) {
    if (rawMargin > 0) details.push(t.marginOver.replace('{n}', String(rawMargin)));
    else if (rawMargin < 0) details.push(t.marginUnder.replace('{n}', String(Math.abs(rawMargin))));
    else details.push(t.marginExact);
  } else if (marginMode === 'band' && pub.marginBand && !isContradictoryCrit) {
    const bandKey = pub.marginBand === 'exact' ? 'bandExact'
      : pub.marginBand === 'narrow' ? 'bandNarrow'
      : pub.marginBand === 'clear' ? 'bandClear' : 'bandWide';
    if (t[bandKey]) details.push(t[bandKey]);
  }

  const leftPart = details.join(t.promptSep);
  const effects = Array.isArray(pub.effects)
    ? pub.effects.map((e) => sanitizeText(e, MAX_EFFECT_CHARS)).filter(Boolean).slice(0, MAX_EFFECTS)
    : [];
  const inner = effects.length > 0
    ? `${leftPart}${t.promptEffectSep}${effects.join(t.promptEffectSep)}`
    : leftPart;

  return `${t.promptPrefix}${label}${t.promptOpen}${inner}${t.promptClose}`;
}

/**
 * Resolve a deterministic attribute / skill check with optional Information Firewall.
 * @param {object} spec
 * @param {{ rng?: { next(): number, int(maxExclusive: number): number }, seed?: string, locale?: string, copy?: Record<string, string> }} options
 */
export function resolveCheck(spec, options = {}) {
  if (!spec || typeof spec !== 'object') {
    throw new TypeError('chat-check-roll: check spec must be an object');
  }
  const label = sanitizeText(spec.label, MAX_LABEL_CHARS);
  if (!label) {
    throw new RangeError('chat-check-roll: check spec requires a non-empty label');
  }
  const system = spec.system ?? 'd20';
  if (!CHECK_SYSTEMS.includes(system)) {
    throw new RangeError(`chat-check-roll: unsupported system "${system}" (expected one of ${CHECK_SYSTEMS.join(', ')})`);
  }
  const stance = spec.stance ?? 'normal';
  if (!CHECK_STANCES.includes(stance)) {
    throw new RangeError(`chat-check-roll: unsupported stance "${stance}"`);
  }
  const stat = spec.stat ?? 0;
  assertFiniteInt(stat, 'stat');
  const modifiers = normalizeModifiers(spec.modifiers, 'modifiers');
  const modifierTotal = sumModifiers(modifiers);
  const firewall = spec.firewall !== false;
  const marginMode = spec.marginMode ?? (firewall ? 'band' : 'exact');
  if (!VALID_MARGIN_MODES.includes(marginMode)) {
    throw new RangeError(`chat-check-roll: unsupported marginMode "${marginMode}"`);
  }
  const revealMarginInState = Boolean(spec.revealMarginInState);
  const partialMargin = spec.partialMargin ?? 0;
  if (!Number.isSafeInteger(partialMargin) || partialMargin < 0) {
    throw new RangeError('chat-check-roll: partialMargin must be an integer >= 0');
  }
  assertOptionalInt(spec.critSuccessOn, 'critSuccessOn');
  assertOptionalInt(spec.critFailureOn, 'critFailureOn');
  assertOptionalInt(spec.critMargin, 'critMargin', 1);
  if (spec.table !== undefined && (!Array.isArray(spec.table) || spec.table.length === 0)) {
    throw new RangeError('chat-check-roll: opposed table must be a non-empty array when provided');
  }

  const effectiveStance = (system === 'opposed' && spec.expr) ? 'normal' : stance;
  const rng = resolveRng(options);

  let rolls = [];
  let kept = [];
  let dropped = [];
  let natural = 0;
  let total = 0;
  let tier = 'failure';
  let dc = null;
  let threshold = null;
  let margin = 0;
  let degree = null;
  let opponentRolls = null;
  let opponentTotal = null;
  let matchedRule = null;
  const tableEffects = [];
  const tableTags = [];

  if (system === 'd20') {
    dc = spec.dc ?? 10;
    assertFiniteInt(dc, 'dc');
    threshold = dc;
    const expr = stance === 'advantage' ? '2d20kh1' : stance === 'disadvantage' ? '2d20kl1' : '1d20';
    const rolled = rollDice(rng, expr);
    rolls = rolled.rolls;
    kept = rolled.kept;
    dropped = rolled.dropped;
    natural = kept[0];
    total = natural + stat + modifierTotal;
    margin = total - dc;

    const critSuccessOn = spec.critSuccessOn === undefined ? 20 : spec.critSuccessOn;
    const critFailureOn = spec.critFailureOn === undefined ? 1 : spec.critFailureOn;

    if (critSuccessOn !== null && natural >= critSuccessOn) {
      tier = 'critSuccess';
    } else if (critFailureOn !== null && natural <= critFailureOn) {
      tier = 'critFailure';
    } else if (total >= dc) {
      tier = 'success';
    } else if (partialMargin > 0 && total >= dc - partialMargin) {
      tier = 'partial';
    } else {
      tier = 'failure';
    }
  } else if (system === 'd100') {
    const baseSkill = spec.dc ?? stat;
    assertFiniteInt(baseSkill, 'd100 target skill');
    const rawSkill = baseSkill + modifierTotal;
    const effectiveSkill = Math.max(1, Math.min(99, rawSkill));
    const difficulty = spec.difficulty ?? 'regular';
    if (!['regular', 'hard', 'extreme'].includes(difficulty)) {
      throw new RangeError(`chat-check-roll: invalid d100 difficulty "${difficulty}"`);
    }
    const hardAt = Math.max(1, Math.floor(effectiveSkill / 2));
    const extremeAt = Math.max(1, Math.floor(effectiveSkill / 5));
    threshold = difficulty === 'extreme' ? extremeAt : difficulty === 'hard' ? hardAt : effectiveSkill;
    dc = threshold;

    const rolled = rollD100(rng, stance, spec.bonusDice, spec.penaltyDice);
    rolls = rolled.rolls;
    kept = rolled.kept;
    dropped = rolled.dropped;
    natural = rolled.value;
    total = rolled.value;
    margin = threshold - total;

    const critSuccessOn = spec.critSuccessOn === undefined ? 1 : spec.critSuccessOn;
    const defaultFumble = threshold < 50 ? 96 : 100;
    const critFailureOn = spec.critFailureOn === undefined ? defaultFumble : spec.critFailureOn;

    if (total <= extremeAt) degree = 'extreme';
    else if (total <= hardAt) degree = 'hard';
    else if (total <= effectiveSkill) degree = 'regular';
    else degree = 'fail';

    if (critSuccessOn !== null && total <= critSuccessOn) {
      tier = 'critSuccess';
    } else if (critFailureOn !== null && total >= critFailureOn) {
      tier = 'critFailure';
      degree = 'fail';
    } else if (total <= threshold) {
      tier = 'success';
    } else if (partialMargin > 0 && total <= threshold + partialMargin) {
      tier = 'partial';
      degree = 'fail';
    } else {
      tier = 'failure';
      degree = 'fail';
    }
  } else if (system === '2d6') {
    const fullAt = spec.dc ?? 10;
    const partialAt = spec.partialAt ?? 7;
    assertFiniteInt(fullAt, 'dc/fullAt');
    assertFiniteInt(partialAt, 'partialAt');
    if (partialAt > fullAt) {
      throw new RangeError('chat-check-roll: partialAt cannot exceed dc/fullAt');
    }
    dc = fullAt;
    threshold = fullAt;
    const expr = stance === 'advantage' ? '3d6kh2' : stance === 'disadvantage' ? '3d6kl2' : '2d6';
    const rolled = rollDice(rng, expr);
    rolls = rolled.rolls;
    kept = rolled.kept;
    dropped = rolled.dropped;
    natural = kept.reduce((a, b) => a + b, 0);
    total = natural + stat + modifierTotal;
    margin = total - fullAt;

    const critSuccessOn = spec.critSuccessOn === undefined ? Math.max(12, fullAt) : spec.critSuccessOn;
    const critFailureOn = spec.critFailureOn === undefined ? 2 : spec.critFailureOn;

    if (critSuccessOn !== null && total >= critSuccessOn) {
      tier = 'critSuccess';
    } else if (critFailureOn !== null && total <= critFailureOn) {
      tier = 'critFailure';
    } else if (total >= fullAt) {
      tier = 'success';
    } else if (total >= partialAt) {
      tier = 'partial';
    } else {
      tier = 'failure';
    }
  } else if (system === 'opposed') {
    const expr = spec.expr ?? (stance === 'advantage' ? '2d20kh1' : stance === 'disadvantage' ? '2d20kl1' : '1d20');
    parseDiceExpr(expr);
    const rolled = rollDice(rng, expr);
    rolls = rolled.rolls;
    kept = rolled.kept;
    dropped = rolled.dropped;
    natural = rolled.total - rolled.modifier;
    total = rolled.total + stat + modifierTotal;

    if (Array.isArray(spec.table)) {
      let matched = null;
      for (const row of spec.table) {
        if (!row || typeof row !== 'object' || !CHECK_TIERS.includes(row.tier)) {
          throw new TypeError('chat-check-roll: opposed table rows must include a valid tier');
        }
        if (row.min != null && (typeof row.min !== 'number' || !Number.isFinite(row.min))) {
          throw new RangeError('chat-check-roll: opposed table row.min must be a finite number or null');
        }
        if (row.max != null && (typeof row.max !== 'number' || !Number.isFinite(row.max))) {
          throw new RangeError('chat-check-roll: opposed table row.max must be a finite number or null');
        }
        if (row.min != null && row.max != null && row.min > row.max) {
          throw new RangeError('chat-check-roll: opposed table row.min cannot exceed row.max');
        }
        const minOk = row.min == null || total >= row.min;
        const maxOk = row.max == null || total <= row.max;
        if (minOk && maxOk) {
          matched = row;
          break;
        }
      }
      if (!matched) {
        tier = 'failure';
      } else {
        tier = matched.tier;
        matchedRule = matched;
        if (matched.effect) tableEffects.push(sanitizeText(matched.effect, MAX_EFFECT_CHARS));
        if (Array.isArray(matched.effects)) {
          for (const e of matched.effects) tableEffects.push(sanitizeText(e, MAX_EFFECT_CHARS));
        }
        if (matched.tag) tableTags.push(sanitizeText(matched.tag, 40));
      }
      margin = 0;
    } else {
      const oppExpr = spec.opponentExpr ?? '1d20';
      parseDiceExpr(oppExpr);
      const oppStat = spec.opponentStat ?? 0;
      assertFiniteInt(oppStat, 'opponentStat');
      const oppMods = normalizeModifiers(spec.opponentModifiers, 'opponentModifiers');
      const oppRoll = rollDice(rng, oppExpr);
      opponentRolls = oppRoll.rolls;
      opponentTotal = oppRoll.total + oppStat + sumModifiers(oppMods);
      dc = opponentTotal;
      threshold = opponentTotal;
      margin = total - opponentTotal;

      const critMargin = spec.critMargin === undefined ? 10 : spec.critMargin;
      if (critMargin !== null && margin >= critMargin) tier = 'critSuccess';
      else if (margin >= 0) tier = 'success';
      else if (partialMargin > 0 && margin >= -partialMargin) tier = 'partial';
      else if (critMargin !== null && margin <= -critMargin) tier = 'critFailure';
      else tier = 'failure';
    }
  }

  const passed = tier === 'critSuccess' || tier === 'success';
  const isPartial = tier === 'partial';
  const marginBand = computeMarginBand(margin);

  // Resolve matched trigger branch only (untriggered branches stay out of publicResult)
  const effects = [...tableEffects];
  const tags = [...tableTags];
  let stateDelta = null;

  const triggerBranch = spec.triggers?.[tier];
  if (triggerBranch && typeof triggerBranch === 'object') {
    if (triggerBranch.effect) effects.push(sanitizeText(triggerBranch.effect, MAX_EFFECT_CHARS));
    if (Array.isArray(triggerBranch.effects)) {
      for (const e of triggerBranch.effects) effects.push(sanitizeText(e, MAX_EFFECT_CHARS));
    }
    if (triggerBranch.tag) tags.push(sanitizeText(triggerBranch.tag, 40));
    if (triggerBranch.stateDelta && typeof triggerBranch.stateDelta === 'object') {
      stateDelta = { ...triggerBranch.stateDelta };
    }
  }

  let extraInternal = null;
  if (typeof spec.onOutcome === 'function') {
    const outcome = spec.onOutcome({ tier, passed, isPartial, margin, total, natural, degree });
    if (outcome && typeof outcome === 'object') {
      if (Array.isArray(outcome.effects)) {
        for (const e of outcome.effects) effects.push(sanitizeText(e, MAX_EFFECT_CHARS));
      }
      if (Array.isArray(outcome.tags)) {
        for (const tg of outcome.tags) tags.push(sanitizeText(tg, 40));
      }
      if (outcome.internal && typeof outcome.internal === 'object') {
        extraInternal = { ...outcome.internal };
      }
    }
  }

  const cleanEffects = effects.filter(Boolean).slice(0, MAX_EFFECTS);
  const cleanTags = [...new Set(tags.filter(Boolean))].slice(0, MAX_EFFECTS);

  /** @type {Record<string, unknown>} */
  const publicObj = {
    id: spec.id ? sanitizeText(spec.id, 64) : null,
    label,
    system,
    stance: effectiveStance,
    rolls: Object.freeze([...rolls]),
    kept: Object.freeze([...kept]),
    dropped: Object.freeze([...dropped]),
    natural,
    stat,
    statLabel: spec.statLabel ? sanitizeText(spec.statLabel, 40) : null,
    modifiers: Object.freeze(modifiers),
    modifierTotal,
    total,
    tier,
    passed,
    isPartial,
    degree,
    marginBand,
    effects: Object.freeze(cleanEffects),
    tags: Object.freeze(cleanTags),
    firewall,
  };

  if (!firewall) {
    publicObj.dc = dc;
    publicObj.threshold = threshold;
    publicObj.margin = margin;
    if (opponentRolls !== null) publicObj.opponentRolls = Object.freeze([...opponentRolls]);
    if (opponentTotal !== null) publicObj.opponentTotal = opponentTotal;
  } else if (revealMarginInState) {
    publicObj.margin = margin;
  }

  const publicResult = Object.freeze(publicObj);
  const internal = Object.freeze({
    dc,
    threshold,
    margin,
    opponentRolls: opponentRolls ? Object.freeze([...opponentRolls]) : null,
    opponentTotal,
    stateDelta: stateDelta ? Object.freeze({ ...stateDelta }) : null,
    matchedRule: matchedRule ? Object.freeze({ tier: matchedRule.tier, min: matchedRule.min ?? null, max: matchedRule.max ?? null }) : null,
    extra: extraInternal ? Object.freeze({ ...extraInternal }) : null,
  });

  const locale = checkRollLocale(options.locale ?? 'zh-Hant');
  const effectiveMarginMode = (system === 'opposed' && Array.isArray(spec.table) && spec.table.length > 0)
    ? 'none'
    : marginMode;

  const resolution = {
    publicResult,
    internal,
    locale,
    marginMode: effectiveMarginMode,
    promptText: '',
  };
  resolution.promptText = formatCheckPrompt(resolution, {
    locale,
    copy: options.copy,
    marginMode: effectiveMarginMode,
  });
  return Object.freeze(resolution);
}
