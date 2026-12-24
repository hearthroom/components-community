// What an AI seat answers in the wolf6 tests: the tool of the step that is up, every field filled in.
import { SEAT_TOOLS, toolFor } from '../../cards/wolf6/rules.mjs';

const NOTHING = { privateNote: '', packChat: '', speech: 'Nothing to add.', suspect: 'none', claimRole: 'none', checkSeat: 'none', checkResult: 'none', explode: false, privateReason: '', action: 'pass', target: 'none', choice: 'stay', shootSeat: 'none' };
/** A full answer to a tool: the given fields it has, and in the others the word for nothing, or a plain line; a field given as undefined is left out. */
export const fill = (tool, args = {}) => {
  for (const k of Object.keys(args)) if (!(k in NOTHING)) throw new Error(`no seat tool has a field ${k}`);
  return Object.fromEntries(Object.keys(SEAT_TOOLS[tool].schema.properties).map((k) => [k, k in args && !(k === 'speech' && args[k] === '') ? args[k] : NOTHING[k]]).filter(([, v]) => v !== undefined));
};
/** The bound seat answers what it is asked. */
export const reply = (g, args) => { const tool = toolFor(g.state); return g.dispatch(tool, fill(tool, args), { source: 'model' }); };
