import test from 'node:test';
import assert from 'node:assert/strict';
import { bucketOf, pointsFor } from './predictions.js';

test('bucket edges', () => {
  assert.equal(bucketOf(5), '0-5');
  assert.equal(bucketOf(6), '6-10');
  assert.equal(bucketOf(10), '6-10');
  assert.equal(bucketOf(11), '11+');
});
test('10 for exact, 3 for neighbour, 0 otherwise', () => {
  assert.equal(pointsFor('6-10', 7), 10);
  assert.equal(pointsFor('0-5', 7), 3);
  assert.equal(pointsFor('11+', 7), 3);
  assert.equal(pointsFor('0-5', 12), 0);
});
