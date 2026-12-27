import test from 'node:test';
import assert from 'node:assert/strict';
import { limiter } from './ratelimit.js';

test('blocks after max hits in the window', () => {
  const allow = limiter(5, 10000);
  for (let i = 0; i < 5; i++) assert.equal(allow('u1'), true);
  assert.equal(allow('u1'), false);
});
test('keys are independent', () => {
  const allow = limiter(1, 10000);
  assert.equal(allow('a'), true);
  assert.equal(allow('b'), true);
  assert.equal(allow('a'), false);
});
test('window expires', async () => {
  const allow = limiter(1, 30);
  assert.equal(allow('a'), true);
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(allow('a'), true);
});
