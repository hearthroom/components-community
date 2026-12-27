import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = path => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'));
const { clues } = read('./stage-seats-case.json');
const card = read('./card/card.json');
const seats = ['A', 'B', 'C'];
assert.deepEqual(clues.map(clue => clue.seat), seats);
const markers = clues.map(clue => clue.marker);
assert.equal(new Set(markers).size, seats.length);
for (const seat of seats) {
  const context = read(`./card/contexts/seat_${seat.toLowerCase()}.json`);
  assert.equal(context.contextBudget, 2048, `${seat} needs the short witness context budget`);
  assert.ok(context.maxOutputTokens > 0 && context.maxOutputTokens < context.contextBudget);
  assert.equal(context.history.from, 'channel');
  assert.deepEqual(context.history.select.audience, ['all', seat]);
  assert.deepEqual(context.tools, ['seat_vote', 'seat_statement']);
  assert.deepEqual(context.input.schema.required, ['task']);
  const visible = clues.filter(c => context.history.select.audience.includes(c.seat)).map(c => c.marker);
  assert.deepEqual(visible, [clues.find(c => c.seat === seat).marker]);
  const preset = read('./card/' + context.preset);
  assert.ok(preset.st.prompts.some(p => p.identifier === 'chatHistory' && p.marker));
  for (const marker of markers) assert.ok(!JSON.stringify(preset).includes(marker));
}
assert.deepEqual(card.tools[0].schema.properties.target.enum, seats);
console.log('Three declarations, three distinct synthetic markers, one vote schema.');
