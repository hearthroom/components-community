export default {
  id: 'five-stars',
  saveVersion: 1,
  initial: () => ({ count: 0 }),
  commands: {
    collect: {
      description: 'Light one star',
      sources: ['player', 'model'],
      schema: { type: 'object', additionalProperties: false },
      validate: state => state.count < 5 ? null : 'Complete',
      apply(state) {
        state.count++;
        return [{ type: 'lit', count: state.count }];
      },
    },
  },
  steps: {
    aiCollect: { version: 1, channel: 'context', context: 'starter', tool: 'collect', vars: state => ({ count: state.count }) },
  },
};
