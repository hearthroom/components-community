// The fixture game with seats that remember through the card stream.
import { definition } from '../../conformance/fixture.mjs';

export const seat = { id: 'turn', history: { from: 'channel', select: { audience: ['public'] }, render: '{{speaker}}: {{text}}' } };

// The fixture game, recording one line per move into state.log, which the stream carries.
export function channelDefinition(overrides = {}) {
  const base = definition();
  return definition({
    initial: (seed) => ({ seed, value: 0, log: [] }),
    commands: {
      ...base.commands,
      move: {
        ...base.commands.move,
        apply(state, { by }) {
          state.value += by;
          state.log.push({ seq: state.log.length + 1, text: `moved ${by}` });
          return [{ type: 'moved' }];
        },
      },
      rematch: { description: 'Next match', schema: { type: 'object' },
        apply(state) { state.match = (state.match ?? 1) + 1; state.log = []; return []; } },
      note: { description: 'Record a line', schema: { type: 'object', required: ['text'], properties: { text: { type: 'string' } } },
        apply(state, { text }) { state.log.push({ seq: state.log.length + 1, text }); return []; } },
    },
    steps: {
      ...base.steps,
      resolve: { ...base.steps.resolve, replay: 'none', vars: (state, input, env) => ({ value: state.value, stream: env?.channels ?? null }) },
    },
    channel: {
      outbox(state, after, stored) {
        const fresh = state.log.filter((e) => e.seq > after);
        // What the log holds up to seq: the match and every line so far.
        const id = (seq) => (seq > state.log.length ? `${state.match ?? 1}.${seq}-`
          : `${state.match ?? 1}:${state.log.slice(0, seq).map((e) => e.text).join('|')}`);
        return { events: fresh.map((e) => ({ kind: 'speech', audience: ['public'], speaker: 'gm', text: e.text })),
          seqs: fresh.map((e) => e.seq), ids: fresh.map((e) => id(e.seq)), through: state.log.length,
          tail: id(state.log.length), stale: stored !== undefined && id(after) !== stored };
      },
    },
    ...overrides,
  });
}
