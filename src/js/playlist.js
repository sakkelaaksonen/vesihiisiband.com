/*
  A shuffled playlist: plays every item once in random order, then
  reshuffles, never playing the same item twice in a row across the
  reshuffle. Pure logic (no DOM); `random` is injectable for tests.
*/

/** A shuffled copy of `items` (Fisher-Yates). */
export function shuffle(items, random = Math.random) {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/**
 * A playlist over `items`. current() is the item now; next() and prev()
 * move and return the new current item. prev() steps back through the
 * current round (from its first item it wraps to the round's last).
 */
export function createPlaylist(items, random = Math.random) {
  let order = shuffle(items, random);
  let i = 0;
  return {
    current: () => order[i],
    next() {
      i++;
      if (i >= order.length) {
        const last = order.at(-1);
        order = shuffle(items, random);
        if (order.length > 1 && order[0] === last) [order[0], order[1]] = [order[1], order[0]];
        i = 0;
      }
      return order[i];
    },
    prev() {
      i = (i - 1 + order.length) % order.length;
      return order[i];
    },
  };
}
