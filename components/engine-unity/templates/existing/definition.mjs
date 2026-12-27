// A local preview has no card commands, AI steps or durable game state.
export const standalone = true;
export default {
  id: 'unity-preview', saveVersion: 1, initial: () => ({}), commands: {},
};
