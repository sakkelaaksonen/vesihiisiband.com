import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { describe, test } from 'node:test';
import { FACES, partialsFrom, renderFaces } from '../../build/faces.js';

const html = renderFaces(FACES, partialsFrom(resolve(import.meta.dirname, '../../src/partials')));
const faces = html.split('</section>').slice(0, -1);
const count = (s, re) => (s.match(re) ?? []).length;

describe('build-time faces', () => {
  test('six faces in die order, with their themes, none placed yet', () => {
    assert.equal(faces.length, 6);
    faces.forEach((f, i) => {
      assert.match(f, new RegExp(`data-face="${i + 1}" data-theme="${FACES[i].theme}">`));
      assert.doesNotMatch(f, /data-slot|hidden>/);
      assert.match(f, new RegExp(`<span class="cube__debug">${i + 1}</span>`));
    });
  });

  test('every face has the controls and texture exactly once', () => {
    for (const f of faces) {
      assert.equal(count(f, /class="control autoplay"/g), 1);
      assert.equal(count(f, /class="social"/g), 1);
      assert.equal(count(f, /class="control social__link/g), 3);
      assert.equal(count(f, /class="texture"/g), 1);
      assert.equal(count(f, /class="cube__shade"/g), 1);
    }
  });

  test('each face has only the layers it uses', () => {
    const has = (re) => faces.map((f) => re.test(f));
    // die order: logo toad thundra dozen portrait grid
    assert.deepEqual(has(/class="space__container"/), [true, false, true, false, false, true]);
    assert.deepEqual(has(/class="star"/), [true, false, false, false, false, false]);
    assert.deepEqual(has(/huerotate/), [true, true, true, true, false, true]);
    assert.deepEqual(has(/class="lofi /), [false, false, false, false, true, false]);
    assert.deepEqual(has(/class="mist"/), [false, false, false, false, false, true]);
  });

  test('extra layers come first, behind everything else', () => {
    assert.ok(faces[4].indexOf('lofi--bg') < faces[4].indexOf('cube__debug'));
    assert.ok(faces[5].indexOf('class="mist"') < faces[5].indexOf('cube__debug'));
  });
});
