// A stand-in for sdk.workshop.dlc that follows the host: the save runs before the switch is
// written, display content reloads the page, and refusals carry { code, data.reason }.
export const refuse = (code, reason) => Object.assign(new Error(code), { code, ...(reason ? { data: { reason } } : {}) });

export const row = (n, more = {}) => ({
  workshopId: `00000000-0000-4000-8000-00000000000${n}`, name: `DLC ${n}`, summary: `About ${n}`, coverUrl: '', rating: 'G',
  version: 1, kinds: ['display'], residentChars: 0, enabled: false, enabledForNew: false, loaded: false,
  defaultAttached: false, needsConfirmation: false, ...more,
});

export function memoryStore() {
  const kept = new Map();
  return { kept, get: (k) => kept.get(k) ?? null, set: (k, v) => { kept.set(k, v); }, remove: (k) => { kept.delete(k); } };
}

export function fakeHost(rows, { chat = true, canChange = true } = {}) {
  const host = {
    rows: rows.map((r) => ({ ...r, enabled: chat ? r.enabled : null, loaded: r.kinds.includes('display') ? r.loaded : true })),
    calls: [], reloads: 0, listError: null, setError: null, writeThenError: null, canChange,
    /** What the next page sees: display content is on the page exactly when it is on. */
    reload() {
      host.reloads += 1;
      for (const r of host.rows) if (r.kinds.includes('display')) r.loaded = chat ? r.enabled : r.enabledForNew;
    },
    sdk: { locale: 'zh-Hant', workshop: { dlc: {
      async list() {
        host.calls.push(['list']);
        if (host.listError) throw host.listError;
        return { items: structuredClone(host.rows), canChange: host.canChange };
      },
      async set(id, on, options) {
        host.calls.push(['set', id, on]);
        if (host.setError) throw host.setError;
        const item = host.rows.find((r) => r.workshopId === id);
        if (!item) throw refuse('HOST_DENIED');
        const field = chat ? 'enabled' : 'enabledForNew';
        const changed = item[field] !== on;
        const reload = item.kinds.includes('display') && (changed || item.loaded !== on);
        if (reload) {
          try { await options.beforeReload(); } catch { throw refuse('HOST_DENIED', 'reload'); }
        }
        item[field] = on;
        if (host.writeThenError) throw host.writeThenError;
        return { items: structuredClone(host.rows), applied: {
          display: reload ? 'reload' : 'none',
          lore: changed && item.kinds.includes('lore') ? 'next_send' : 'none',
          opening: changed && !chat && item.kinds.includes('opening') ? 'next_start' : 'none',
        } };
      },
    } } },
  };
  return host;
}
