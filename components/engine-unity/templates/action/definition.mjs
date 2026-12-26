// Bit values are shared with BeaconRun.cs. Coordinates are CSS pixels.
export const controls = {
  keys: { ArrowLeft:1, KeyA:1, ArrowRight:2, KeyD:2, Space:4, ArrowUp:4,
    KeyX:8, KeyJ:8, KeyI:16, KeyS:32, KeyL:64 },
  hitTest(x, y, width, height, phase, compact) {
    const unit = Math.min(width/400, height/260, Math.max(width,height)/800) * (compact ? .68 : 1);
    x /= unit;
    y /= unit;
    const right = width/unit - x;
    if (y >= height/unit - 90) {
      if (x < 88) return 1;
      if (x < 172) return 2;
      if (right < 88) return 8;
      if (right < 172) return 4;
    }
    if (phase === 'pointerdown' && y <= 56 && right < 214) return right < 74 ? 64 : right < 144 ? 32 : 16;
    return 0;
  },
};
export default {
  id: 'beacon-run', saveVersion: 1,
  initial: () => ({ x: 74, cleared: false, count: 0 }),
  commands: {
    record: {
      description: 'Record the runner position and gate',
      sources: ['player'],
      schema: { type: 'object', properties: { x:{type:'integer'}, cleared:{type:'boolean'} },
        required:['x','cleared'], additionalProperties:false },
      validate: (_, a) => Number.isInteger(a.x) && a.x >= 20 && a.x <= 780 &&
        typeof a.cleared === 'boolean' ? null : 'Invalid position',
      apply(state, a) { state.x = a.x; state.cleared = a.cleared; return []; },
    },
    collect: {
      description: 'Light the beacon',
      sources: ['model'],
      schema: { type:'object', additionalProperties:false },
      validate: state => state.count ? 'Already lit' : null,
      apply(state) { state.count = 1; return [{type:'lit'}]; },
    },
  },
  steps: {
    aiCollect: { version:1, channel:'context', context:'starter', tool:'collect', vars: state => ({ count: state.count }) },
  },
};
