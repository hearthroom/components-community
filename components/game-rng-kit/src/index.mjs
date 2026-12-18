// official/game-rng-kit: deterministic high-level RNG helpers for games (seeded PRNG,
// sub-seed forking, UTC daily seeds, weighted picks, shuffle/sample, RPG dice formulas,
// soft/hard pity rolls, and pure-JSON deck piles). Zero third-party dependencies.
export { createSeededRng, forkSeed, dailySeed } from './prng.mjs';
export { parseDiceExpr, rollDice } from './dice.mjs';
export {
  weightedPick,
  shuffle,
  sample,
  pityRoll,
  createDeck,
  drawCards,
  discardCard,
} from './deck.mjs';
