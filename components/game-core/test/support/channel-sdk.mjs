// A local stand-in for the platform card stream (sdk.channel) with the server's semantics,
// for tests and long-game runs without a server:
// - one stream per conversation as a tree: append adds a node under the head; checkpoint
//   pins the head (at most 16, the oldest dropped); restore(token) moves the head back to it,
//   restore(null) to an empty root; writing after a restore starts a new branch;
// - a context declared with history { from: 'channel', select, render } sees, on each run,
//   the events on the current chain after its previous call on that chain, filtered by
//   audience tags (any shared tag) and kinds, rendered with render; then vars;
// - its history is its own calls on the current chain (calls on another branch are gone);
// - context.list shows such a context's calls on the current chain only, answered or not,
//   and fills its pages with those. A call stands where the last event before it does;
// - the whole request (preset overhead, history, input) must fit contextBudget, or the run
//   is refused before spending with LIMIT_REACHED, as the stage reports context_over_capacity;
// - unpin and moving the head drop what no pointer reaches (live() counts what is kept).
//
// withChannel(sdk, { contexts, tokens, overhead, onRun }) returns a copy of sdk whose
// capabilities() adds channels, with sdk.channel, and whose context.run applies the above
// before calling the original run (which plays the model) for contexts declared on the stream.

const MAX_CHECKPOINTS = 16;
const APPEND_MAX = 64;
const TAG = /^[A-Za-z0-9_-]{1,64}$/;
const KIND = /^[A-Za-z0-9_-]{1,48}$/;

const fail = (code, message) => Object.assign(new Error(message ?? code), { code });
const bytes = (text) => Buffer.byteLength(text, 'utf8');

/** A rough o200k-like count: about one token per CJK character, one per four ASCII bytes. */
export function estimateTokens(text) {
  let cjk = 0;
  let other = 0;
  for (const ch of text) {
    if (/[\u3000-\u9fff\uac00-\ud7af\uff00-\uffef]/.test(ch)) cjk += 1;
    else other += bytes(ch);
  }
  return Math.ceil(cjk * 0.9 + other / 3.5);
}

function render(template, e) {
  return template.replaceAll('{{speaker}}', e.speaker).replaceAll('{{kind}}', e.kind).replaceAll('{{text}}', e.text);
}

export function createChannelHost() {
  let nextId = 1;
  const nodes = new Map(); // id -> { id, parent, type: 'root'|'event'|'call', ... }
  const root = () => {
    const node = { id: nextId++, parent: null, type: 'root' };
    nodes.set(node.id, node);
    return node.id;
  };
  let head = root();
  let pins = []; // { token, id }, oldest first
  let tokenSeq = 0;
  const stats = { appends: 0, events: 0, restores: 0, checkpoints: 0, unpins: 0, refused: 0, refusedQuotes: 0 };

  function chain(at = head) {
    const out = [];
    for (let id = at; id !== null; id = nodes.get(id).parent) out.push(nodes.get(id));
    return out.reverse();
  }

  function gc() {
    const keep = new Set();
    for (const start of [head, ...pins.map((p) => p.id)]) {
      for (let id = start; id !== null && !keep.has(id); id = nodes.get(id).parent) keep.add(id);
    }
    for (const id of [...nodes.keys()]) if (!keep.has(id)) nodes.delete(id);
  }

  const channel = {
    async append(events) {
      const list = Array.isArray(events) ? events : [events];
      if (!list.length || list.length > APPEND_MAX) throw fail('INVALID_ARGS', 'append takes 1–64 events');
      for (const e of list) {
        if (!e || !KIND.test(e.kind ?? '') || typeof e.text !== 'string' || bytes(e.text) > 2048 || e.text.includes('\u0000') ||
            !Array.isArray(e.audience) || !e.audience.length || e.audience.length > 16 || !e.audience.every((t) => TAG.test(t)) ||
            (e.speaker !== undefined && (typeof e.speaker !== 'string' || e.speaker.length > 64))) {
          throw fail('INVALID_ARGS', 'bad event');
        }
      }
      for (const e of list) {
        const node = { id: nextId++, parent: head, type: 'event', kind: e.kind, audience: [...e.audience],
          speaker: e.speaker ?? '', text: e.text };
        nodes.set(node.id, node);
        head = node.id;
      }
      stats.appends += 1;
      stats.events += list.length;
      return { seq: head };
    },
    async checkpoint() {
      const token = `cp${++tokenSeq}`;
      pins.push({ token, id: head });
      while (pins.length > MAX_CHECKPOINTS) pins.shift();
      stats.checkpoints += 1;
      gc();
      return { token };
    },
    async restore(token) {
      if (host.busyOnRestore) { host.busyOnRestore -= 1; throw fail('BUSY'); }
      if (token === null) head = root();
      else {
        const pin = pins.find((p) => p.token === token);
        if (!pin || !nodes.has(pin.id)) throw fail('CONTEXT_UNAVAILABLE');
        head = pin.id;
      }
      stats.restores += 1;
      gc();
      return {};
    },
    async unpin(token) {
      const i = pins.findIndex((p) => p.token === token);
      if (i < 0) throw fail('CONTEXT_UNAVAILABLE');
      pins.splice(i, 1);
      stats.unpins += 1;
      gc();
      return {};
    },
  };

  /** What a channel context would be sent now: its history rows and this turn's input. */
  function prepare(decl, instance, vars) {
    const h = decl.history;
    const nodesOnChain = chain();
    const mine = (n) => n.type === 'call' && n.context === decl.id && n.instance === instance;
    let lastCall = -1;
    nodesOnChain.forEach((n, i) => { if (mine(n)) lastCall = i; });
    const kinds = h.select.kinds?.length ? new Set(h.select.kinds) : null;
    const visible = (n) => n.type === 'event' && n.audience.some((t) => h.select.audience.includes(t)) && (!kinds || kinds.has(n.kind));
    const fresh = nodesOnChain.slice(lastCall + 1).filter(visible).map((n) => render(h.render, n)).join('\n');
    const varsText = JSON.stringify(vars ?? {});
    const input = !fresh ? varsText : varsText === '{}' ? fresh : `${fresh}\n\n${varsText}`;
    const history = nodesOnChain.filter(mine).flatMap((n) => [{ role: 'user', content: n.input }, { role: 'assistant', content: n.reply }]);
    return { history, input };
  }

  function record(decl, instance, input, reply) {
    const node = { id: nextId++, parent: head, type: 'call', context: decl.id, instance, input, reply };
    nodes.set(node.id, node);
    head = node.id;
  }

  // The last event when each call was admitted, by its request key: the call is listed while
  // that event is on the line.
  const admitted = new Map();
  function admit(key) {
    if (!key || admitted.has(key)) return;
    admitted.set(key, chain().findLast((node) => node.type !== 'call').id);
  }
  // callId -> the request key it was sent with, as far as an answer or its entry told.
  const calls = new Map();
  const onLine = (key) => !admitted.has(key) || chain().some((node) => node.id === admitted.get(key));

  const host = {
    channel, prepare, record, admit, onLine, calls, stats, busyOnRestore: 0,
    live: () => nodes.size,
    checkpoints: () => pins.length,
    /** The prompt rows a context instance has on the current chain (for assertions). */
    seen(decl, instance = '') {
      return prepare(decl, instance, {}).history;
    },
  };
  return host;
}

export function withChannel(sdk, { contexts, tokens = estimateTokens, overhead = 0, host = createChannelHost() } = {}) {
  const declared = new Map(contexts.map((c) => [c.id, c]));
  const run = sdk.context.run.bind(sdk.context);
  const wrapped = Object.create(sdk);
  wrapped.capabilities = () => ({ ...sdk.capabilities(), channels: true });
  let replaced = null;
  Object.defineProperty(wrapped, 'channel', { get: () => replaced ?? host.channel, set: (value) => { replaced = value; }, enumerable: true });
  // The server prices a quote with the same request as the run, so both refuse.
  const fits = (decl, instance, vars) => {
    const { history, input } = host.prepare(decl, instance, vars);
    const used = overhead + tokens(input) + history.reduce((n, row) => n + tokens(row.content) + 8, 0);
    return { history, input, used, ok: used <= (decl.contextBudget ?? Infinity) };
  };
  const onStream = (id) => declared.get(id)?.history?.from === 'channel' ? declared.get(id) : null;
  const quote = sdk.context.quote?.bind(sdk.context);
  const quoteMany = sdk.context.quoteMany?.bind(sdk.context);
  const list = sdk.context.list?.bind(sdk.context);
  // The key of a call whose answer was lost, by what it sent: only the game's own turns name theirs.
  const sent = new Map();
  wrapped.context = Object.assign(Object.create(sdk.context), {
    async list(id, options = {}) {
      if (!onStream(id)) return list(id, options);
      const limit = options.limit ?? 50;
      const entries = [];
      let afterSeq = options.afterSeq ?? 0;
      for (;;) {
        const page = await list(id, { ...options, afterSeq });
        const keep = (e) => { if (e.role === 'user' && !host.calls.has(e.callId)) host.calls.set(e.callId, e.vars?.hg?.operation ?? sent.get(JSON.stringify([id, e.vars]))); };
        page.entries.forEach(keep);
        // A page that starts at an answer: its question, and with it the call's place, is before it.
        if (page.entries.some((e) => !host.calls.has(e.callId))) {
          for (let at = 0; at < afterSeq;) {
            const before = await list(id, { ...options, afterSeq: at });
            before.entries.forEach(keep);
            if (!before.entries.length) break;
            at = before.entries.at(-1).seq;
          }
        }
        for (const e of page.entries) {
          if (host.onLine(host.calls.get(e.callId))) entries.push(e);
        }
        const more = Number.isSafeInteger(page.nextAfterSeq) && page.nextAfterSeq > afterSeq && page.entries.length >= limit;
        if (entries.length >= limit) return { ...page, entries: entries.slice(0, limit), nextAfterSeq: entries[limit - 1].seq };
        if (!more) return { ...page, entries };
        afterSeq = page.nextAfterSeq;
      }
    },
    async quote(id, vars, opts = {}) {
      const decl = onStream(id);
      if (decl && !fits(decl, opts?.instance ?? '', vars).ok) { host.stats.refusedQuotes += 1; throw fail('LIMIT_REACHED', 'context_over_capacity'); }
      return quote(id, vars, opts);
    },
    async quoteMany(items) {
      const results = await quoteMany(items);
      return results.map((result, i) => {
        const decl = onStream(items[i].id);
        if (!decl || fits(decl, items[i].instance ?? '', items[i].vars).ok) return result;
        host.stats.refusedQuotes += 1;
        return { ok: false, code: 'LIMIT_REACHED' };
      });
    },
    async run(id, vars, opts = {}) {
      const decl = onStream(id);
      if (!decl) return run(id, vars, opts);
      const instance = opts.instance ?? '';
      const { history, input, used, ok } = fits(decl, instance, vars);
      if (!ok) {
        host.stats.refused += 1;
        throw fail('LIMIT_REACHED', 'context_over_capacity');
      }
      host.lastRun = { id, instance, input, history, used };
      host.admit(opts.idempotencyKey);
      sent.set(JSON.stringify([id, vars]), opts.idempotencyKey);
      const response = await run(id, vars, opts);
      if (response?.callId) host.calls.set(response.callId, opts.idempotencyKey);
      if (response?.status === 'complete') {
        const reply = response.text || JSON.stringify(response.toolCall?.args ?? null);
        host.record(decl, instance, input, reply);
      }
      return response;
    },
  });
  wrapped.channelHost = host;
  return wrapped;
}
