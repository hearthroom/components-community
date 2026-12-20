// A stand-in for the platform's context entries: each seat (context + instance) keeps its own
// numbered entries, read back in pages of at most 100 like GET /conversation/context/entries.
// It counts every read and the bytes it returned, so a test can see what a turn costs.
import { model } from '../../conformance/fixture.mjs';

export function withEntries(sdk, { text = 'x'.repeat(1500) } = {}) {
  const scopes = new Map();
  const stats = { lists: 0, bytes: 0, from: [] };
  const keyOf = (context, instance = '', source = 'card') => JSON.stringify([context, instance, source]);
  const scope = (context, instance, source) => {
    const key = keyOf(context, instance, source);
    if (!scopes.has(key)) scopes.set(key, { context, instance: instance ?? '', source: source ?? 'card', entries: [] });
    return scopes.get(key);
  };
  let calls = 0;
  const context = Object.assign(Object.create(sdk.context), {
    async instances() { return [...scopes.values()].map(({ context: c, instance, source }) => ({ context: c, instance, source })); },
    async list(id, { instance = '', source = 'card', afterSeq = 0, limit = 50 } = {}) {
      stats.lists += 1;
      stats.from.push(afterSeq);
      const s = scopes.get(keyOf(id, instance, source));
      if (!s) throw Object.assign(new Error('no such context'), { code: 'CONTEXT_UNAVAILABLE' });
      const entries = s.entries.filter((e) => e.seq > afterSeq).slice(0, Math.min(limit, 100));
      const page = { entries: structuredClone(entries), nextAfterSeq: entries.length === Math.min(limit, 100) ? entries.at(-1).seq : null };
      stats.bytes += JSON.stringify(page).length;
      return page;
    },
    async run(id, vars, opts = {}) {
      const s = scope(id, opts.instance, opts.source);
      const callId = `call-${++calls}`;
      const seq = (s.entries.at(-1)?.seq ?? 0) + 1;
      s.entries.push({ role: 'user', seq, callId, vars: structuredClone(vars), content: text, settled: true });
      s.entries.push({ role: 'assistant', seq: seq + 1, callId, status: 'complete', settled: true, charged: 2, content: text });
      return { ...model(), callId };
    },
  });
  const wrapped = Object.create(sdk);
  wrapped.context = context;
  /** Give a seat n settled entries from earlier play (another game's calls). */
  function seed(id, instance, n) {
    const s = scope(id, instance);
    for (let i = 0; i < n; i += 2) {
      const seq = (s.entries.at(-1)?.seq ?? 0) + 1;
      const callId = `old-${id}-${instance}-${seq}`;
      s.entries.push({ role: 'user', seq, callId, vars: { said: i }, content: text, settled: true });
      s.entries.push({ role: 'assistant', seq: seq + 1, callId, status: 'complete', settled: true, charged: 1, content: text });
    }
  }
  return { sdk: wrapped, stats, scopes, seed };
}
