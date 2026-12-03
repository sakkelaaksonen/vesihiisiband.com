import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { backdropTiles } from '../../dist/js/effects.js';

const RATIO = 960 / 769; // the band photo
const isWhole = (n) => Math.abs(n - Math.round(n)) < 1e-9;

describe('backdropTiles', () => {
  for (const width of [320, 390, 412, 768, 1024, 1280, 1920, 2560]) {
    test(`at ${width}px a whole number of dots fits the tile both ways`, () => {
      const { dot, tileH } = backdropTiles(width, RATIO, 7);
      assert.ok(isWhole(width / dot), 'across');
      assert.ok(isWhole(tileH / dot), 'down');
      assert.ok(Math.abs(dot - 7) < 0.5, `dot ${dot}`);
      // The tile keeps the photo's shape to within 1%.
      assert.ok(Math.abs(width / tileH / RATIO - 1) < 0.01, `tile ${width}x${tileH}`);
    });
  }
});
