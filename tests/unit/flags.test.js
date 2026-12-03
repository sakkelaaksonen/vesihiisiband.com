import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { readFlags, withFlag } from '../../dist/js/flags.js';

describe('flags', () => {
  test('defaults follow the OS reduced-motion setting', () => {
    assert.deepEqual(readFlags('', false), {
      reduced: false,
      auto: true,
      faceid: false,
      nologo: false,
    });
    assert.deepEqual(readFlags('', true), {
      reduced: true,
      auto: false,
      faceid: false,
      nologo: false,
    });
  });

  test('?reduced overrides the OS setting both ways', () => {
    assert.equal(readFlags('?reduced=0', true).reduced, false);
    assert.equal(readFlags('?reduced=1', false).reduced, true);
  });

  test('auto-rotation follows reduced motion unless ?auto is given', () => {
    assert.equal(readFlags('?reduced=0', true).auto, true);
    assert.equal(readFlags('?reduced=1&auto=1', false).auto, true);
    assert.equal(readFlags('?auto=0', false).auto, false);
  });

  test('other values are ignored', () => {
    assert.equal(readFlags('?reduced=yes', false).reduced, false);
    assert.equal(readFlags('?faceid=true', false).faceid, false);
  });

  test('debug and link flags', () => {
    const f = readFlags('?faceid=1&nologo=1', false);
    assert.equal(f.faceid, true);
    assert.equal(f.nologo, true);
  });

  test('withFlag keeps the other flags and the hash', () => {
    assert.equal(
      withFlag('https://x.test/?reduced=0&auto=1#3', 'auto', '0'),
      'https://x.test/?reduced=0&auto=0#3',
    );
  });
});
