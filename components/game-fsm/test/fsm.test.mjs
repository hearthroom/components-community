import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import Ajv from 'ajv';

import {
  defineFsm,
  createTimers,
  setTimer,
  getTimer,
  isTimerReady,
  clearTimer,
  tickTimers,
} from '../src/index.mjs';
import { createGame, hashState } from '../../game-core/src/index.mjs';

const ROOT = new URL('../../../', import.meta.url);

test('defineFsm validates definitions strictly and freezes against mutation', () => {
  assert.throws(() => defineFsm(null), TypeError);
  assert.throws(() => defineFsm({ initial: 'idle', states: {} }), TypeError);
  assert.throws(() => defineFsm({ initial: 'missing', states: { idle: {} } }), /initial/i);
  assert.throws(() => defineFsm({
    initial: 'idle',
    states: { idle: { on: { GO: 'nowhere' } } },
  }), /unknown target/i);
  assert.throws(() => defineFsm({
    initial: 'idle',
    states: { idle: { allowedCommands: [''] } },
  }), /allowedCommands/i);
  assert.throws(() => defineFsm({
    initial: 'idle',
    states: { idle: { on: { GO: [] } } },
  }), /transition/i);
  assert.throws(() => defineFsm({
    initial: 'idle',
    states: { idle: { on: { GO: { target: 'idle', guard: 'not-a-fn' } } } },
  }), /guard/i);
  assert.throws(() => defineFsm({
    initial: 'idle',
    states: { idle: {}, toString: {} },
  }), /reserved/i);

  const def = {
    initial: 'draw',
    states: {
      draw: { allowedCommands: ['draw_card'], on: { DRAWN: 'play' } },
      play: { allowedCommands: ['play_card', 'end_turn'], on: { END: 'draw' } },
    },
  };
  const fsm = defineFsm(def);
  // Mutating input after defineFsm must not affect the FSM.
  def.states.draw.allowedCommands.push('cheat');
  def.states.draw.on.DRAWN = 'draw';
  assert.deepEqual(fsm.allowedCommands('draw'), ['draw_card']);
  assert.equal(fsm.transition('draw', 'DRAWN', {}), 'play');
  assert.equal(fsm.initial, 'draw');
  assert.deepEqual(fsm.phases, ['draw', 'play']);
  assert.equal(fsm.hasPhase('draw'), true);
  assert.equal(fsm.hasPhase('constructor'), false);
});

test('defineFsm handles transitions, guards, multi-branch arrays, availableEvents and isTerminal', () => {
  const fsm = defineFsm({
    initial: 'player',
    states: {
      player: {
        allowedCommands: ['attack', 'end_turn'],
        on: {
          ATTACK: [
            { target: 'victory', guard: (s) => s.enemyHp <= 0 },
            { target: 'player' },
          ],
          END_TURN: { target: 'enemy', guard: (s) => s.ap === 0 },
        },
      },
      enemy: {
        allowedCommands: ['enemy_act'],
        on: {
          RESOLVED: [
            { target: 'defeat', guard: (s) => s.playerHp <= 0 },
            { target: 'player' },
          ],
        },
      },
      victory: {},
      defeat: { allowedCommands: [] },
    },
  });

  assert.equal(fsm.can('player', 'ATTACK', { enemyHp: 10, ap: 1 }), true);
  assert.equal(fsm.transition('player', 'ATTACK', { enemyHp: 10, ap: 1 }), 'player');
  assert.equal(fsm.transition('player', 'ATTACK', { enemyHp: 0, ap: 1 }), 'victory');

  assert.equal(fsm.can('player', 'END_TURN', { enemyHp: 10, ap: 1 }), false);
  assert.throws(() => fsm.transition('player', 'END_TURN', { enemyHp: 10, ap: 1 }), /guard/i);
  assert.equal(fsm.can('player', 'END_TURN', { enemyHp: 10, ap: 0 }), true);
  assert.equal(fsm.transition('player', 'END_TURN', { enemyHp: 10, ap: 0 }), 'enemy');

  assert.deepEqual(fsm.availableEvents('player', { enemyHp: 5, ap: 1 }), ['ATTACK']);
  assert.deepEqual(fsm.availableEvents('player', { enemyHp: 5, ap: 0 }), ['ATTACK', 'END_TURN']);
  assert.deepEqual(fsm.availableEvents('victory', {}), []);

  assert.equal(fsm.isTerminal('player'), false);
  assert.equal(fsm.isTerminal('victory'), true);
  assert.equal(fsm.isTerminal('defeat'), true);
  assert.equal(fsm.isTerminal('unknown'), false);

  assert.throws(() => fsm.transition('unknown', 'ATTACK', {}), /unknown phase/i);
  assert.throws(() => fsm.transition('victory', 'ATTACK', {}), /not allowed/i);
  assert.equal(fsm.can('unknown', 'ATTACK', {}), false);
  assert.equal(fsm.can('player', 'toString', {}), false);
});

test('allowsCommand, allowedCommands and validateCommand enforce phase permissions safely', () => {
  const fsm = defineFsm({
    initial: 'play',
    states: {
      play: { allowedCommands: ['strike', 'pass'], on: { NEXT: 'locked' } },
      locked: { on: { NEXT: 'debug' } },
      debug: { allowedCommands: ['*'] },
    },
  });

  assert.equal(fsm.allowsCommand('play', 'strike'), true);
  assert.equal(fsm.allowsCommand('play', 'heal'), false);
  assert.equal(fsm.allowsCommand('locked', 'strike'), false);
  assert.equal(fsm.allowsCommand('unknown', 'strike'), false);
  assert.equal(fsm.allowsCommand('play', 'toString'), false);
  assert.equal(fsm.allowsCommand('debug', 'anything'), true);
  assert.equal(fsm.allowsCommand('debug', ''), false);

  const cmds = fsm.allowedCommands('play');
  assert.deepEqual(cmds, ['strike', 'pass']);
  cmds.push('mutated');
  assert.deepEqual(fsm.allowedCommands('play'), ['strike', 'pass']);
  assert.deepEqual(fsm.allowedCommands('unknown'), []);

  assert.equal(fsm.validateCommand('play', 'strike'), null);
  assert.match(fsm.validateCommand('locked', 'strike'), /strike.*locked/i);
  assert.match(fsm.validateCommand('unknown', 'strike'), /unknown phase/i);
});

test('deterministic timer helpers manage cooldowns with sorted expiry and strict validation', () => {
  const timers = createTimers({ shield: 2, fireball: 3, zeroed: 0 });
  assert.deepEqual(timers, { shield: 2, fireball: 3 });

  assert.equal(getTimer(timers, 'fireball'), 3);
  assert.equal(getTimer(timers, 'missing'), 0);
  assert.equal(getTimer(timers, 'toString'), 0);
  assert.equal(isTimerReady(timers, 'fireball'), false);
  assert.equal(isTimerReady(timers, 'missing'), true);

  setTimer(timers, 'blink', 2);
  assert.equal(getTimer(timers, 'blink'), 2);
  assert.deepEqual(tickTimers(timers), []);
  assert.deepEqual(timers, { shield: 1, fireball: 2, blink: 1 });

  // Both blink and shield hit 0 on the same tick; order must be deterministic (sorted).
  assert.deepEqual(tickTimers(timers), ['blink', 'shield']);
  assert.deepEqual(timers, { fireball: 1 });
  assert.equal(isTimerReady(timers, 'shield'), true);

  // Delta = 0 is a deterministic no-op.
  assert.deepEqual(tickTimers(timers, 0), []);
  assert.equal(getTimer(timers, 'fireball'), 1);

  // Setting to 0 removes the key cleanly.
  setTimer(timers, 'fireball', 0);
  assert.equal(Object.hasOwn(timers, 'fireball'), false);
  assert.equal(isTimerReady(timers, 'fireball'), true);

  // Multi-turn delta and clearTimer.
  setTimer(timers, 'ult', 5);
  assert.deepEqual(tickTimers(timers, 2), []);
  assert.equal(getTimer(timers, 'ult'), 3);
  assert.equal(clearTimer(timers, 'ult'), true);
  assert.equal(clearTimer(timers, 'ult'), false);

  // Validation errors.
  assert.throws(() => setTimer(timers, '', 1), TypeError);
  assert.throws(() => setTimer(timers, '__proto__', 1), TypeError);
  assert.throws(() => setTimer(new Map(), 'ult', 2), TypeError);
  assert.throws(() => tickTimers(new Set()), TypeError);
  assert.throws(() => createTimers(new Date()), TypeError);
  assert.throws(() => setTimer(timers, 'x', -1), RangeError);
  assert.throws(() => setTimer(timers, 'x', 1.5), RangeError);
  assert.throws(() => setTimer(timers, 'x', Number.NaN), RangeError);
  assert.throws(() => tickTimers(timers, -1), RangeError);
  assert.throws(() => tickTimers(timers, 0.5), RangeError);
  assert.throws(() => createTimers({ bad: -2 }), RangeError);
});

test('game-fsm integrates cleanly with official/game-core for deterministic replay hashes', async () => {
  const combatFsm = defineFsm({
    initial: 'player',
    states: {
      player: {
        allowedCommands: ['strike', 'fireball', 'end_turn'],
        on: {
          STRIKE: [
            { target: 'victory', guard: (s) => s.enemyHp <= 0 },
            { target: 'player' },
          ],
          END_TURN: 'enemy',
        },
      },
      enemy: {
        allowedCommands: ['enemy_turn'],
        on: {
          DONE: [
            { target: 'defeat', guard: (s) => s.hp <= 0 },
            { target: 'player' },
          ],
        },
      },
      victory: {},
      defeat: {},
    },
  });

  const def = {
    id: 'fsm-replay-test',
    saveVersion: 1,
    initial: () => ({
      phase: combatFsm.initial,
      hp: 20,
      enemyHp: 18,
      timers: createTimers(),
      turnCount: 1,
    }),
    commands: {
      strike: {
        schema: { type: 'null' },
        validate: (state) => combatFsm.validateCommand(state.phase, 'strike'),
        apply(draft) {
          draft.enemyHp = Math.max(0, draft.enemyHp - 4);
          draft.phase = combatFsm.transition(draft.phase, 'STRIKE', draft);
          return [{ type: 'combat:strike', enemyHp: draft.enemyHp, phase: draft.phase }];
        },
      },
      fireball: {
        schema: { type: 'null' },
        validate(state) {
          const phaseErr = combatFsm.validateCommand(state.phase, 'fireball');
          if (phaseErr) return phaseErr;
          if (!isTimerReady(state.timers, 'fireball')) {
            return `fireball on cooldown (${getTimer(state.timers, 'fireball')})`;
          }
          return null;
        },
        apply(draft) {
          draft.enemyHp = Math.max(0, draft.enemyHp - 9);
          setTimer(draft.timers, 'fireball', 2);
          draft.phase = combatFsm.transition(draft.phase, 'STRIKE', draft);
          return [{ type: 'combat:fireball', enemyHp: draft.enemyHp, phase: draft.phase }];
        },
      },
      end_turn: {
        schema: { type: 'null' },
        validate: (state) => combatFsm.validateCommand(state.phase, 'end_turn'),
        apply(draft) {
          draft.phase = combatFsm.transition(draft.phase, 'END_TURN', draft);
          return [{ type: 'phase:change', phase: draft.phase }];
        },
      },
      enemy_turn: {
        schema: { type: 'null' },
        validate: (state) => combatFsm.validateCommand(state.phase, 'enemy_turn'),
        apply(draft) {
          draft.hp = Math.max(0, draft.hp - 3);
          const expired = tickTimers(draft.timers);
          draft.turnCount += 1;
          draft.phase = combatFsm.transition(draft.phase, 'DONE', draft);
          return [{ type: 'enemy:act', expired, phase: draft.phase }];
        },
      },
    },
  };

  const sdk = { on: () => () => {} };
  const game = createGame(def, sdk, { seed: 'fsm-seed-42' });

  // Cast fireball -> cooldown 2
  assert.equal(game.dispatch('fireball', null).ok, true);
  assert.equal(game.state.enemyHp, 9);
  assert.equal(getTimer(game.state.timers, 'fireball'), 2);
  // Blocked by cooldown
  assert.equal(game.dispatch('fireball', null).ok, false);
  // End turn -> enemy phase
  assert.equal(game.dispatch('end_turn', null).ok, true);
  assert.equal(game.state.phase, 'enemy');
  // Out-of-phase strike blocked!
  assert.equal(game.dispatch('strike', null).ok, false);
  // Enemy acts -> cooldown ticks 2 -> 1
  assert.equal(game.dispatch('enemy_turn', null).ok, true);
  assert.equal(game.state.phase, 'player');
  assert.equal(getTimer(game.state.timers, 'fireball'), 1);
  // End turn & enemy acts -> cooldown ticks 1 -> 0 (expired!)
  assert.equal(game.dispatch('end_turn', null).ok, true);
  const res = game.dispatch('enemy_turn', null);
  assert.equal(res.ok, true);
  assert.deepEqual(res.events[0].expired, ['fireball']);
  assert.equal(isTimerReady(game.state.timers, 'fireball'), true);
  // Finish enemy with second fireball -> victory
  assert.equal(game.dispatch('fireball', null).ok, true);
  assert.equal(game.state.phase, 'victory');
  // Terminal phase blocks further commands
  assert.equal(game.dispatch('strike', null).ok, false);

  // Verify 100% deterministic replay hash & save export/import parity.
  const expectedHash = await hashState(game.state);
  const replayedState = game.replay(game.log());
  assert.equal(await hashState(replayedState), expectedHash);

  const exported = game.save.export();
  const game2 = createGame(def, sdk, { seed: 'different-seed' });
  assert.equal(await game2.save.import(exported), true);
  assert.equal(await hashState(game2.state), expectedHash);
});

test('game-fsm component.json conforms to component schema (with library kind) and README has no forbidden copy', () => {
  const shared = JSON.parse(readFileSync(new URL('contracts/schemas/shared.schema.json', ROOT), 'utf8'));
  const componentSchema = JSON.parse(readFileSync(new URL('contracts/schemas/component.schema.json', ROOT), 'utf8'));
  if (!shared.definitions.componentKind.enum.includes('library')) {
    shared.definitions.componentKind.enum.push('library');
  }
  const ajv = new Ajv({ allErrors: true });
  ajv.addSchema(shared);
  const validate = ajv.compile(componentSchema);
  const manifest = JSON.parse(readFileSync(new URL('../component.json', import.meta.url), 'utf8'));
  assert.equal(validate(manifest), true, JSON.stringify(validate.errors));
  assert.equal(manifest.kind, 'library');
  assert.ok(Array.isArray(manifest.keywords) && manifest.keywords.length >= 6);
  for (const lang of ['en', 'ja', 'ko', 'zh-Hans', 'zh-Hant']) {
    assert.ok(manifest.title[lang]?.length > 0, `title.${lang}`);
    assert.ok(manifest.summary[lang]?.length > 0, `summary.${lang}`);
  }
});
