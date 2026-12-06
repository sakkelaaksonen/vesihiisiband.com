import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { codeWord } from '../../src/js/codeword.js';

const typeAll = (feed, keys) => keys.map(feed);

describe('codeWord', () => {
  test('matches on the last letter of the word', () => {
    const feed = codeWord('iddqd');
    assert.deepEqual(typeAll(feed, [...'iddqd']), [false, false, false, false, true]);
  });

  test('finds the word after other typing, in any case', () => {
    const feed = codeWord('iddqd');
    assert.deepEqual(typeAll(feed, [...'xyIDDQd']).at(-1), true);
  });

  test('skips non-character keys', () => {
    const feed = codeWord('iddqd');
    assert.equal(typeAll(feed, ['i', 'Shift', 'd', 'd', 'ArrowLeft', 'q', 'd']).at(-1), true);
  });

  test('starts over after a match', () => {
    const feed = codeWord('iddqd');
    typeAll(feed, [...'iddqd']);
    assert.deepEqual(typeAll(feed, [...'dqd']), [false, false, false]);
    assert.equal(typeAll(feed, [...'iddqd']).at(-1), true);
  });

  test('a wrong letter breaks the word', () => {
    const feed = codeWord('iddqd');
    assert.equal(typeAll(feed, [...'iddxqd']).at(-1), false);
  });
});
