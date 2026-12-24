// Saves another version of this card left behind. The version before 2026-12-22 kept its matches
// under another game id, so the core neither reads them nor lists them, but they still take slots
// and room: the save list shows them, and all it can do with one is delete it.
const SLOT = /^hg-s\d+$/;

export function oldSaves(save, game) {
  let keys = [];
  try { keys = save?.keys?.() ?? []; } catch { return []; }
  const rows = [];
  for (const key of keys) {
    if (!SLOT.test(key)) continue;
    let stored = null;
    try { stored = save.get(key); } catch { /* unreadable */ }
    const h = stored?.h;
    if (h && typeof h === 'object' && h.game === game) continue;
    rows.push({ key, old: true, label: typeof h?.label === 'string' ? h.label.slice(0, 60) : '', savedAt: Number.isFinite(h?.savedAt) ? h.savedAt : null,
      conversation: h?.conversation ?? null, bytes: new TextEncoder().encode(JSON.stringify(stored ?? null)).length });
  }
  return rows;
}
