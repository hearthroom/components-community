// Pure-data quest ledger, step progression, countdown ticks, and day-track timeline.

import { SHEET_TEXT, sheetLocale, formatCopy } from './copy.mjs';

const UNSAFE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const VALID_STATUS = new Set(['active', 'completed', 'failed', 'expired']);
const VALID_PRIORITY = new Set(['urgent', 'main', 'side']);
const VALID_STEP_STATUS = new Set(['past', 'now', 'future', 'failed']);
const VALID_EXPIRE = new Set(['fail', 'expire', 'keep']);
const STATUS_ORDER = { active: 0, completed: 1, failed: 2, expired: 3 };
const PRIORITY_ORDER = { urgent: 0, main: 1, side: 2 };

function cleanId(raw) {
  if (typeof raw !== 'string') return '';
  const id = raw.trim();
  if (!id || UNSAFE_KEYS.has(id)) return '';
  return id;
}

function clone(v) {
  return v == null ? v : JSON.parse(JSON.stringify(v));
}

function normalizeCountdown(raw, defaultUnit) {
  if (!raw || typeof raw !== 'object') return null;
  if (typeof raw.remaining !== 'number' || !Number.isFinite(raw.remaining)) return null;
  const remaining = Math.max(0, Math.floor(raw.remaining));
  const totalRaw = typeof raw.total === 'number' && Number.isFinite(raw.total) ? Math.floor(raw.total) : remaining;
  const total = Math.max(remaining, totalRaw, 1);
  return {
    remaining,
    total,
    unit: typeof raw.unit === 'string' && raw.unit.trim() ? raw.unit.trim() : defaultUnit,
    onExpire: VALID_EXPIRE.has(raw.onExpire) ? raw.onExpire : 'expire',
  };
}

function normalizeSteps(raw) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  const seen = new Set();
  for (let i = 0; i < raw.length; i++) {
    const s = raw[i];
    if (!s || typeof s !== 'object') continue;
    const id = cleanId(s.id) || `step-${i + 1}`;
    if (seen.has(id)) continue;
    seen.add(id);
    out.push({
      id,
      label: typeof s.label === 'string' && s.label.trim() ? s.label.trim() : id,
      status: VALID_STEP_STATUS.has(s.status) ? s.status : (i === 0 ? 'now' : 'future'),
    });
  }
  return out;
}

function normalizeQuest(spec, defaultUnit, existing = null) {
  const id = cleanId(spec?.id ?? existing?.id);
  if (!id) return null;
  return {
    id,
    title: typeof spec?.title === 'string' && spec.title.trim() ? spec.title.trim() : (existing?.title || id),
    summary: typeof spec?.summary === 'string' ? spec.summary : (existing?.summary || ''),
    status: VALID_STATUS.has(spec?.status) ? spec.status : (existing?.status || 'active'),
    priority: VALID_PRIORITY.has(spec?.priority) ? spec.priority : (existing?.priority || 'side'),
    giver: typeof spec?.giver === 'string' ? spec.giver : (existing?.giver || ''),
    tone: typeof spec?.tone === 'string' ? spec.tone : (existing?.tone || 'accent'),
    steps: spec?.steps !== undefined ? normalizeSteps(spec.steps) : (existing ? clone(existing.steps) : []),
    countdown: spec?.countdown !== undefined ? normalizeCountdown(spec.countdown, defaultUnit) : (existing ? clone(existing.countdown) : null),
    actionDraft: typeof spec?.actionDraft === 'string' ? spec.actionDraft : (existing?.actionDraft || ''),
    rewardNote: typeof spec?.rewardNote === 'string' ? spec.rewardNote : (existing?.rewardNote || ''),
  };
}

function normalizeTimeline(spec) {
  if (!spec || typeof spec !== 'object' || !Array.isArray(spec.nodes) || spec.nodes.length === 0) return null;
  const nodes = spec.nodes.map((n, i) => ({
    id: cleanId(n?.id) || `node-${i + 1}`,
    label: typeof n?.label === 'string' && n.label.trim() ? n.label.trim() : String(i + 1),
    detail: typeof n?.detail === 'string' ? n.detail : '',
  }));
  const idxRaw = typeof spec.currentIndex === 'number' && Number.isFinite(spec.currentIndex) ? Math.floor(spec.currentIndex) : 0;
  const currentIndex = Math.max(0, Math.min(nodes.length - 1, idxRaw));
  return {
    title: typeof spec.title === 'string' ? spec.title : '',
    currentIndex,
    nodes,
  };
}

/**
 * Create a pure-data quest & countdown ledger.
 * @param {{ quests?: Array<object>, timeline?: object | null } | null} [initial]
 * @param {{ locale?: string, autoCompleteOnLastStep?: boolean }} [options]
 */
export function createQuestLedger(initial = null, options = {}) {
  const lang = sheetLocale(options.locale);
  const t = SHEET_TEXT[lang];
  const autoComplete = options.autoCompleteOnLastStep !== false;

  /** @type {Map<string, any>} */
  const quests = new Map();
  let timeline = null;
  const listeners = new Set();

  function notify(action, detail = {}) {
    const snap = toJSON();
    for (const fn of [...listeners]) {
      try { fn({ action, ...detail, snapshot: snap }); } catch { /* isolate */ }
    }
  }

  function addQuest(spec) {
    const q = normalizeQuest(spec, t.countdownUnitDefault, null);
    if (!q) return { ok: false, reason: 'invalid_quest' };
    quests.set(q.id, q);
    notify('addQuest', { questId: q.id });
    return { ok: true, quest: clone(q) };
  }

  function updateQuest(idRaw, patch) {
    const id = cleanId(idRaw);
    const existing = id ? quests.get(id) : null;
    if (!existing) return { ok: false, reason: 'not_found' };
    const updated = normalizeQuest({ ...patch, id }, t.countdownUnitDefault, existing);
    quests.set(id, updated);
    notify('updateQuest', { questId: id });
    return { ok: true, quest: clone(updated) };
  }

  function removeQuest(idRaw) {
    const id = cleanId(idRaw);
    if (!id || !quests.has(id)) return { ok: false, reason: 'not_found' };
    quests.delete(id);
    notify('removeQuest', { questId: id });
    return { ok: true, id };
  }

  function setStepStatus(questIdRaw, stepIdRaw, status) {
    const questId = cleanId(questIdRaw);
    const stepId = cleanId(stepIdRaw);
    if (!VALID_STEP_STATUS.has(status)) return { ok: false, reason: 'invalid_status' };
    const q = questId ? quests.get(questId) : null;
    if (!q) return { ok: false, reason: 'not_found' };
    const step = q.steps.find((s) => s.id === stepId);
    if (!step) return { ok: false, reason: 'step_not_found' };
    step.status = status;
    notify('setStepStatus', { questId, stepId, status });
    return { ok: true, quest: clone(q) };
  }

  function advanceStep(questIdRaw, stepIdOverride) {
    const questId = cleanId(questIdRaw);
    const q = questId ? quests.get(questId) : null;
    if (!q) return { ok: false, reason: 'not_found' };
    if (q.status !== 'active') return { ok: false, reason: 'not_active', status: q.status };
    if (q.steps.length === 0) return { ok: false, reason: 'no_steps' };

    let idx = -1;
    if (stepIdOverride) {
      const targetId = cleanId(stepIdOverride);
      idx = q.steps.findIndex((s) => s.id === targetId);
    } else {
      idx = q.steps.findIndex((s) => s.status === 'now');
      if (idx === -1) idx = q.steps.findIndex((s) => s.status === 'future');
    }
    if (idx === -1) return { ok: false, reason: 'no_remaining_step' };

    const completedStepId = q.steps[idx].id;
    q.steps[idx].status = 'past';

    let nextStepId = null;
    const nextIdx = q.steps.findIndex((s, i) => i > idx && s.status === 'future');
    if (nextIdx !== -1) {
      q.steps[nextIdx].status = 'now';
      nextStepId = q.steps[nextIdx].id;
    }

    const allDone = q.steps.every((s) => s.status === 'past');
    let questCompleted = false;
    if (allDone && autoComplete) {
      q.status = 'completed';
      questCompleted = true;
    }
    notify('advanceStep', { questId, completedStepId, nextStepId, questCompleted });
    return { ok: true, completedStepId, nextStepId, questCompleted, quest: clone(q) };
  }

  function completeQuest(idRaw) {
    const id = cleanId(idRaw);
    const q = id ? quests.get(id) : null;
    if (!q) return { ok: false, reason: 'not_found' };
    q.status = 'completed';
    for (const s of q.steps) {
      if (s.status === 'now' || s.status === 'future') s.status = 'past';
    }
    notify('completeQuest', { questId: id });
    return { ok: true, quest: clone(q) };
  }

  function failQuest(idRaw) {
    const id = cleanId(idRaw);
    const q = id ? quests.get(id) : null;
    if (!q) return { ok: false, reason: 'not_found' };
    q.status = 'failed';
    for (const s of q.steps) {
      if (s.status === 'now') s.status = 'failed';
    }
    notify('failQuest', { questId: id });
    return { ok: true, quest: clone(q) };
  }

  function tickCountdown(amount = 1, questIdRaw) {
    if (typeof amount !== 'number' || !Number.isInteger(amount) || amount <= 0) {
      return { ok: false, reason: 'invalid_amount', ticked: [], expiredIds: [], failedIds: [] };
    }
    let targetId = null;
    if (questIdRaw !== undefined && questIdRaw !== null) {
      targetId = cleanId(questIdRaw);
      if (!targetId) {
        return { ok: false, reason: 'invalid_id', ticked: [], expiredIds: [], failedIds: [] };
      }
    }
    const ticked = [];
    const expiredIds = [];
    const failedIds = [];

    for (const q of quests.values()) {
      if (targetId && q.id !== targetId) continue;
      if (q.status !== 'active' || !q.countdown) continue;
      if (q.countdown.remaining <= 0) continue;
      q.countdown.remaining = Math.max(0, q.countdown.remaining - amount);
      ticked.push(q.id);
      if (q.countdown.remaining === 0) {
        if (q.countdown.onExpire === 'fail') {
          q.status = 'failed';
          failedIds.push(q.id);
        } else if (q.countdown.onExpire === 'expire') {
          q.status = 'expired';
          expiredIds.push(q.id);
        }
      }
    }
    notify('tickCountdown', { amount, ticked, expiredIds, failedIds });
    return { ok: true, ticked, expiredIds, failedIds };
  }

  function formatActionDraft(idRaw, templateOverride) {
    const id = cleanId(idRaw);
    const q = id ? quests.get(id) : null;
    if (!q) return '';
    const tpl = (typeof templateOverride === 'string' && templateOverride)
      || q.actionDraft
      || t.questActionDraft;
    return formatCopy(tpl, { title: q.title, id: q.id, giver: q.giver });
  }

  function setTimeline(spec) {
    timeline = normalizeTimeline(spec);
    notify('setTimeline', {});
    return getTimeline();
  }

  function advanceTimeline(delta = 1) {
    if (!timeline) return null;
    if (typeof delta !== 'number' || !Number.isInteger(delta)) return getTimeline();
    timeline.currentIndex = Math.max(0, Math.min(timeline.nodes.length - 1, timeline.currentIndex + delta));
    notify('advanceTimeline', { currentIndex: timeline.currentIndex });
    return getTimeline();
  }

  function getTimeline() {
    if (!timeline) return null;
    return {
      title: timeline.title,
      currentIndex: timeline.currentIndex,
      nodes: timeline.nodes.map((n, idx) => ({
        ...n,
        state: idx < timeline.currentIndex ? 'past' : (idx === timeline.currentIndex ? 'now' : 'future'),
      })),
    };
  }

  function getQuest(idRaw) {
    const id = cleanId(idRaw);
    const q = id ? quests.get(id) : null;
    return q ? clone(q) : null;
  }

  function listQuests(filter = null) {
    let arr = [...quests.values()].map(clone);
    if (filter && typeof filter === 'object') {
      if (filter.status) arr = arr.filter((q) => q.status === filter.status);
      if (filter.priority) arr = arr.filter((q) => q.priority === filter.priority);
    }
    arr.sort((a, b) => {
      const sd = (STATUS_ORDER[a.status] ?? 9) - (STATUS_ORDER[b.status] ?? 9);
      if (sd !== 0) return sd;
      return (PRIORITY_ORDER[a.priority] ?? 9) - (PRIORITY_ORDER[b.priority] ?? 9);
    });
    return arr;
  }

  function toJSON() {
    return {
      quests: [...quests.values()].map(clone),
      timeline: timeline ? clone(timeline) : null,
    };
  }

  function fromJSON(snapshot) {
    quests.clear();
    timeline = null;
    if (snapshot && typeof snapshot === 'object') {
      if (Array.isArray(snapshot.quests)) {
        for (const raw of snapshot.quests) {
          const q = normalizeQuest(raw, t.countdownUnitDefault, null);
          if (q) quests.set(q.id, q);
        }
      }
      if (snapshot.timeline) {
        timeline = normalizeTimeline(snapshot.timeline);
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
    addQuest,
    updateQuest,
    removeQuest,
    setStepStatus,
    advanceStep,
    completeQuest,
    failQuest,
    tickCountdown,
    formatActionDraft,
    setTimeline,
    advanceTimeline,
    getTimeline,
    getQuest,
    listQuests,
    toJSON,
    fromJSON,
    onChange,
  });
}
