import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { CLIPS } from '../../src/js/clips.js';
import { createPlaylist, shuffle } from '../../src/js/playlist.js';

// A repeatable random source (a small LCG), so failures can be reproduced.
function seeded(seed) {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) % 2 ** 32;
    return s / 2 ** 32;
  };
}

const ITEMS = ['a', 'b', 'c', 'd', 'e'];

describe('shuffle', () => {
  test('keeps every item exactly once', () => {
    for (let seed = 0; seed < 50; seed++) {
      assert.deepEqual(shuffle(ITEMS, seeded(seed)).sort(), ITEMS);
    }
  });

  test('leaves the input alone', () => {
    const items = [...ITEMS];
    shuffle(items, seeded(1));
    assert.deepEqual(items, ITEMS);
  });
});

describe('createPlaylist', () => {
  test('plays every item once per round', () => {
    for (let seed = 0; seed < 50; seed++) {
      const list = createPlaylist(ITEMS, seeded(seed));
      const round = [list.current()];
      for (let i = 1; i < ITEMS.length; i++) round.push(list.next());
      assert.deepEqual(round.sort(), ITEMS);
    }
  });

  test('never repeats an item back to back, across reshuffles too', () => {
    for (let seed = 0; seed < 50; seed++) {
      const list = createPlaylist(ITEMS, seeded(seed));
      let last = list.current();
      for (let i = 0; i < 40; i++) {
        const item = list.next();
        assert.notEqual(item, last);
        last = item;
      }
    }
  });

  test('prev steps back to what played before', () => {
    const list = createPlaylist(ITEMS, seeded(7));
    const first = list.current();
    const second = list.next();
    list.next();
    assert.equal(list.prev(), second);
    assert.equal(list.prev(), first);
  });

  test('a single item just repeats', () => {
    const list = createPlaylist(['only'], seeded(3));
    assert.equal(list.next(), 'only');
    assert.equal(list.prev(), 'only');
  });
});

test('the clip list has no duplicates', () => {
  assert.equal(new Set(CLIPS).size, CLIPS.length);
});
