// Pure-data multi-character, multi-axis relationship meter store.
// Supports exact values, non-spoiler band mode, quantized fuzzy range mode,
// and crossing-meter multi-segment proportion normalization.

import { SHEET_TEXT, sheetLocale, formatCopy } from './copy.mjs';

const UNSAFE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const VALID_DISPLAY = new Set(['exact', 'band', 'fuzzy']);

function cleanId(raw) {
  if (typeof raw !== 'string') return '';
  const id = raw.trim();
  if (!id || UNSAFE_KEYS.has(id)) return '';
  return id;
}

function clamp(n, min, max) {
  return Math.max(min, Math.min(max, n));
}

function defaultBands(min, max, lang) {
  const t = SHEET_TEXT[lang];
  const span = max - min;
  const p1 = min + Math.floor(span / 3);
  const p2 = min + Math.floor((span * 2) / 3);
  return [
    { min, max: p1, label: t.defaultBandLow, tone: 'low' },
    { min: p1 + 1, max: p2, label: t.defaultBandMid, tone: 'mid' },
    { min: p2 + 1, max, label: t.defaultBandHigh, tone: 'high' },
  ];
}

function normalizeAxis(spec, lang) {
  const id = cleanId(spec?.id);
  if (!id) return null;
  const min = typeof spec?.min === 'number' && Number.isFinite(spec.min) ? spec.min : 0;
  const max = typeof spec?.max === 'number' && Number.isFinite(spec.max) && spec.max > min ? spec.max : min + 100;
  const display = VALID_DISPLAY.has(spec?.display) ? spec.display : 'exact';
  const fuzzRadius = typeof spec?.fuzzRadius === 'number' && Number.isFinite(spec.fuzzRadius) && spec.fuzzRadius > 0
    ? spec.fuzzRadius
    : Math.max(1, Math.round((max - min) * 0.1));
  const bands = Array.isArray(spec?.bands) && spec.bands.length > 0
    ? spec.bands
      .filter((b) => b && typeof b.min === 'number' && Number.isFinite(b.min) && typeof b.label === 'string')
      .map((b) => ({
        min: b.min,
        max: typeof b.max === 'number' && Number.isFinite(b.max) ? b.max : max,
        label: b.label.trim() || String(b.min),
        tone: typeof b.tone === 'string' ? b.tone : 'mid',
      }))
      .sort((a, b) => a.min - b.min)
    : defaultBands(min, max, lang);

  return {
    id,
    label: typeof spec?.label === 'string' && spec.label.trim() ? spec.label.trim() : id,
    min,
    max,
    display,
    fuzzRadius,
    bands,
    tone: typeof spec?.tone === 'string' ? spec.tone : 'accent',
  };
}

function takeChars(str, n) {
  return Array.from(String(str || '')).slice(0, n).join('');
}

function resolveBand(axis, value) {
  const bands = axis.bands;
  if (!bands.length) return { index: 0, count: 1, label: '', tone: axis.tone };
  for (let i = 0; i < bands.length; i++) {
    const b = bands[i];
    if (value >= b.min && value <= b.max) {
      return { index: i, count: bands.length, label: b.label, tone: b.tone || axis.tone };
    }
  }
  // Fallback: pick closest band by min threshold
  let chosen = 0;
  for (let i = 0; i < bands.length; i++) {
    if (value >= bands[i].min) chosen = i;
  }
  const b = bands[chosen];
  return { index: chosen, count: bands.length, label: b.label, tone: b.tone || axis.tone };
}

/**
 * Quantized fuzzy interval so nearby exact values inside the same bucket emit
 * identical bounds, band label, tone, and midpoint ratio, preventing pixel/text reverse-engineering.
 */
function computeFuzzyBucket(axis, value) {
  const span = axis.max - axis.min;
  const step = Math.max(1, Math.min(span, Math.round(axis.fuzzRadius)));
  const clamped = clamp(value, axis.min, axis.max);
  const maxBucket = Math.max(0, Math.floor(span / step) - 1);
  const bucketIndex = Math.min(maxBucket, Math.floor((clamped - axis.min) / step));
  const bucketStart = axis.min + bucketIndex * step;
  const bucketEnd = bucketIndex === maxBucket ? axis.max : bucketStart + step;
  const pad = Math.floor(step / 2);
  const estimateMin = Math.max(axis.min, bucketStart - pad);
  const estimateMax = Math.min(axis.max, bucketEnd + pad);
  const mid = (estimateMin + estimateMax) / 2;
  const visualRatio = span > 0 ? clamp((mid - axis.min) / span, 0, 1) : 0;
  const rangeStartRatio = span > 0 ? clamp((estimateMin - axis.min) / span, 0, 1) : 0;
  const rangeEndRatio = span > 0 ? clamp((estimateMax - axis.min) / span, 0, 1) : 1;
  return { estimateMin, estimateMax, mid, visualRatio, rangeStartRatio, rangeEndRatio };
}

/**
 * Normalize multi-segment crossing-meter proportions so widths sum cleanly to 100%.
 * @param {Array<{ id?: string, label: string, value: number, tone?: string }>} segments
 */
export function normalizeSegments(segments) {
  if (!Array.isArray(segments) || segments.length === 0) return [];
  const cleaned = segments.map((s, idx) => ({
    id: cleanId(s?.id) || `seg-${idx}`,
    label: typeof s?.label === 'string' ? s.label : String(s?.id ?? idx),
    raw: typeof s?.value === 'number' && Number.isFinite(s.value) && s.value > 0 ? s.value : 0,
    tone: typeof s?.tone === 'string' ? s.tone : 'neutral',
  }));
  const total = cleaned.reduce((acc, s) => acc + s.raw, 0);
  if (total <= 0) {
    const equal = 100 / cleaned.length;
    return cleaned.map((s) => ({
      id: s.id,
      label: s.label,
      value: 0,
      percent: Number(equal.toFixed(2)),
      tone: s.tone,
    }));
  }
  return cleaned.map((s) => ({
    id: s.id,
    label: s.label,
    value: s.raw,
    percent: Number(((s.raw / total) * 100).toFixed(2)),
    tone: s.tone,
  }));
}

/**
 * Create a pure-data relationship store.
 * @param {{ axes?: Array<object>, characters?: Array<object>, meters?: Array<object> } | null} [initial]
 * @param {{ locale?: string }} [options]
 */
export function createRelations(initial = null, options = {}) {
  const lang = sheetLocale(options.locale);
  const t = SHEET_TEXT[lang];

  /** @type {Map<string, any>} */
  const axes = new Map();
  /** @type {Map<string, any>} */
  const characters = new Map();
  /** @type {Array<{ id: string, title: string, segments: Array<object> }>} */
  let meters = [];
  const listeners = new Set();

  function notify(action, detail = {}) {
    const snap = toJSON();
    for (const fn of [...listeners]) {
      try { fn({ action, ...detail, snapshot: snap }); } catch { /* isolate */ }
    }
  }

  function defineAxis(spec) {
    const axis = normalizeAxis(spec, lang);
    if (!axis) return { ok: false, reason: 'invalid_axis' };
    axes.set(axis.id, axis);
    for (const char of characters.values()) {
      if (typeof char.values[axis.id] === 'number') {
        char.values[axis.id] = clamp(char.values[axis.id], axis.min, axis.max);
      }
    }
    notify('defineAxis', { axisId: axis.id });
    return { ok: true, axis: structuredCloneSafe(axis) };
  }

  function setCharacter(spec) {
    const id = cleanId(spec?.id);
    if (!id) return { ok: false, reason: 'invalid_id' };
    const existing = characters.get(id);
    const values = Object.create(null);
    if (existing) {
      for (const [k, v] of Object.entries(existing.values)) values[k] = v;
    }
    if (spec?.values && typeof spec.values === 'object') {
      for (const [axisIdRaw, rawVal] of Object.entries(spec.values)) {
        const axisId = cleanId(axisIdRaw);
        if (!axisId || typeof rawVal !== 'number' || !Number.isFinite(rawVal)) continue;
        const axis = axes.get(axisId);
        values[axisId] = axis ? clamp(rawVal, axis.min, axis.max) : rawVal;
      }
    }
    const char = {
      id,
      name: typeof spec?.name === 'string' && spec.name.trim() ? spec.name.trim() : (existing?.name || id),
      role: typeof spec?.role === 'string' ? spec.role : (existing?.role || ''),
      avatarText: typeof spec?.avatarText === 'string' ? takeChars(spec.avatarText, 2) : (existing?.avatarText || ''),
      tone: typeof spec?.tone === 'string' ? spec.tone : (existing?.tone || 'accent'),
      note: typeof spec?.note === 'string' ? spec.note : (existing?.note || ''),
      values: { ...values },
    };
    characters.set(id, char);
    notify('setCharacter', { characterId: id });
    return { ok: true, character: getPublicView(id) };
  }

  function removeCharacter(idRaw) {
    const id = cleanId(idRaw);
    if (!id || !characters.has(id)) return { ok: false, reason: 'not_found' };
    characters.delete(id);
    notify('removeCharacter', { characterId: id });
    return { ok: true, id };
  }

  function ensureAxisForWrite(axisId) {
    if (!axes.has(axisId)) {
      axes.set(axisId, normalizeAxis({ id: axisId, label: axisId }, lang));
    }
    return axes.get(axisId);
  }

  function setValue(charIdRaw, axisIdRaw, value) {
    const charId = cleanId(charIdRaw);
    const axisId = cleanId(axisIdRaw);
    if (!charId || !axisId) return { ok: false, reason: 'invalid_id' };
    if (typeof value !== 'number' || !Number.isFinite(value)) return { ok: false, reason: 'invalid_value' };
    const char = characters.get(charId);
    if (!char) return { ok: false, reason: 'not_found' };
    const axis = ensureAxisForWrite(axisId);
    const previous = typeof char.values[axisId] === 'number' ? char.values[axisId] : axis.min;
    const prevBand = resolveBand(axis, previous);
    const current = clamp(value, axis.min, axis.max);
    char.values[axisId] = current;
    const nextBand = resolveBand(axis, current);
    const crossedBand = prevBand.label !== nextBand.label;
    notify('setValue', { characterId: charId, axisId, crossedBand });
    return {
      ok: true,
      previous,
      current,
      crossedBand,
      previousBand: prevBand.label,
      currentBand: nextBand.label,
    };
  }

  function adjust(charIdRaw, axisIdRaw, delta) {
    const charId = cleanId(charIdRaw);
    const axisId = cleanId(axisIdRaw);
    if (!charId || !axisId) return { ok: false, reason: 'invalid_id' };
    if (typeof delta !== 'number' || !Number.isFinite(delta)) return { ok: false, reason: 'invalid_value' };
    const char = characters.get(charId);
    if (!char) return { ok: false, reason: 'not_found' };
    const axis = ensureAxisForWrite(axisId);
    const base = typeof char.values[axisId] === 'number' ? char.values[axisId] : axis.min;
    return setValue(charId, axisId, base + delta);
  }

  function getExactValue(charIdRaw, axisIdRaw) {
    const charId = cleanId(charIdRaw);
    const axisId = cleanId(axisIdRaw);
    const char = charId ? characters.get(charId) : null;
    if (!char || !axisId) return null;
    return typeof char.values[axisId] === 'number' ? char.values[axisId] : null;
  }

  function describeAxisPublic(axis, rawValue) {
    const clamped = clamp(rawValue, axis.min, axis.max);
    const band = resolveBand(axis, clamped);
    if (axis.display === 'band') {
      const visualRatio = band.count > 0 ? Number(((band.index + 0.5) / band.count).toFixed(4)) : 0;
      return {
        axisId: axis.id,
        label: axis.label,
        display: 'band',
        bandLabel: band.label,
        bandIndex: band.index,
        bandCount: band.count,
        visualRatio,
        tone: band.tone,
      };
    }
    if (axis.display === 'fuzzy') {
      const fuzzy = computeFuzzyBucket(axis, clamped);
      const fuzzyBand = resolveBand(axis, fuzzy.mid);
      return {
        axisId: axis.id,
        label: axis.label,
        display: 'fuzzy',
        bandLabel: fuzzyBand.label,
        estimateMin: fuzzy.estimateMin,
        estimateMax: fuzzy.estimateMax,
        estimateText: formatCopy(t.fuzzyRange, { min: fuzzy.estimateMin, max: fuzzy.estimateMax }),
        visualRatio: Number(fuzzy.visualRatio.toFixed(4)),
        rangeStartRatio: Number(fuzzy.rangeStartRatio.toFixed(4)),
        rangeEndRatio: Number(fuzzy.rangeEndRatio.toFixed(4)),
        tone: fuzzyBand.tone,
      };
    }
    const span = axis.max - axis.min;
    return {
      axisId: axis.id,
      label: axis.label,
      display: 'exact',
      value: clamped,
      min: axis.min,
      max: axis.max,
      bandLabel: band.label,
      visualRatio: span > 0 ? Number(((clamped - axis.min) / span).toFixed(4)) : 0,
      tone: band.tone,
    };
  }

  function getPublicView(charIdRaw) {
    const id = cleanId(charIdRaw);
    const char = id ? characters.get(id) : null;
    if (!char) return null;
    const axisViews = [];
    for (const axis of axes.values()) {
      const val = typeof char.values[axis.id] === 'number' ? char.values[axis.id] : axis.min;
      axisViews.push(describeAxisPublic(axis, val));
    }
    return {
      id: char.id,
      name: char.name,
      role: char.role,
      avatarText: char.avatarText || takeChars(char.name, 1),
      tone: char.tone,
      note: char.note,
      axes: axisViews,
    };
  }

  function listPublicViews() {
    return [...characters.keys()].map((id) => getPublicView(id));
  }

  function setMeters(list) {
    if (!Array.isArray(list)) {
      meters = [];
    } else {
      meters = list
        .filter((m) => m && Array.isArray(m.segments) && m.segments.length > 0)
        .map((m, idx) => ({
          id: cleanId(m.id) || `meter-${idx}`,
          title: typeof m.title === 'string' ? m.title : '',
          segments: normalizeSegments(m.segments),
        }));
    }
    notify('setMeters', {});
    return getMeters();
  }

  function getMeters() {
    return structuredCloneSafe(meters);
  }

  function toJSON() {
    return {
      axes: [...axes.values()].map(structuredCloneSafe),
      characters: [...characters.values()].map(structuredCloneSafe),
      meters: structuredCloneSafe(meters),
    };
  }

  function toPublicJSON() {
    return {
      characters: listPublicViews(),
      meters: getMeters(),
    };
  }

  function fromJSON(snapshot) {
    axes.clear();
    characters.clear();
    meters = [];
    if (snapshot && typeof snapshot === 'object') {
      if (Array.isArray(snapshot.axes)) {
        for (const a of snapshot.axes) {
          const norm = normalizeAxis(a, lang);
          if (norm) axes.set(norm.id, norm);
        }
      }
      if (Array.isArray(snapshot.characters)) {
        for (const c of snapshot.characters) {
          const id = cleanId(c?.id);
          if (!id) continue;
          const vals = Object.create(null);
          if (c.values && typeof c.values === 'object') {
            for (const [kRaw, v] of Object.entries(c.values)) {
              const k = cleanId(kRaw);
              if (!k || typeof v !== 'number' || !Number.isFinite(v)) continue;
              const axis = axes.get(k);
              vals[k] = axis ? clamp(v, axis.min, axis.max) : v;
            }
          }
          characters.set(id, {
            id,
            name: typeof c.name === 'string' && c.name.trim() ? c.name.trim() : id,
            role: typeof c.role === 'string' ? c.role : '',
            avatarText: typeof c.avatarText === 'string' ? takeChars(c.avatarText, 2) : '',
            tone: typeof c.tone === 'string' ? c.tone : 'accent',
            note: typeof c.note === 'string' ? c.note : '',
            values: { ...vals },
          });
        }
      }
      if (Array.isArray(snapshot.meters)) {
        meters = snapshot.meters
          .filter((m) => m && Array.isArray(m.segments) && m.segments.length > 0)
          .map((m, idx) => ({
            id: cleanId(m.id) || `meter-${idx}`,
            title: typeof m.title === 'string' ? m.title : '',
            segments: normalizeSegments(m.segments),
          }));
      }
    }
    notify('restore', {});
    return toJSON();
  }

  function onChange(fn) {
    if (typeof fn !== 'function') return () => {};
    listeners.add(fn);
    return () => { listeners.delete(fn); };
  }

  if (initial) fromJSON(initial);

  return Object.freeze({
    defineAxis,
    setCharacter,
    removeCharacter,
    setValue,
    adjust,
    getExactValue,
    getPublicView,
    listPublicViews,
    setMeters,
    getMeters,
    toJSON,
    toPublicJSON,
    fromJSON,
    onChange,
  });
}

function structuredCloneSafe(v) {
  return JSON.parse(JSON.stringify(v));
}
