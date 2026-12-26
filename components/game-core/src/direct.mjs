// Direct calls have no turn journal. Keep the exact request until a checkpoint
// covers its result. Only retry the same step at the same saved game position.
import { fingerprint } from './live-record.mjs';
import { canonical, clone } from './state.mjs';
import { turnError } from './errors.mjs';
import { readPages } from './saves.mjs';

const KEY = 'hg-direct';

export function directJournal(runtime, saves) {
  const { def, sdk } = runtime;
  const consumed = new Set();
  let onPage;
  const inGame = () => {
    if (onPage !== runtime.epoch) {
      consumed.clear();
      onPage = runtime.epoch;
    }
    return consumed;
  };
  let writing = Promise.resolve();
  // A checkpoint started while a narration is running cannot retire it.
  // Capture only receipts already handed to the game when the snapshot began.
  runtime.directDone = conversation => {
    try {
      const rows = sdk.save?.get(KEY)?.rows;
      if (!Array.isArray(rows)) return [];
      const done = new Set([...saves.delivered(conversation), ...inGame()]);
      return rows.filter(row => row.conversation === conversation && (done.has(row.request.key) ||
        runtime.newGameEpoch === runtime.epoch && row.request.vars.hg.execution !== runtime.execution)).map(row => row.request.key);
    } catch { return []; }
  };

  async function prepare(kind, step, input, request, epoch) {
    const check = () => {
      if (epoch !== runtime.epoch || runtime.disposed) throw turnError('conversation_changed', 'Conversation changed');
    };
    check();
    if (!runtime.capabilities().saves) throw turnError('save_unavailable', 'Cannot record the request');
    const { conversation, done, anchor } = await saves.directPosition();
    check();
    const identity = canonical([def.saveVersion, kind, step, input, request.context,
      request.instance ?? null, request.batch ?? null, request.tool ?? null, fingerprint(canonical(runtime.machine))]);
    check();
    const saved = sdk.save.get(KEY);
    if (saved != null && (saved.v !== 1 || saved.game !== def.id || !Array.isArray(saved.rows))) {
      throw turnError('save_unavailable', 'Cannot read the recorded request');
    }
    const rows = saved?.rows ?? [];
    inGame();
    const here = row => row.conversation === conversation &&
      (runtime.newGameEpoch !== epoch || row.request.vars.hg.execution === runtime.execution);
    const keep = rows.filter(old => old.conversation !== conversation || (here(old) && !done.includes(old.request.key)));
    const sequence = keep.filter(row => here(row) && row.identity === identity);
    const previous = sequence.find(row => !consumed.has(row.request.key));
    if (previous) {
      const op = previous.request;
      if (!op.key || op.vars?.hg?.direct !== op.key || op.context !== request.context) {
        throw turnError('save_unavailable', 'Incomplete recorded request');
      }
      // The answer need not be at the head of the stream. Join the original
      // admission to its settlement, never to another call with similar input.
      const entries = await readPages(sdk, { context: op.context, instance: op.instance ?? '', source: 'card' }, 0, true, 0) ?? [];
      check();
      const admissions = entries.filter(e => e.role === 'user' && e.vars?.hg?.direct === op.key);
      if (admissions.length) {
        const [first] = admissions;
        const answers = entries.filter(e => e.role === 'assistant' && e.callId === first.callId && e.seq > first.seq);
        // Two pages at exactly the same saved position may describe it
        // from different replay baselines. Match the occurrence and all
        // model inputs, not the history of how that page reached the save.
        const inputs = ({ hg, ...vars }) => canonical([vars, hg.answer ?? null, hg.through ?? null]);
        if (admissions.length !== 1 || !first.callId || inputs(first.vars) !== inputs(op.vars) || answers.length > 1) {
          throw turnError('not_ready', 'Cannot verify the recorded request');
        }
        const [reply] = answers;
        if (!reply?.settled || !Number.isSafeInteger(reply.charged) || reply.charged < 0) {
          return { op, reply: { status: 'receipt_unavailable', settled: false, charged: null } };
        }
        return { op, reply: { ...reply, text: reply.text ?? reply.content ?? '' } };
      }
      // A late delivery and a retry must have identical parameters, including
      // the original execution, even though restore opened a new execution.
      return { op, recovery: true };
    }
    const op = JSON.parse(JSON.stringify(request));
    // Two pages opened from one checkpoint can race before either sees
    // the other's admission. Give the same occurrence the same server key.
    if (anchor) {
      op.key = ['hg', def.id, anchor, fingerprint(identity), sequence.length].join(':');
    }
    op.vars.hg.direct = op.key;
    const row = { conversation, kind, step, identity, attempt: 0, request: op };
    await sdk.save.set(KEY, clone({ v: 1, game: def.id, rows: [...keep, row] }));
    for (const key of done) consumed.delete(key);
    check();
    return { op };
  }

  return {
    start(...args) {
      const result = writing.then(() => prepare(...args));
      writing = result.catch(() => {});
      return result;
    },
    finish(op) { inGame().add(op.key); },
  };
}
