// A pack comes with the page, as a display rule of its DLC. The platform's own window can switch a
// DLC while the page stays as it is, and the card cannot have the page made again: it can only say so.
/** chat: async () => the open chat's id, or null. list: async () => sdk.workshop.list()'s answer.
 * moved(): whether the chat's DLC are no longer those it had when this page first read them. */
export function packWatch({ chat, list }) {
  let first = null, moved = false;
  return { async moved() {
    try {
      const id = await chat(); if (id === null) return moved;
      const now = (await list()).items.filter((x) => x.kind === 'dlc').map((x) => x.workshopId).sort().join();
      if (first?.id !== id) first = { id, now };
      moved = now !== first.now;
    } catch { /* not offered here, or not reached: what was seen last still holds */ }
    return moved;
  } };
}
