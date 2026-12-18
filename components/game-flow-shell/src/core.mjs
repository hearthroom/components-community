// Headless utilities for official/game-flow-shell.

export const OUTCOMES = Object.freeze(['victory', 'defeat', 'complete']);

export function normalizeProgress(value) {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  return Math.max(0, Math.min(100, Math.round(value)));
}

export function sanitizeOutcome(outcome) {
  if (typeof outcome !== 'string' || !OUTCOMES.includes(outcome)) {
    throw new TypeError(`showResult outcome must be one of ${OUTCOMES.join(', ')}`);
  }
  return outcome;
}

export function hasAvailableSave(game, canContinue) {
  if (typeof canContinue === 'function') {
    try { return Boolean(canContinue()); } catch { return false; }
  }
  if (typeof canContinue === 'boolean') return canContinue;
  if (typeof game?.save?.slots !== 'function') return false;
  try {
    const list = game.save.slots();
    return Array.isArray(list) && list.length > 0;
  } catch {
    return false;
  }
}

export function formatResultStats(stats) {
  if (!Array.isArray(stats)) return [];
  const rows = [];
  for (const item of stats) {
    if (!item || typeof item !== 'object') continue;
    const label = String(item.label ?? '').trim();
    if (!label) continue;
    rows.push({ label, value: String(item.value ?? '') });
  }
  return rows;
}

export async function copyPlainText(text, clipboard) {
  if (!clipboard || typeof clipboard.writeText !== 'function') return false;
  try {
    await clipboard.writeText(String(text ?? ''));
    return true;
  } catch {
    return false;
  }
}
