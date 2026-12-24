/**
 * A model line that is out of service stops every seat on it, one at a time. When the player
 * switches the seat that stopped, this tells which other seats are on the same line.
 * @param {{ctx: string, modelId: string|null, label: string, dead: boolean, kept?: boolean}[]} seats
 *   modelId null follows the chat's model; kept: the label is an old one, held back to the end of
 *   the match because the seat was switched in secret
 * @returns the seats to switch along (those already out too: the next match needs them), or null
 *   when there is nothing to ask. A kept label is taken at its word: saying nothing about a seat
 *   that looks to be on the line would tell that it was switched at night.
 */
export function sameLine(seats, ctx, from, to) {
  const own = seats.find((x) => x.ctx === ctx);
  if (!own || from === to) return null;
  const others = seats.filter((x) => x.ctx !== ctx), on = (x) => x.modelId === from;
  if (!others.some((x) => !x.dead && (on(x) || (x.kept && x.label === own.label)))) return null;
  return others.filter(on).map((x) => x.ctx);
}

/** Seats switched in secret whose held label names the same line: when the others visibly move,
 * their labels move too, or the one that stays behind tells who stopped at night. */
export const heldLabels = (seats, ctx) => {
  const own = seats.find((x) => x.ctx === ctx);
  return own ? seats.filter((x) => x.ctx !== ctx && x.kept && x.label === own.label).map((x) => x.ctx) : [];
};
