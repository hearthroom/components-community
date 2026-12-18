// Minimal deterministic game definition shared by Node `game test` and the Godot starter scene.
// Demonstrates:
// - Player command (`step`) and model/fallback command (`encounter`)
// - Direct unquoted AI step (`ask_oracle`) with deterministic rule fallback
// - Free ending command (`finish`) that settles the run without calling AI

export const starterGameDef = {
  id: 'godot-lantern',
  saveVersion: 1,
  requires: ['contexts', 'saves'],
  initial() {
    return {
      day: 1,
      lantern: 3,
      shards: 0,
      log: ['You light the brass lantern at the harbor gate.'],
      ended: false,
      endingSummary: '',
    };
  },
  commands: {
    step: {
      description: 'Advance one step along the lantern pier.',
      schema: {
        type: 'object',
        properties: {
          direction: { type: 'string', enum: ['north', 'east', 'south', 'west'] },
        },
        required: ['direction'],
        additionalProperties: false,
      },
      sources: ['player', 'system'],
      validate(state) {
        return state.ended ? 'Run has already ended' : null;
      },
      apply(state, args, ctx) {
        const gain = ctx.rng.int(2);
        state.day += 1;
        state.shards += gain;
        const note = gain > 0
          ? `Moved ${args.direction} and found ${gain} shard.`
          : `Moved ${args.direction} through the mist.`;
        state.log = [...state.log.slice(-7), note];
        return [{ type: 'moved', direction: args.direction, gain, day: state.day }];
      },
    },
    encounter: {
      description: 'Apply an AI-narrated encounter outcome.',
      schema: {
        type: 'object',
        properties: {
          caption: { type: 'string', minLength: 1, maxLength: 200 },
          shardDelta: { type: 'integer', minimum: -1, maximum: 3 },
          lanternDelta: { type: 'integer', minimum: -1, maximum: 1 },
        },
        required: ['caption', 'shardDelta', 'lanternDelta'],
        additionalProperties: false,
      },
      sources: ['model', 'system'],
      validate(state) {
        return state.ended ? 'Run has already ended' : null;
      },
      apply(state, args) {
        state.shards = Math.max(0, state.shards + args.shardDelta);
        state.lantern = Math.max(0, Math.min(5, state.lantern + args.lanternDelta));
        state.log = [...state.log.slice(-7), args.caption];
        return [{
          type: 'encounter',
          caption: args.caption,
          shards: state.shards,
          lantern: state.lantern,
        }];
      },
    },
    finish: {
      description: 'End the expedition immediately without calling AI.',
      schema: {
        type: 'object',
        properties: {},
        additionalProperties: false,
      },
      sources: ['player', 'system'],
      validate(state) {
        return state.ended ? 'Run has already ended' : null;
      },
      apply(state) {
        state.ended = true;
        state.endingSummary = `Returned on day ${state.day} with ${state.shards} shard(s).`;
        state.log = [...state.log.slice(-7), state.endingSummary];
        return [{ type: 'ended', summary: state.endingSummary }];
      },
    },
  },
  steps: {
    ask_oracle: {
      version: 1,
      channel: 'context',
      context: 'oracle',
      tool: 'encounter',
      purpose: 'Narrate a short harbor encounter and return an encounter command.',
      repair: 1,
      vars(state, input) {
        return {
          day: state.day,
          lantern: state.lantern,
          shards: state.shards,
          prompt: typeof input?.prompt === 'string' ? input.prompt : 'Look into the fog.',
        };
      },
      fallback(state) {
        return {
          name: 'encounter',
          args: {
            caption: `Day ${state.day}: the fog settles quietly around the pier.`,
            shardDelta: 0,
            lanternDelta: 0,
          },
        };
      },
    },
  },
  project(state) {
    return {
      day: state.day,
      lantern: state.lantern,
      shards: state.shards,
      ended: state.ended,
    };
  },
};
